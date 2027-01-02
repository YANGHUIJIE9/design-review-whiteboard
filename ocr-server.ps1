# Local offline static server + Dual Bilingual Windows.Media.Ocr (zh-Hans-CN + en-GB)
# Listens ONLY on 127.0.0.1 (never exposed to network)
param(
  [int]$Port = 18427,
  [string]$Root = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Web.Extensions

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapAlphaMode, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Media.Ocr, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]

$maxDim = [int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
if ($maxDim -lt 1000) { $maxDim = 10000 }
$safeMaxDim = [math]::Min($maxDim, 9000)

$availableLangs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
$zhEngine = $null
$enEngine = $null

$zhTag = $availableLangs | Where-Object { $_ -like 'zh-*' } | Select-Object -First 1
if ($zhTag) { $zhEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language($zhTag))) }
$enTag = $availableLangs | Where-Object { $_ -like 'en-*' } | Select-Object -First 1
if ($enTag) { $enEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language($enTag))) }

if (-not $zhEngine -and -not $enEngine) {
  $zhEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}

$jsSer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$jsSer.MaxJsonLength = [int]::MaxValue

$localConfigPath = [System.IO.Path]::Combine($Root, 'local-config.json')
function Get-ExportDir {
  if ($env:WB_EXPORT_DIR -and $env:WB_EXPORT_DIR.Trim()) { return $env:WB_EXPORT_DIR.Trim() }
  if (Test-Path $localConfigPath -PathType Leaf) {
    try {
      $cfgText = [System.IO.File]::ReadAllText($localConfigPath, [System.Text.Encoding]::UTF8)
      $cfg = $jsSer.DeserializeObject($cfgText)
      if ($cfg -and $cfg.ContainsKey('exportDir') -and $cfg['exportDir']) {
        return ([string]$cfg['exportDir']).Trim()
      }
    } catch {}
  }
  return ''
}

function Sanitize-FileName([string]$name) {
  if (-not $name) { return 'design-review.html' }
  $base = [System.IO.Path]::GetFileName($name)
  $base = [regex]::Replace($base, '[<>:"/\\|?*\x00-\x1f]', '_').Trim()
  if (-not $base) { $base = 'design-review.html' }
  if ($base -notmatch '\.html?$') { $base = "$base.html" }
  return $base
}

function Clean-OcrText([string]$s) {
  if (-not $s) { return '' }
  $cjk = '[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]'
  $s = [regex]::Replace($s, "($cjk)\s+($cjk)", '$1$2')
  $s = [regex]::Replace($s, "($cjk)\s+($cjk)", '$1$2')
  return $s.Trim()
}

function Extract-LineItems($ocrResult, [double]$imgW, [double]$imgH, [double]$yOffsetPx = 0, [double]$fullH = 0) {
  $list = New-Object System.Collections.ArrayList
  if (-not $ocrResult) { return $list }
  $denomH = if ($fullH -gt 0) { $fullH } else { $imgH }
  foreach ($line in $ocrResult.Lines) {
    if (-not $line.Words -or $line.Words.Count -eq 0) { continue }
    $minX = ($line.Words | ForEach-Object { $_.BoundingRect.X } | Measure-Object -Minimum).Minimum
    $minY = ($line.Words | ForEach-Object { $_.BoundingRect.Y } | Measure-Object -Minimum).Minimum
    $maxX = ($line.Words | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width } | Measure-Object -Maximum).Maximum
    $maxY = ($line.Words | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height } | Measure-Object -Maximum).Maximum
    $txt = Clean-OcrText $line.Text
    if (-not $txt) { continue }
    [void]$list.Add([ordered]@{
      s      = [string]$txt
      x      = [double][math]::Round(($minX / $imgW) * 100, 3)
      y      = [double][math]::Round((($minY + $yOffsetPx) / $denomH) * 100, 3)
      w      = [double][math]::Round((($maxX - $minX) / $imgW) * 100, 3)
      fs     = [double][math]::Round((($maxY - $minY) / $denomH) * 100, 3)
      cx     = [double](($minX + $maxX) / 2.0)
      cy     = [double](($minY + $maxY) / 2.0 + $yOffsetPx)
      hasCjk = [bool]($txt -match '[\u4e00-\u9fff]')
      pxH    = [double]($maxY - $minY)
    })
  }
  return $list
}

function Esc-Json([string]$s) {
  if ($null -eq $s) { return '""' }
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append('"')
  foreach ($ch in $s.ToCharArray()) {
    switch ([int]$ch) {
      34 { [void]$sb.Append('\"') }
      92 { [void]$sb.Append('\\') }
      8  { [void]$sb.Append('\b') }
      12 { [void]$sb.Append('\f') }
      10 { [void]$sb.Append('\n') }
      13 { [void]$sb.Append('\r') }
      9  { [void]$sb.Append('\t') }
      default {
        if ([int]$ch -lt 32) { [void]$sb.Append('\u' + ([int]$ch).ToString('x4')) }
        else { [void]$sb.Append($ch) }
      }
    }
  }
  [void]$sb.Append('"')
  return $sb.ToString()
}

function Format-StringArray($arr) {
  $parts = New-Object System.Collections.ArrayList
  foreach ($v in $arr) {
    if ($null -ne $v -and [string]$v -ne '') {
      [void]$parts.Add((Esc-Json ([string]$v)))
    }
  }
  return '[' + ($parts -join ',') + ']'
}

function Format-OcrResponseJson($resp) {
  $inv = [System.Globalization.CultureInfo]::InvariantCulture
  $itemParts = New-Object System.Collections.ArrayList
  foreach ($it in $resp['items']) {
    $sx = ([double]$it['x']).ToString($inv)
    $sy = ([double]$it['y']).ToString($inv)
    $sw = ([double]$it['w']).ToString($inv)
    $sfs = ([double]$it['fs']).ToString($inv)
    [void]$itemParts.Add('{"s":' + (Esc-Json ([string]$it['s'])) + ',"x":' + $sx + ',"y":' + $sy + ',"w":' + $sw + ',"fs":' + $sfs + '}')
  }
  return '{"ok":true,"width":' + [int]$resp['width'] + ',"height":' + [int]$resp['height'] + ',"langs":' + (Format-StringArray $resp['langs']) + ',"items":[' + ($itemParts -join ',') + ']}'
}

function New-OcrItemDict($it) {
  $d = New-Object 'System.Collections.Generic.Dictionary[string,object]'
  $d['s']  = [string]$it.s
  $d['x']  = [double]$it.x
  $d['y']  = [double]$it.y
  $d['w']  = [double]$it.w
  $d['fs'] = [double]$it.fs
  return $d
}

function Run-OcrOnFile([string]$path, [double]$yOffsetPx = 0, [double]$fullH = 0) {
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $imgW = [double]$decoder.PixelWidth
    $imgH = [double]$decoder.PixelHeight
    $sbmp = Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])

    $zhItems = if ($zhEngine) { Extract-LineItems (Await ($zhEngine.RecognizeAsync($sbmp)) ([Windows.Media.Ocr.OcrResult])) $imgW $imgH $yOffsetPx $fullH } else { New-Object System.Collections.ArrayList }
    $enItems = if ($enEngine) { Extract-LineItems (Await ($enEngine.RecognizeAsync($sbmp)) ([Windows.Media.Ocr.OcrResult])) $imgW $imgH $yOffsetPx $fullH } else { New-Object System.Collections.ArrayList }

    $merged = New-Object 'System.Collections.Generic.List[object]'
    if ($zhItems.Count -eq 0) {
      foreach ($ei in $enItems) {
        $merged.Add((New-OcrItemDict $ei))
      }
    } else {
      foreach ($zi in $zhItems) {
        if (-not $zi.hasCjk -and $enItems.Count -gt 0) {
          $best = $null
          $bestDist = 999999
          foreach ($ei in $enItems) {
            $dy = [math]::Abs($ei.cy - $zi.cy)
            $dx = [math]::Abs($ei.cx - $zi.cx)
            if ($dy -lt [math]::Max(18, $zi.pxH * 0.9) -and ($dx + $dy) -lt $bestDist) {
              $best = $ei
              $bestDist = $dx + $dy
            }
          }
          if ($best) { $zi.s = $best.s }
        }
        $merged.Add((New-OcrItemDict $zi))
      }
    }
    return @{ w = $imgW; h = $imgH; items = $merged }
  } finally {
    $stream.Dispose()
  }
}

function New-OcrResponseDict([double]$w, [double]$h, $itemsList) {
  $resp = New-Object 'System.Collections.Generic.Dictionary[string,object]'
  $langs = New-Object 'System.Collections.Generic.List[string]'
  if ($zhTag) { $langs.Add([string]$zhTag) }
  if ($enTag) { $langs.Add([string]$enTag) }
  $resp['ok']     = $true
  $resp['width']  = [int][math]::Round($w)
  $resp['height'] = [int][math]::Round($h)
  $resp['langs']  = $langs
  $resp['items']  = $itemsList
  return $resp
}

function Run-OcrOnBytes([byte[]]$bytes) {
  $tmpDir = [System.IO.Path]::GetTempPath()
  $tempFiles = New-Object System.Collections.ArrayList
  $tmp = [System.IO.Path]::Combine($tmpDir, "wb_ocr_$([guid]::NewGuid().ToString('N')).png")
  [void]$tempFiles.Add($tmp)
  try {
    [System.IO.File]::WriteAllBytes($tmp, $bytes)

    # Check actual dimensions via System.Drawing (also converts unusual formats cleanly)
    $srcW = 0; $srcH = 0
    $msCheck = New-Object System.IO.MemoryStream(,$bytes)
    $drawImg = $null
    try {
      $drawImg = [System.Drawing.Image]::FromStream($msCheck)
      $srcW = [int]$drawImg.Width
      $srcH = [int]$drawImg.Height

      if ($srcW -le $safeMaxDim -and $srcH -le $safeMaxDim) {
        $drawImg.Dispose(); $drawImg = $null
        $res = Run-OcrOnFile $tmp 0 $srcH
        return (New-OcrResponseDict $res.w $res.h $res.items)
      }

      # Ultra-tall or ultra-wide image (> 9000 px): slice vertically / scale width for OCR only
      $scale = if ($srcW -gt $safeMaxDim) { [double]$safeMaxDim / [double]$srcW } else { 1.0 }
      $scaledW = [int][math]::Max(1, [math]::Round($srcW * $scale))
      $bandH = [int][math]::Floor($safeMaxDim * 0.75)
      if ($bandH -lt 500) { $bandH = 4000 }
      $allItems = New-Object 'System.Collections.Generic.List[object]'
      $ySrc = 0
      $stepSrc = [int][math]::Max(1, [math]::Round($bandH / $scale))
      while ($ySrc -lt $srcH) {
        $sliceH = [int][math]::Min($stepSrc, $srcH - $ySrc)
        $dstH = [int][math]::Max(1, [math]::Round($sliceH * $scale))
        $bandBmp = New-Object System.Drawing.Bitmap($scaledW, $dstH)
        $g = [System.Drawing.Graphics]::FromImage($bandBmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.DrawImage($drawImg, (New-Object System.Drawing.Rectangle(0, 0, $scaledW, $dstH)), (New-Object System.Drawing.Rectangle(0, $ySrc, $srcW, $sliceH)), [System.Drawing.GraphicsUnit]::Pixel)
        $g.Dispose()
        $bandPath = [System.IO.Path]::Combine($tmpDir, "wb_ocr_band_$([guid]::NewGuid().ToString('N')).png")
        [void]$tempFiles.Add($bandPath)
        $bandBmp.Save($bandPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $bandBmp.Dispose()

        $part = Run-OcrOnFile $bandPath ($ySrc * $scale) ($srcH * $scale)
        foreach ($it in $part.items) { $allItems.Add($it) }
        $ySrc += $sliceH
      }
      return (New-OcrResponseDict $srcW $srcH $allItems)
    } finally {
      if ($drawImg) { $drawImg.Dispose() }
      $msCheck.Dispose()
    }
  } finally {
    foreach ($tf in $tempFiles) {
      Remove-Item $tf -Force -ErrorAction SilentlyContinue
    }
  }
}

$mimeMap = @{
  '.html' = 'text/html; charset=utf-8'
  '.htm'  = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.svg'  = 'image/svg+xml'
  '.gif'  = 'image/gif'
  '.ico'  = 'image/x-icon'
}

function Send-Bytes($res, [int]$status, [string]$contentType, [byte[]]$bytes) {
  try {
    $res.StatusCode = $status
    $res.ContentType = $contentType
    $res.ContentLength64 = $bytes.Length
    if ($bytes.Length -gt 0) {
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    }
  } catch {}
}

$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$Port/"
$listener.Prefixes.Add($prefix)
try {
  $listener.Start()
} catch {
  Write-Host "==========================================================" -ForegroundColor Red
  Write-Host "  Port $Port is already in use (another OCR window may already be running)." -ForegroundColor Yellow
  Write-Host "  Opening $prefix in browser..." -ForegroundColor White
  Write-Host "==========================================================" -ForegroundColor Red
  try { Start-Process $prefix } catch {}
  exit 0
}

$exportDirInit = Get-ExportDir
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Design Review Whiteboard - Offline Bilingual OCR Ready" -ForegroundColor Green
Write-Host "  URL:   $prefix" -ForegroundColor White
Write-Host "  Langs: $($availableLangs -join ', ')" -ForegroundColor Yellow
Write-Host "  MaxDim: $maxDim px (auto-slice above $safeMaxDim px)" -ForegroundColor Gray
if ($exportDirInit) { Write-Host "  ExportDir: $exportDirInit" -ForegroundColor Magenta }
Write-Host "  Keep this window open while using image text OCR." -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Cyan

if (-not $env:WB_NO_OPEN) {
  try { Start-Process $prefix } catch {}
}

try {
  while ($listener.IsListening) {
    $ctx = $null
    $res = $null
    try {
      $ctx = $listener.GetContext()
      $req = $ctx.Request
      $res = $ctx.Response

      # CORS + Private Network Access headers so even file:// tabs can call 127.0.0.1 OCR
      try {
        $res.Headers.Add('Access-Control-Allow-Origin', '*')
        $res.Headers.Add('Access-Control-Allow-Headers', 'Content-Type, X-Filename')
        $res.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        $res.Headers.Add('Access-Control-Allow-Private-Network', 'true')
        $res.Headers.Add('Cache-Control', 'no-store')
      } catch {}

      if ($req.HttpMethod -eq 'OPTIONS') {
        $res.StatusCode = 204
        continue
      }

      $path = $req.Url.AbsolutePath

      if ($path -eq '/api/ocr/ping') {
        $expDir = Get-ExportDir
        $json = '{"ok":true,"engine":"windows-ocr","langs":' + (Format-StringArray $availableLangs) + ',"exportDir":' + (Esc-Json $expDir) + '}'
        Send-Bytes $res 200 'application/json; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($json))
      }
      elseif ($path -eq '/api/export-info') {
        $expDir = Get-ExportDir
        $json = '{"ok":true,"exportDir":' + (Esc-Json $expDir) + '}'
        Send-Bytes $res 200 'application/json; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($json))
      }
      elseif ($path -eq '/api/save-html' -and $req.HttpMethod -eq 'POST') {
        $expDir = Get-ExportDir
        if (-not $expDir) {
          $errJson = '{"ok":false,"error":"No exportDir configured in local-config.json"}'
          Send-Bytes $res 400 'application/json; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($errJson))
        } else {
          $ms = New-Object System.IO.MemoryStream
          $req.InputStream.CopyTo($ms)
          $rawHtmlBytes = $ms.ToArray()
          $ms.Dispose()
          if (-not $rawHtmlBytes -or $rawHtmlBytes.Length -lt 10) { throw 'Empty HTML payload' }

          $reqName = $req.QueryString['name']
          if (-not $reqName) { $reqName = $req.Headers['X-Filename'] }
          $safeName = Sanitize-FileName $reqName

          if (-not (Test-Path $expDir)) {
            New-Item -ItemType Directory -Path $expDir -Force | Out-Null
          }
          $expRoot = [System.IO.Path]::GetFullPath($expDir)
          $targetPath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($expRoot, $safeName))
          if (-not $targetPath.StartsWith($expRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw 'Invalid target filename'
          }
          if (Test-Path $targetPath) {
            $stem = [System.IO.Path]::GetFileNameWithoutExtension($safeName)
            $ext = [System.IO.Path]::GetExtension($safeName)
            $stamp = (Get-Date).ToString('HHmmss')
            $safeName = "${stem}_${stamp}${ext}"
            $targetPath = [System.IO.Path]::Combine($expRoot, $safeName)
          }
          [System.IO.File]::WriteAllBytes($targetPath, $rawHtmlBytes)
          Write-Host ("[SAVE] " + [math]::Round($rawHtmlBytes.Length / 1KB, 1) + " KB -> $targetPath") -ForegroundColor Cyan
          $okJson = '{"ok":true,"filename":' + (Esc-Json $safeName) + ',"savedPath":' + (Esc-Json $targetPath) + '}'
          Send-Bytes $res 200 'application/json; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($okJson))
        }
      }
      elseif ($path -eq '/api/open-export-dir' -and $req.HttpMethod -eq 'POST') {
        $expDir = Get-ExportDir
        if (-not $expDir) {
          $errJson = '{"ok":false,"error":"No exportDir configured in local-config.json"}'
          Send-Bytes $res 400 'application/json; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($errJson))
        } else {
          if (-not (Test-Path $expDir)) {
            New-Item -ItemType Directory -Path $expDir -Force | Out-Null
          }
          $expRoot = [System.IO.Path]::GetFullPath($expDir)
          Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $expRoot + '"')
          Write-Host ("[OPEN] $expRoot") -ForegroundColor Cyan
          $okJson = '{"ok":true,"exportDir":' + (Esc-Json $expRoot) + '}'
          Send-Bytes $res 200 'application/json; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($okJson))
        }
      }
      elseif ($path -eq '/api/ocr' -and $req.HttpMethod -eq 'POST') {
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $ms = New-Object System.IO.MemoryStream
        $req.InputStream.CopyTo($ms)
        $rawBytes = $ms.ToArray()
        $ms.Dispose()

        $ct = ([string]$req.ContentType).ToLowerInvariant()
        [byte[]]$imgBytes = $null
        if ($ct -match 'application/json') {
          $bodyText = [System.Text.Encoding]::UTF8.GetString($rawBytes)
          $parsed = $jsSer.DeserializeObject($bodyText)
          $dataUrl = [string]$parsed['dataUrl']
          $comma = $dataUrl.IndexOf(',')
          if ($comma -lt 0) { throw 'Invalid image dataUrl' }
          $b64 = $dataUrl.Substring($comma + 1)
          $imgBytes = [Convert]::FromBase64String($b64)
        } else {
          # Fast raw binary upload (zero base64 overhead, zero JSON length limit)
          $imgBytes = $rawBytes
        }

        if (-not $imgBytes -or $imgBytes.Length -lt 16) {
          throw 'Empty image payload'
        }

        $ocrOut = Run-OcrOnBytes $imgBytes
        $sw.Stop()
        $ocrW = [int]$ocrOut['width']
        $ocrH = [int]$ocrOut['height']
        $ocrN = $ocrOut['items'].Count
        $kb = [math]::Round($imgBytes.Length / 1KB, 1)
        Write-Host ("[OCR] $kb KB | ${ocrW}x${ocrH} | lines=$ocrN | $($sw.ElapsedMilliseconds)ms") -ForegroundColor Green

        $outJson = Format-OcrResponseJson $ocrOut
        Send-Bytes $res 200 'application/json; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($outJson))
      }
      else {
        if ($path -eq '/' -or $path -eq '') { $path = '/index.html' }
        $rel = $path.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
        $full = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Root, $rel))
        $rootFull = [System.IO.Path]::GetFullPath($Root)
        if (-not $full.StartsWith($rootFull, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $full -PathType Leaf)) {
          Send-Bytes $res 404 'text/plain; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes('Not found'))
        } else {
          $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
          $mime = if ($mimeMap.ContainsKey($ext)) { $mimeMap[$ext] } else { 'application/octet-stream' }
          $bytes = [System.IO.File]::ReadAllBytes($full)
          Send-Bytes $res 200 $mime $bytes
        }
      }
    } catch {
      Write-Host ("[ERR] " + $_.Exception.Message + " | " + $_.InvocationInfo.ScriptLineNumber) -ForegroundColor Red
      if ($_.ScriptStackTrace) { Write-Host $_.ScriptStackTrace -ForegroundColor DarkRed }
      if ($res) {
        $errJson = '{"ok":false,"error":' + (Esc-Json ([string]$_.Exception.Message)) + '}'
        Send-Bytes $res 500 'application/json; charset=utf-8' ([System.Text.Encoding]::UTF8.GetBytes($errJson))
      }
    } finally {
      if ($res) {
        try { $res.Close() } catch {}
      }
    }
  }
} finally {
  try { $listener.Stop() } catch {}
  try { $listener.Close() } catch {}
}
