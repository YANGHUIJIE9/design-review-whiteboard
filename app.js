/* Design Review Whiteboard V4 — Collapsible PPT Pages + Parent-Child Whiteboard + Solid Small Dots + Lock + OCR + PDF */
(function () {
  'use strict';

  const DEFAULT_PALETTE = [
    { hex: '#005BAC', label: '品牌主蓝' },
    { hex: '#0F172A', label: '深炭文字' },
    { hex: '#DC2626', label: '警示红' },
    { hex: '#0D9488', label: '医疗青绿' },
    { hex: '#F1F5F9', label: '浅灰底' },
    { hex: '#FFFFFF', label: '纯白' },
  ];

  const KIND_META = {
    rect:  { label: '框选', color: '#dc2626' },
    arrow: { label: '箭头', color: '#2563eb' },
    pin:   { label: '圆点', color: '#7c3aed' },
    text:  { label: '提示', color: '#d97706' },
  };

  const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const uid = (p = 'id') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const formatBytes = (b) => {
    if (!b && b !== 0) return '-';
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / 1048576).toFixed(2)} MB`;
  };

  const escapeHtml = (s) =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const rgbToHex = (r, g, b) =>
    '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('').toUpperCase();

  const normalizeHex = (val) => {
    let s = (val || '').trim();
    if (!s.startsWith('#')) s = '#' + s;
    if (/^#[0-9a-fA-F]{3}$/.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : null;
  };

  const $ = (id) => document.getElementById(id);

  /* ---------- IndexedDB Persistence ---------- */
  const DB_NAME = 'DesignWhiteboardDB_v4';
  const DB_STORE = 'projects';
  const DB_KEY = 'current_project';

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('no idb'));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveToDB(data) {
    try {
      const db = await openDB();
      await new Promise((res, rej) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(data, DB_KEY);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
      setSaveBadge('已自动保存', true);
    } catch {
      setSaveBadge('建议导出备份', false);
    }
  }

  async function loadFromDB() {
    try {
      const db = await openDB();
      return await new Promise((res, rej) => {
        const tx = db.transaction(DB_STORE, 'readonly');
        const req = tx.objectStore(DB_STORE).get(DB_KEY);
        req.onsuccess = () => res(req.result || null);
        req.onerror = () => rej(req.error);
      });
    } catch {
      return null;
    }
  }

  async function clearDB() {
    try {
      const db = await openDB();
      await new Promise((res, rej) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(DB_KEY);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
    } catch {}
  }

  /* ---------- State ----------
   * Parent-Child Data Model:
   *   pages: [{
   *     id, filename, mime, size, naturalW, naturalH, dataUrl, sourceKind, pdfId?, textItems?,
   *     view: { x, y, zoom },
   *     images: [{ id, role: 'main'|'ref', x, y, w, h, locked, naturalW, naturalH, filename, mime, size, dataUrl, sourceKind, pdfId?, textItems? }],
   *     annotations: [{ id, kind, targetImageId?, x, y, w, h, x2, y2, color, copyText, note, done, colors: [], refs: [] }]
   *   }]
   * Reference images inserted into a page stay inside `page.images` with role:'ref' — they NEVER create extra pages in the left sidebar!
   */
  const state = {
    meta: { title: '未命名设计修改单', date: todayStr() },
    palette: DEFAULT_PALETTE.map((c) => ({ ...c })),
    pdfFiles: {},
    pages: [],
    activePageId: null,
    sidebarCollapsed: false,
    tool: 'select',
    selType: null, // 'image' | 'anno' | null
    selId: null,
    cardRefTargetAnnoId: null,
    undoStack: [],
    lightboxAsset: null,
    lastPickedText: '',
    lastPickedRect: null,
    ocrAvailable: false,
    exportDir: '',
    exportDirHandle: null,
    keepOnReload: false,
    dirty: false,
    lastZone: 'board', // 'pages' | 'board' | 'card'
  };

  const getActivePage = () => state.pages.find((p) => p.id === state.activePageId) || null;
  const getAnnoNum = (page, id) => {
    if (!page) return 0;
    const i = page.annotations.findIndex((a) => a.id === id);
    return i >= 0 ? i + 1 : 0;
  };

  let saveTimer = null;
  function flushSave() {
    clearTimeout(saveTimer);
    if (state.pages.length > 0) saveToDB(serializeProject());
    else clearDB();
  }

  function scheduleSave() {
    state.dirty = state.pages.length > 0;
    setSaveBadge(state.dirty ? (state.keepOnReload ? '未导出（刷新保留）' : '未导出（关闭会提醒）') : '已就绪', !state.dirty);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (state.pages.length > 0) saveToDB(serializeProject());
      else clearDB();
    }, 300);
  }

  function setSaveBadge(txt, ok) {
    const el = $('saveIndicator');
    if (!el) return;
    el.textContent = txt;
    el.style.background = ok ? 'var(--success-soft)' : '#fef3c7';
    el.style.color = ok ? 'var(--success)' : '#92400e';
  }

  function serializeProject() {
    return {
      format: 'design-review-v4',
      version: 4,
      exportedAt: new Date().toISOString(),
      meta: state.meta,
      palette: state.palette,
      pdfFiles: state.pdfFiles,
      pages: state.pages,
    };
  }

  function pushUndo() {
    const page = getActivePage();
    if (!page) return;
    const snap = JSON.stringify({
      pageId: page.id,
      images: page.images.map(({ dataUrl, textItems, ...rest }) => rest),
      annotations: page.annotations.map((a) => ({
        ...a,
        refs: (a.refs || []).map((r) => ({ id: r.id })),
      })),
    });
    state.undoStack.push(snap);
    if (state.undoStack.length > 40) state.undoStack.shift();
  }

  function undo() {
    if (!state.undoStack.length) return toast('没有可撤销的操作');
    const prev = JSON.parse(state.undoStack.pop());
    const page = state.pages.find((p) => p.id === prev.pageId);
    if (!page) return toast('没有可撤销的操作');

    const imgPool = new Map(page.images.map((im) => [im.id, { dataUrl: im.dataUrl, textItems: im.textItems }]));
    const refPool = new Map();
    page.annotations.forEach((a) => (a.refs || []).forEach((r) => refPool.set(r.id, r)));

    page.images = prev.images
      .map((im) => ({ ...im, ...(imgPool.get(im.id) || {}) }))
      .filter((im) => im.dataUrl);
    page.annotations = prev.annotations.map((a) => ({
      ...a,
      refs: (a.refs || []).map((r) => refPool.get(r.id)).filter(Boolean),
    }));

    state.activePageId = page.id;
    state.selId = null;
    state.selType = null;
    renderAll();
    scheduleSave();
    toast('已撤销上一步');
  }

  function hydrateProject(data) {
    if (!data) return;
    state.meta = {
      title: data.meta?.title || '未命名设计修改单',
      date: data.meta?.date || todayStr(),
    };
    state.palette = Array.isArray(data.palette) && data.palette.length ? data.palette : DEFAULT_PALETTE.map((c) => ({ ...c }));
    state.pdfFiles = data.pdfFiles && typeof data.pdfFiles === 'object' ? data.pdfFiles : {};
    state.pages = Array.isArray(data.pages) ? data.pages.map((p) => ({
      ...p,
      view: p.view || { x: 60, y: 50, zoom: 1 },
      images: Array.isArray(p.images) ? p.images : [],
      annotations: Array.isArray(p.annotations) ? p.annotations : [],
    })) : [];
    state.activePageId = state.pages[0]?.id || null;
    state.selType = null;
    state.selId = null;
    state.undoStack = [];
    $('projectTitle').value = state.meta.title;
    $('projectDate').value = state.meta.date;
    renderAll();
    fitAll();
    scheduleSave();
  }

  /* ---------- Helpers ---------- */
  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  async function copyText(text, label = '内容') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(`已复制${label}`);
  }

  function downloadDataUrl(dataUrl, filename) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
  }

  function readImageLossless(file, sourceKind = 'file') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        const img = new Image();
        img.onload = () => resolve({
          id: uid('img'),
          filename: file.name || `粘贴图片_${Date.now()}.png`,
          mime: file.type || 'image/png',
          size: file.size,
          naturalW: img.naturalWidth || 800,
          naturalH: img.naturalHeight || 600,
          dataUrl,
          sourceKind,
          textItems: [],
        });
        img.onerror = () => reject(new Error(`无法解析图片：${file.name}`));
        img.src = dataUrl;
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async function parsePdfToAssets(file) {
    if (!window.pdfjsLib) throw new Error('未加载离线 PDF 库 (lib/pdf.min.js)');
    try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js'; } catch {}
    const pdfId = uid('pdf');
    const [buf, pdfDataUrl] = await Promise.all([file.arrayBuffer(), readFileAsDataUrl(file)]);
    state.pdfFiles[pdfId] = { filename: file.name, size: file.size, dataUrl: pdfDataUrl };

    const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
    const out = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.max(1.5, Math.min(2.4, 1600 / vp1.width));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;

      const tc = await page.getTextContent();
      const textItems = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const tx = window.pdfjsLib.Util.transform(vp.transform, it.transform);
        const fh = Math.hypot(tx[2], tx[3]) || (it.height * scale) || 12;
        textItems.push({
          s: it.str,
          x: Number(((tx[4] / vp.width) * 100).toFixed(3)),
          y: Number((((tx[5] - fh * 0.88) / vp.height) * 100).toFixed(3)),
          w: Number((((it.width || 0) * scale) / vp.width * 100).toFixed(3)),
          fs: Number(((fh / vp.height) * 100).toFixed(3)),
        });
      }

      out.push({
        id: uid('img'),
        pdfId,
        filename: `${file.name} (P${n}/${pdf.numPages})`,
        mime: 'image/png',
        size: file.size,
        naturalW: c.width,
        naturalH: c.height,
        dataUrl: c.toDataURL('image/png'),
        sourceKind: 'pdf',
        textItems,
      });
    }
    return out;
  }

  /* Add main image / PDF -> creates NEW sidebar page(s) P1, P2, P3... */
  async function addMainPages(fileList, sourceKind = 'file') {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''));
    if (!files.length) return toast('请选择图片或 PDF 文件');

    let firstNewId = null;
    let count = 0;

    for (const f of files) {
      try {
        const assets = (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''))
          ? await parsePdfToAssets(f)
          : [await readImageLossless(f, sourceKind)];

        for (const raw of assets) {
          const w = 680;
          const h = Math.max(120, Math.round((raw.naturalH / raw.naturalW) * w));
          const page = {
            id: uid('pg'),
            filename: raw.filename,
            thumb: raw.dataUrl,
            view: { x: 60, y: 50, zoom: 1 },
            images: [{
              ...raw,
              role: 'main',
              locked: true,
              x: 0, y: 0, w, h,
            }],
            annotations: [],
          };
          state.pages.push(page);
          if (!firstNewId) firstNewId = page.id;
          count++;
        }
      } catch (err) {
        toast(`导入失败：${err.message}`);
        console.error(err);
      }
    }

    if (firstNewId) {
      state.activePageId = firstNewId;
      state.selType = null;
      state.selId = null;
      renderAll();
      fitAll();
      scheduleSave();
      toast(`已新增 ${count} 个主图页面（左侧可切换 / 收起）`);
    }
  }

  /* Insert reference/supporting image into CURRENT page whiteboard (does NOT add a sidebar page!) */
  async function insertRefImagesToCurrentPage(fileList, worldPt = null, sourceKind = 'file') {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''));
    if (!files.length) return toast('未检测到图片或 PDF');

    // If no main page exists yet, create P1 automatically
    if (!state.pages.length) {
      await addMainPages(files, sourceKind);
      return;
    }

    const page = getActivePage();
    if (!page) return;
    pushUndo();

    const refTargetW = (() => {
      const main = page.images.find((im) => im.role === 'main') || page.images[0];
      return main ? Math.max(320, Math.min(560, Math.round(main.w * 0.72))) : 480;
    })();

    let startX, startY;
    if (worldPt) {
      startX = worldPt.x;
      startY = worldPt.y;
    } else {
      const rightMost = Math.max(...page.images.map((im) => im.x + im.w));
      const topMost = Math.min(...page.images.map((im) => im.y));
      startX = rightMost + 56;
      startY = topMost;
    }

    let cursorX = startX;
    let lastAdded = null;
    let count = 0;

    for (const f of files) {
      try {
        const assets = (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''))
          ? await parsePdfToAssets(f)
          : [await readImageLossless(f, sourceKind)];
        for (const raw of assets) {
          const w = refTargetW;
          const h = Math.max(90, Math.round((raw.naturalH / raw.naturalW) * w));
          const im = {
            ...raw,
            role: 'ref',
            locked: true,
            x: cursorX,
            y: startY,
            w, h,
          };
          page.images.push(im);
          lastAdded = im;
          cursorX += w + 42;
          count++;
        }
      } catch (err) {
        toast(`插入失败：${err.message}`);
      }
    }

    if (lastAdded) {
      state.selType = 'image';
      state.selId = lastAdded.id;
      renderAll();
      fitAll();
      scheduleSave();
      toast(`已插入 ${count} 张参考/配图至当前页（归属 P${state.pages.indexOf(page) + 1}，未新增页面）`);
    }
  }

  /* Attach reference image inside a right-hand modification card */
  async function addRefsToCard(annoId, fileList, sourceKind = 'file') {
    const page = getActivePage();
    const anno = page?.annotations.find((a) => a.id === annoId);
    if (!anno) return;
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    anno.refs = anno.refs || [];
    for (const f of files) {
      try { anno.refs.push(await readImageLossless(f, sourceKind)); }
      catch (e) { toast(e.message); }
    }
    renderAnnoList();
    scheduleSave();
    toast(`已为 #${getAnnoNum(page, annoId)} 挂载 ${files.length} 张参考图`);
  }

  /* Auto-extract text inside a rect annotation from any underlying PDF/OCR text layer */
  function extractTextInsideRect(page, a) {
    if (!page || a.kind !== 'rect') return null;
    const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
    const im = findImageAtPoint(page, cx, cy);
    if (!im || !Array.isArray(im.textItems) || !im.textItems.length) return null;
    const hits = [];
    for (const t of im.textItems) {
      const tx = im.x + (t.x / 100) * im.w;
      const ty = im.y + (t.y / 100) * im.h;
      const th = Math.max(6, (t.fs / 100) * im.h);
      const tw = t.w ? Math.max(8, (t.w / 100) * im.w) : th * Math.max(1, (t.s || '').length * 0.7);
      const tx2 = tx + tw, ty2 = ty + th;
      const overlapX = Math.max(0, Math.min(a.x + a.w, tx2) - Math.max(a.x, tx));
      const overlapY = Math.max(0, Math.min(a.y + a.h, ty2) - Math.max(a.y, ty));
      if (overlapX > 0 && overlapY >= th * 0.35) {
        hits.push({ s: t.s, x: tx, y: ty });
      }
    }
    if (!hits.length) return '';
    hits.sort((u, v) => (Math.abs(u.y - v.y) > 8 ? u.y - v.y : u.x - v.x));
    return hits.map((h) => h.s).join(' ').trim();
  }

  /* Check which image an annotation anchor sits on (tracks parent-child link even for annotations drawn on a ref image!) */
  function findImageAtPoint(page, x, y) {
    if (!page) return null;
    for (let i = page.images.length - 1; i >= 0; i--) {
      const im = page.images[i];
      if (x >= im.x && x <= im.x + im.w && y >= im.y && y <= im.y + im.h) return im;
    }
    return null;
  }

  /* ---------- Export Directory Persistence (separate prefs DB) ---------- */
  const PREFS_DB = 'DesignWhiteboardPrefs_v1';
  const PREFS_STORE = 'prefs';
  function openPrefsDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('no idb'));
      const req = indexedDB.open(PREFS_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(PREFS_STORE)) req.result.createObjectStore(PREFS_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function savePref(k, v) {
    try {
      const db = await openPrefsDB();
      await new Promise((res, rej) => {
        const tx = db.transaction(PREFS_STORE, 'readwrite');
        tx.objectStore(PREFS_STORE).put(v, k);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
    } catch {}
  }
  async function loadPref(k) {
    try {
      const db = await openPrefsDB();
      return await new Promise((res, rej) => {
        const tx = db.transaction(PREFS_STORE, 'readonly');
        const req = tx.objectStore(PREFS_STORE).get(k);
        req.onsuccess = () => res(req.result || null);
        req.onerror = () => rej(req.error);
      });
    } catch { return null; }
  }
  function updateExportDirHint() {
    const el = $('exportDirHint');
    const topBtn = $('btnOpenDirTop');
    if (el) {
      if (state.exportDir) {
        el.textContent = `本地直存：${state.exportDir}`;
      } else if (state.exportDirHandle?.name) {
        el.textContent = `浏览器授权目录：${state.exportDirHandle.name}`;
      } else {
        el.textContent = '未设置（默认浏览器下载）';
      }
    }
    if (topBtn) {
      topBtn.title = state.exportDir ? `一键打开保存文件夹：${state.exportDir}` : '一键打开 HTML 保存文件夹（需启动本地服务）';
    }
  }

  function updateRestorePrefUI() {
    const chk = $('chkKeepOnReload');
    const hint = $('restorePrefHint');
    if (chk) chk.checked = Boolean(state.keepOnReload);
    if (hint) hint.textContent = state.keepOnReload ? '当前：保留（取消后重开为空白）' : '当前：重开为空白（可用“恢复上次会话”）';
  }

  async function openExportFolder() {
    if (!state.exportDir) await detectOcrBridge();
    if (!state.exportDir) {
      toast('未检测到本地直存目录：请先双击新版「启动白板_含图片选字.bat」并保持黑窗口开启');
      return;
    }
    try {
      const r = await fetch(`${OCR_BASE}/api/open-export-dir`, { method: 'POST' });
      const data = await r.json();
      if (r.ok && data?.ok) {
        toast(`已打开：${data.exportDir}`);
      } else {
        toast(`打开失败：${data?.error || r.status}`);
      }
    } catch {
      toast('连接本地服务失败，请确认「启动白板_含图片选字.bat」黑窗口已开启');
    }
  }

  /* ---------- OCR Bridge (Local Dual Bilingual Windows OCR) ---------- */
  const OCR_BASE = location.protocol.startsWith('http') ? '' : 'http://127.0.0.1:18427';

  function updateOcrBadge(ok, langs = []) {
    const el = $('ocrIndicator');
    if (!el) return;
    el.classList.toggle('ocr-on', Boolean(ok));
    el.classList.toggle('ocr-off', !ok);
    if (ok) {
      el.textContent = 'OCR 已就绪';
      el.title = `本机离线中英文 OCR 已连接${langs.length ? '（' + langs.join(', ') + '）' : ''}，可直接选字`;
    } else {
      el.textContent = 'OCR 未连接';
      el.title = '点击重试连接；使用图片选字前请先双击「启动白板_含图片选字.bat」并保持黑色窗口开启';
    }
  }

  async function detectOcrBridge() {
    try {
      const r = await fetch(`${OCR_BASE}/api/ocr/ping`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      state.ocrAvailable = Boolean(d && d.ok);
      if (d && typeof d.exportDir === 'string') {
        state.exportDir = d.exportDir;
        updateExportDirHint();
      }
      updateOcrBadge(state.ocrAvailable, Array.isArray(d?.langs) ? d.langs : []);
    } catch {
      state.ocrAvailable = false;
      updateOcrBadge(false);
    }
    return state.ocrAvailable;
  }

  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl || '').split(',');
    const meta = parts[0] || '';
    const b64 = parts[1] || '';
    const mimeMatch = meta.match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function runOcrForImage(im) {
    if (!im) return;
    if (Array.isArray(im.textItems) && im.textItems.length) {
      setTool('textsel');
      toast(`此图已识别 ${im.textItems.length} 行文字，可直接拖选复制`);
      return;
    }
    if (im._ocrBusy) {
      toast('正在识别中，请稍候…');
      return;
    }
    const ok = await detectOcrBridge();
    if (!ok) {
      toast('未检测到本地 OCR 服务：请先双击「启动白板_含图片选字.bat」并保持黑色窗口开启');
      return;
    }
    im._ocrBusy = true;
    toast(`正在识别中英文文字：${im.filename}…`);
    try {
      const blob = dataUrlToBlob(im.dataUrl);
      const r = await fetch(`${OCR_BASE}/api/ocr`, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'application/octet-stream' },
        body: blob,
      });
      const text = await r.text();
      let data = null;
      try { data = JSON.parse(text); } catch { throw new Error(`服务返回异常（HTTP ${r.status}）`); }
      if (!r.ok || !data || !data.ok) throw new Error((data && data.error) || `HTTP ${r.status}`);
      const items = Array.isArray(data.items) ? data.items : (data.items ? [data.items] : []);
      im.textItems = items;
      renderBoardImages();
      renderSelectionBar();
      scheduleSave();
      if (items.length) {
        setTool('textsel');
        toast(`已识别 ${items.length} 行中英文文字！现在直接拖选文字即可`);
      } else {
        toast('未识别到文字（可确认图片是否清晰）');
      }
    } catch (err) {
      state.ocrAvailable = false;
      detectOcrBridge();
      toast(`识别失败：${err.message}`);
    } finally {
      im._ocrBusy = false;
    }
  }

  /* ---------- View / Transform ---------- */
  function screenToWorld(clientX, clientY) {
    const page = getActivePage();
    if (!page) return { x: 0, y: 0 };
    const rect = $('boardViewport').getBoundingClientRect();
    return {
      x: Math.round((clientX - rect.left - page.view.x) / page.view.zoom),
      y: Math.round((clientY - rect.top - page.view.y) / page.view.zoom),
    };
  }

  function applyViewTransform() {
    const page = getActivePage();
    const c = $('boardCanvas');
    if (!page) { c.style.transform = 'translate(0,0) scale(1)'; $('zoomLabel').textContent = '100%'; return; }
    page.view.zoom = Math.max(0.12, Math.min(4, page.view.zoom));
    c.style.transform = `translate(${page.view.x}px, ${page.view.y}px) scale(${page.view.zoom})`;
    c.style.setProperty('--rh', `${Math.round(12 / page.view.zoom)}px`);
    $('zoomLabel').textContent = `${Math.round(page.view.zoom * 100)}%`;
    renderOverlaySvg();
  }

  function zoomAt(factor, clientX = null, clientY = null) {
    const page = getActivePage();
    if (!page) return;
    const vp = $('boardViewport');
    const rect = vp.getBoundingClientRect();
    const cx = clientX !== null ? clientX - rect.left : rect.width / 2;
    const cy = clientY !== null ? clientY - rect.top : rect.height / 2;
    const oz = page.view.zoom;
    const nz = Math.max(0.12, Math.min(4, oz * factor));
    page.view.x = cx - ((cx - page.view.x) / oz) * nz;
    page.view.y = cy - ((cy - page.view.y) / oz) * nz;
    page.view.zoom = nz;
    applyViewTransform();
  }

  function fitAll() {
    const page = getActivePage();
    if (!page) return;
    const vp = $('boardViewport');
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    page.images.forEach((im) => {
      minX = Math.min(minX, im.x); minY = Math.min(minY, im.y);
      maxX = Math.max(maxX, im.x + im.w); maxY = Math.max(maxY, im.y + im.h);
    });
    page.annotations.forEach((a) => {
      minX = Math.min(minX, a.x, a.x2 ?? a.x); minY = Math.min(minY, a.y, a.y2 ?? a.y);
      maxX = Math.max(maxX, a.x + (a.w || 30), a.x2 ?? a.x); maxY = Math.max(maxY, a.y + (a.h || 30), a.y2 ?? a.y);
    });
    if (!isFinite(minX)) return;
    const pad = 56, bw = Math.max(100, maxX - minX), bh = Math.max(100, maxY - minY);
    const z = Math.max(0.15, Math.min(1.5, Math.min((vp.clientWidth - pad * 2) / bw, (vp.clientHeight - pad * 2) / bh)));
    page.view.zoom = z;
    page.view.x = Math.round((vp.clientWidth - bw * z) / 2 - minX * z);
    page.view.y = Math.round(Math.max(pad, (vp.clientHeight - bh * z) / 2) - minY * z);
    applyViewTransform();
  }

  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll('.tool-btn').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    $('boardViewport').className = `board-viewport tool-${tool}`;
    if (tool === 'textsel' && !state.ocrAvailable) {
      detectOcrBridge().then((ok) => {
        if (ok) toast('已连接本机离线 OCR，点击图片即可自动识别并选字');
      });
    }
  }

  /* ---------- Render All ---------- */
  function renderAll() {
    $('workspace').classList.toggle('pages-collapsed', state.sidebarCollapsed);
    const page = getActivePage();
    $('emptyHint').classList.toggle('hidden', Boolean(page));
    $('currentPageChip').textContent = page
      ? `P${state.pages.indexOf(page) + 1}/${state.pages.length} · ${page.images.filter((i) => i.role === 'ref').length} 张参考图`
      : '未建页';

    renderPagesSidebar();
    renderBoardImages();
    renderBoardNotes();
    renderAnnoList();
    renderSelectionBar();
    renderPalette();
    applyViewTransform();
  }

  function renderPagesSidebar() {
    $('pageCount').textContent = state.pages.length;
    const list = $('pageList');
    if (!state.pages.length) {
      list.innerHTML = `<div style="text-align:center;color:var(--text-muted);font-size:11px;padding:18px 8px;">暂无主图页面</div>`;
      return;
    }
    list.innerHTML = state.pages.map((p, i) => {
      const mainImg = p.images.find((im) => im.role === 'main') || p.images[0];
      const refCount = p.images.filter((im) => im.role === 'ref').length;
      const annoCount = p.annotations.length;
      const active = p.id === state.activePageId;
      return `<div class="page-card ${active ? 'active' : ''}" data-pg-id="${p.id}">
        <button class="page-del-btn" data-del-pg="${p.id}" title="删除此页面">×</button>
        <div class="page-thumb-wrap">
          <img src="${mainImg ? mainImg.dataUrl : ''}" alt="${escapeHtml(p.filename)}" />
          <span class="page-num-pill">P${i + 1}</span>
        </div>
        <div class="page-card-title" title="${escapeHtml(p.filename)}">${escapeHtml(p.filename)}</div>
        <div class="page-card-sub">
          <span>${annoCount} 处修改</span>
          <span>${refCount ? `${refCount} 张参考图` : '无参考图'}</span>
        </div>
      </div>`;
    }).join('');

    list.querySelectorAll('.page-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.dataset.delPg) return;
        state.activePageId = card.dataset.pgId;
        state.selType = null; state.selId = null;
        renderAll();
        fitAll();
      });
    });
    list.querySelectorAll('[data-del-pg]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pid = btn.dataset.delPg;
        const p = state.pages.find((x) => x.id === pid);
        if (p && (p.annotations.length || p.images.length > 1) && !confirm('删除此页面将一并移除归属它的参考图与全部修改点，确定吗？')) return;
        state.pages = state.pages.filter((x) => x.id !== pid);
        if (state.activePageId === pid) state.activePageId = state.pages[0]?.id || null;
        state.selType = null; state.selId = null;
        renderAll();
        scheduleSave();
      });
    });
  }

  function renderBoardImages() {
    const page = getActivePage();
    const layer = $('boardImagesLayer');
    if (!page) { layer.innerHTML = ''; return; }
    layer.innerHTML = page.images.map((im) => {
      const sel = state.selType === 'image' && state.selId === im.id;
      const isRef = im.role === 'ref';
      const isPdf = im.sourceKind === 'pdf';
      const hasText = Array.isArray(im.textItems) && im.textItems.length > 0;
      const textLayerHtml = hasText
        ? `<div class="pdf-text-layer">${im.textItems.map((t) => {
            const fsPx = Math.max(6, (t.fs / 100) * im.h);
            const ws = t.w ? `width:${t.w}%;` : '';
            return `<span style="left:${t.x}%;top:${t.y}%;${ws}font-size:${fsPx.toFixed(1)}px;">${escapeHtml(t.s)}</span>`;
          }).join('')}</div>`
        : '';
      const badges = [
        isRef ? '<span class="role-badge role-badge-ref">参考图</span>' : '<span class="role-badge role-badge-main">主图</span>',
        isPdf ? '<span class="role-badge role-badge-pdf">PDF</span>' : '',
        im.locked ? '<span class="role-badge role-badge-lock">已锁定</span>' : '',
      ].join('');
      return `<div class="wb-image ${isRef ? 'role-ref' : ''} ${im.locked ? 'locked' : ''} ${sel ? 'selected' : ''}" data-img-id="${im.id}"
          style="left:${im.x}px;top:${im.y}px;width:${im.w}px;height:${im.h}px;">
        <div class="wb-img-label">${badges}${escapeHtml(im.filename)} · ${im.w}×${im.h}</div>
        <img src="${im.dataUrl}" alt="${escapeHtml(im.filename)}" draggable="false" />
        ${textLayerHtml}
        <div class="wb-resize-handle wb-rh-nw" data-resize-img="${im.id}" data-corner="nw"></div>
        <div class="wb-resize-handle wb-rh-ne" data-resize-img="${im.id}" data-corner="ne"></div>
        <div class="wb-resize-handle wb-rh-sw" data-resize-img="${im.id}" data-corner="sw"></div>
        <div class="wb-resize-handle wb-rh-se" data-resize-img="${im.id}" data-corner="se"></div>
      </div>`;
    }).join('');
  }

  function renderBoardNotes() {
    const page = getActivePage();
    const layer = $('boardNotesLayer');
    if (!page) { layer.innerHTML = ''; return; }
    layer.innerHTML = page.annotations.filter((a) => a.kind === 'text').map((a) => {
      const num = getAnnoNum(page, a.id);
      const sel = state.selType === 'anno' && state.selId === a.id;
      const wStyle = a.w ? `width:${a.w}px;` : 'max-width:210px;';
      return `<div class="wb-note ${sel ? 'selected' : ''}" data-note-id="${a.id}"
          style="left:${a.x}px;top:${a.y}px;${wStyle}opacity:${a.done ? 0.5 : 1};">
        <div class="wb-note-head">
          <span class="wb-note-num" style="background:${a.color || '#d97706'}">${num}</span>
          <span class="wb-note-label">提示</span>
        </div>
        <div class="wb-note-body">${escapeHtml(a.note || a.copyText || '右侧填写提示说明…')}</div>
        <div class="wb-note-resize" data-resize-note="${a.id}" title="拖动调整提示宽度"></div>
      </div>`;
    }).join('');
  }

  function renderOverlaySvg(draft = null) {
    const page = getActivePage();
    const svg = $('boardOverlayLayer');
    if (!page) { svg.innerHTML = ''; return; }

    // Hairline Google-style stroke + SOLID SMALL numbered dots (opaque fill-opacity="1")
    const sw = Math.max(1.0, 1.35 / Math.max(0.3, page.view.zoom));
    const r = Math.max(7, 8.8 / Math.max(0.4, page.view.zoom));
    const fs = Math.round(r * 1.1);

    let defs = `<defs>`;
    ['#dc2626', '#2563eb', '#7c3aed', '#d97706', '#0d9488'].forEach((c) => {
      const id = 'ah_' + c.slice(1);
      defs += `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto-start-reverse">
        <path d="M0 1.2 L9 5 L0 8.8 z" fill="${c}"/>
      </marker>`;
    });
    defs += `</defs>`;

    let out = '';
    page.annotations.forEach((a, idx) => {
      if (a.kind === 'text') return;
      const num = idx + 1;
      const c = a.color || KIND_META[a.kind]?.color || '#dc2626';
      const sel = state.selType === 'anno' && state.selId === a.id;
      const op = a.done ? '0.45' : '1';
      const ah = 'ah_' + (c.slice(1).toLowerCase());

      if (a.kind === 'rect') {
        const hs = Math.max(5.5, 7 / Math.max(0.4, page.view.zoom));
        const bx = a.x - r * 0.55;
        const by = a.y - r * 0.55;
        out += `<g opacity="${op}">
          <rect class="anno-hit" data-anno-id="${a.id}" x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}"
            fill="${c}" fill-opacity="${sel ? '0.07' : '0.02'}" stroke="${c}" stroke-width="${sel ? sw * 1.45 : sw}" rx="2" />
          <circle class="anno-hit" data-anno-id="${a.id}" cx="${bx}" cy="${by}" r="${r}" fill="${c}" stroke="#fff" stroke-width="${sw * 0.7}" />
          <text x="${bx}" y="${by + fs * 0.35}" text-anchor="middle" fill="#fff" font-size="${fs}" font-weight="700" font-family="Arial,sans-serif" style="pointer-events:none;">${num}</text>
          ${sel ? `<rect class="anno-handle" data-resize-rect="${a.id}" x="${a.x + a.w - hs/2}" y="${a.y + a.h - hs/2}" width="${hs}" height="${hs}" fill="#fff" stroke="${c}" stroke-width="${sw}"/>` : ''}
        </g>`;
      } else if (a.kind === 'arrow') {
        const eh = Math.max(5.5, 6.8 / Math.max(0.4, page.view.zoom));
        out += `<g opacity="${op}">
          <line class="anno-hit" data-anno-id="${a.id}" x1="${a.x}" y1="${a.y}" x2="${a.x2}" y2="${a.y2}" stroke="#fff" stroke-width="${sw * 2.0}" stroke-linecap="round"/>
          <line class="anno-hit" data-anno-id="${a.id}" x1="${a.x}" y1="${a.y}" x2="${a.x2}" y2="${a.y2}" stroke="${c}" stroke-width="${sw * 1.15}" stroke-linecap="round" marker-end="url(#${ah})"/>
          <circle class="anno-hit" data-anno-id="${a.id}" cx="${a.x}" cy="${a.y}" r="${r}" fill="${c}" stroke="#fff" stroke-width="${sw * 0.7}" />
          <text x="${a.x}" y="${a.y + fs * 0.35}" text-anchor="middle" fill="#fff" font-size="${fs}" font-weight="700" font-family="Arial,sans-serif" style="pointer-events:none;">${num}</text>
          ${sel ? `
            <circle class="anno-handle" data-arrow-end="${a.id}:start" cx="${a.x}" cy="${a.y}" r="${eh}" fill="#fff" fill-opacity="0.3" stroke="${c}" stroke-width="${sw}" style="cursor:grab;"/>
            <circle class="anno-handle" data-arrow-end="${a.id}:end" cx="${a.x2}" cy="${a.y2}" r="${eh}" fill="#fff" stroke="${c}" stroke-width="${sw}" style="cursor:grab;"/>
          ` : ''}
        </g>`;
      } else if (a.kind === 'pin') {
        out += `<g opacity="${op}">
          <circle class="anno-hit" data-anno-id="${a.id}" cx="${a.x}" cy="${a.y}" r="${r}" fill="${c}" stroke="#fff" stroke-width="${sw * 0.7}" />
          <text x="${a.x}" y="${a.y + fs * 0.35}" text-anchor="middle" fill="#fff" font-size="${fs}" font-weight="700" font-family="Arial,sans-serif" style="pointer-events:none;">${num}</text>
        </g>`;
      }
    });

    if (draft) {
      if (draft.kind === 'rect') {
        out += `<rect x="${draft.x}" y="${draft.y}" width="${draft.w}" height="${draft.h}"
          fill="#dc2626" fill-opacity="0.04" stroke="#dc2626" stroke-width="${sw}" stroke-dasharray="${sw*3} ${sw*2}"/>`;
      } else if (draft.kind === 'arrow') {
        out += `<line x1="${draft.x}" y1="${draft.y}" x2="${draft.x2}" y2="${draft.y2}"
          stroke="#2563eb" stroke-width="${sw * 1.15}" stroke-dasharray="${sw*3} ${sw*2}" marker-end="url(#ah_2563eb)"/>`;
      }
    }

    svg.innerHTML = defs + out;
  }

  function renderSelectionBar() {
    const bar = $('selectionBar');
    const page = getActivePage();
    if (page && state.selType === 'image' && state.selId) {
      const im = page.images.find((x) => x.id === state.selId);
      if (im) {
        const isRef = im.role === 'ref';
        $('selBarInfo').textContent = `${isRef ? '[参考图] ' : '[主图] '}${im.filename}`;
        $('btnSelLock').textContent = im.locked ? '解锁' : '锁定';
        $('btnSelLock').classList.toggle('sel-accent', Boolean(im.locked));
        $('btnSelOcr').classList.toggle('hidden', im.sourceKind === 'pdf' || (Array.isArray(im.textItems) && im.textItems.length > 0));
        $('btnSelPromote').classList.toggle('hidden', !isRef);
        $('btnSelDemote').classList.toggle('hidden', isRef || state.pages.length < 2);
        ['btnSelLock', 'btnSelSmaller', 'btnSelLarger', 'btnSelBringFront', 'btnSelSendBack', 'btnSelDownload']
          .forEach((id) => $(id).classList.remove('hidden'));
        bar.classList.remove('hidden');
        return;
      }
    } else if (page && state.selType === 'anno' && state.selId) {
      const n = getAnnoNum(page, state.selId);
      if (n) {
        $('selBarInfo').textContent = `修改点 #${n}`;
        ['btnSelLock', 'btnSelOcr', 'btnSelSmaller', 'btnSelLarger', 'btnSelBringFront', 'btnSelSendBack', 'btnSelPromote', 'btnSelDemote', 'btnSelDownload']
          .forEach((id) => $(id).classList.add('hidden'));
        bar.classList.remove('hidden');
        return;
      }
    }
    bar.classList.add('hidden');
  }

  function renderAnnoList() {
    const page = getActivePage();
    const list = $('annoList');
    $('annoCount').textContent = page ? page.annotations.length : 0;
    if (!page || !page.annotations.length) {
      list.innerHTML = `<div class="anno-empty">当前页暂无修改点。<br/><br/>用 <b>框选(R)</b> / <b>箭头(A)</b> / <b>圆点(P)</b> / <b>提示(T)</b> 在主图或参考图上直接标记，右侧按 <b>文案 → 修改说明 → 参考图</b> 填写。</div>`;
      return;
    }

    list.innerHTML = page.annotations.map((a, idx) => {
      const num = idx + 1;
      const meta = KIND_META[a.kind] || KIND_META.rect;
      const sel = state.selType === 'anno' && state.selId === a.id;
      const targetImg = a.targetImageId ? page.images.find((im) => im.id === a.targetImageId) : null;
      const targetTag = targetImg?.role === 'ref' ? `<span class="anno-target-tag">标在参考图</span>` : '';

      const swHtml = (a.colors || []).map((c, ci) => `
        <span class="card-swatch-item">
          <span class="card-swatch-dot" style="background:${c.hex}"></span>
          <code data-copy-hex="${c.hex}">${c.hex}</code>
          <button class="card-swatch-del" data-del-sw="${a.id}:${ci}">×</button>
        </span>`).join('');

      const refsHtml = (a.refs || []).map((r) => `
        <div class="ref-thumb-card">
          <img src="${r.dataUrl}" alt="${escapeHtml(r.filename)}" data-zoom-ref="${a.id}:${r.id}" />
          <button class="ref-del-btn" data-del-ref="${a.id}:${r.id}">×</button>
          <div class="ref-thumb-foot">
            <span class="ref-thumb-name" title="${escapeHtml(r.filename)}">${escapeHtml(r.filename)}</span>
            <button class="tiny-icon-btn" data-dl-ref="${a.id}:${r.id}" title="下载无损原图">⬇</button>
          </div>
        </div>`).join('');

      const isTip = a.kind === 'text';
      const fieldsHtml = isTip
        ? `
          <div class="field-label-row">
            <span>提示说明</span>
            ${(a.note || a.copyText) ? `<button class="tiny-icon-btn" data-copy-btn="${a.id}" style="color:var(--primary)">复制</button>` : ''}
          </div>
          <textarea class="anno-field anno-note-box" data-field="note" data-id="${a.id}" placeholder="输入提示说明…">${escapeHtml(a.note || a.copyText || '')}</textarea>`
        : `
          <div class="field-label-row">
            <span>1. 文案（改成什么）</span>
            ${a.copyText ? `<button class="tiny-icon-btn" data-copy-btn="${a.id}" style="color:var(--primary)">复制</button>` : ''}
          </div>
          ${a.originalText ? `<div class="orig-text-chip" title="你选中的原文（不会随改写消失）"><span>原文：</span>${escapeHtml(a.originalText)}</div>` : ''}
          <textarea class="anno-field anno-copy-box" data-field="copyText" data-id="${a.id}" placeholder="${a.originalText ? '输入要把上面原文改成什么…' : '填写最终新文案，设计师可一键复制'}">${escapeHtml(a.copyText || '')}</textarea>
          <div class="field-label-row"><span>2. 修改说明（备注）</span></div>
          <textarea class="anno-field anno-note-box" data-field="note" data-id="${a.id}" placeholder="补充修改位置、排版或要求">${escapeHtml(a.note || '')}</textarea>`;

      return `<article class="anno-card ${sel ? 'selected' : ''}" data-card-id="${a.id}" style="opacity:${a.done ? 0.62 : 1}">
        <div class="anno-card-head">
          <span class="anno-num-badge" style="background:${a.color || meta.color}" data-focus-anno="${a.id}">${num}</span>
          <span class="anno-kind-label">${meta.label}</span>
          ${targetTag}
          <label class="anno-done-check"><input type="checkbox" data-done="${a.id}" ${a.done ? 'checked' : ''}/> 已改</label>
          <button class="tiny-icon-btn" data-del-anno="${a.id}" title="删除">🗑</button>
        </div>
        ${fieldsHtml}
        <div class="field-label-row">
          <span>${isTip ? '参考图 / 色值' : '3. 参考图 / 色值'}</span>
          <div style="display:flex;gap:4px;align-items:center;">
            <input type="color" data-pick-color="${a.id}" value="#005BAC" style="width:20px;height:18px;border:none;background:none;padding:0;cursor:pointer;" />
            <button class="btn-mini" data-eye="${a.id}">吸色</button>
            <button class="btn-mini" data-upload-ref="${a.id}">+ 参考图</button>
          </div>
        </div>
        ${swHtml ? `<div class="card-swatches">${swHtml}</div>` : ''}
        ${refsHtml ? `<div class="ref-grid">${refsHtml}</div>` : ''}
      </article>`;
    }).join('');

    list.querySelectorAll('.anno-card').forEach((card) => {
      card.addEventListener('mousedown', () => {
        const id = card.dataset.cardId;
        if (state.selId !== id || state.selType !== 'anno') {
          state.selType = 'anno'; state.selId = id;
          list.querySelectorAll('.anno-card').forEach((c) => c.classList.toggle('selected', c.dataset.cardId === id));
          renderOverlaySvg(); renderBoardNotes(); renderBoardImages(); renderSelectionBar();
        }
      });
    });
    list.querySelectorAll('[data-focus-anno]').forEach((el) => el.addEventListener('click', (e) => { e.stopPropagation(); focusAnno(el.dataset.focusAnno); }));
    list.querySelectorAll('[data-field]').forEach((el) => el.addEventListener('input', () => {
      const a = page.annotations.find((x) => x.id === el.dataset.id);
      if (!a) return;
      a[el.dataset.field] = el.value;
      if (a.kind === 'text') renderBoardNotes();
      scheduleSave();
    }));
    list.querySelectorAll('[data-done]').forEach((el) => el.addEventListener('change', () => {
      const a = page.annotations.find((x) => x.id === el.dataset.done);
      if (a) { a.done = el.checked; renderAll(); scheduleSave(); }
    }));
    list.querySelectorAll('[data-copy-btn]').forEach((el) => el.addEventListener('click', () => {
      const a = page.annotations.find((x) => x.id === el.dataset.copyBtn);
      const txt = a ? (a.kind === 'text' ? (a.note || a.copyText) : a.copyText) : '';
      if (txt) copyText(txt, a.kind === 'text' ? '提示说明' : '文案');
    }));
    list.querySelectorAll('[data-copy-hex]').forEach((el) => el.addEventListener('click', () => copyText(el.dataset.copyHex, el.dataset.copyHex)));
    list.querySelectorAll('[data-del-sw]').forEach((el) => el.addEventListener('click', () => {
      const [aid, i] = el.dataset.delSw.split(':');
      const a = page.annotations.find((x) => x.id === aid);
      if (a?.colors) { a.colors.splice(Number(i), 1); renderAnnoList(); scheduleSave(); }
    }));
    list.querySelectorAll('[data-pick-color]').forEach((el) => el.addEventListener('change', () => {
      const a = page.annotations.find((x) => x.id === el.dataset.pickColor);
      if (a) { a.colors = a.colors || []; a.colors.push({ hex: el.value.toUpperCase(), label: '' }); renderAnnoList(); scheduleSave(); }
    }));
    list.querySelectorAll('[data-eye]').forEach((el) => el.addEventListener('click', async () => {
      state.selType = 'anno'; state.selId = el.dataset.eye;
      if (window.EyeDropper) {
        try { const r = await new EyeDropper().open(); addPickedColor(r.sRGBHex.toUpperCase()); return; } catch { return; }
      }
      setTool('eyedropper'); toast('请在白板图片上点击吸色');
    }));
    list.querySelectorAll('[data-upload-ref]').forEach((el) => el.addEventListener('click', () => {
      state.cardRefTargetAnnoId = el.dataset.uploadRef;
      $('fileInputCardRef').value = ''; $('fileInputCardRef').click();
    }));
    list.querySelectorAll('[data-del-ref]').forEach((el) => el.addEventListener('click', () => {
      const [aid, rid] = el.dataset.delRef.split(':');
      const a = page.annotations.find((x) => x.id === aid);
      if (a) { a.refs = (a.refs || []).filter((r) => r.id !== rid); renderAnnoList(); scheduleSave(); }
    }));
    list.querySelectorAll('[data-dl-ref]').forEach((el) => el.addEventListener('click', () => {
      const [aid, rid] = el.dataset.dlRef.split(':');
      const r = page.annotations.find((x) => x.id === aid)?.refs?.find((x) => x.id === rid);
      if (r) downloadDataUrl(r.dataUrl, r.filename);
    }));
    list.querySelectorAll('[data-zoom-ref]').forEach((el) => el.addEventListener('click', () => {
      const [aid, rid] = el.dataset.zoomRef.split(':');
      const r = page.annotations.find((x) => x.id === aid)?.refs?.find((x) => x.id === rid);
      if (r) {
        state.lightboxAsset = r;
        $('lightboxTitle').textContent = `${r.filename} · ${r.naturalW}×${r.naturalH} px · ${formatBytes(r.size)}`;
        $('lightboxImg').src = r.dataUrl;
        $('lightbox').classList.remove('hidden');
      }
    }));
    list.querySelectorAll('[data-del-anno]').forEach((el) => el.addEventListener('click', () => {
      pushUndo();
      const id = el.dataset.delAnno;
      page.annotations = page.annotations.filter((x) => x.id !== id);
      if (state.selId === id) { state.selId = null; state.selType = null; }
      renderAll(); scheduleSave();
    }));
  }

  function renderPalette() {
    $('paletteList').innerHTML = state.palette.map((c, i) => `
      <div class="swatch-chip" data-pidx="${i}">
        <span class="swatch-dot" style="background:${c.hex}"></span>
        <div style="min-width:0;flex:1;"><div class="swatch-hex">${c.hex}</div><div class="swatch-name">${escapeHtml(c.label || '')}</div></div>
      </div>`).join('');
    $('paletteList').querySelectorAll('.swatch-chip').forEach((ch) => ch.addEventListener('click', () => {
      const c = state.palette[Number(ch.dataset.pidx)];
      copyText(c.hex, c.hex);
      const page = getActivePage();
      if (page && state.selType === 'anno' && state.selId) {
        const a = page.annotations.find((x) => x.id === state.selId);
        if (a) { a.colors = a.colors || []; if (!a.colors.some((x) => x.hex === c.hex)) { a.colors.push({ hex: c.hex, label: c.label || '' }); renderAnnoList(); scheduleSave(); } }
      }
    }));
  }

  function addPickedColor(hex) {
    hex = normalizeHex(hex);
    if (!hex) return;
    copyText(hex, hex);
    const page = getActivePage();
    if (page && state.selType === 'anno' && state.selId) {
      const a = page.annotations.find((x) => x.id === state.selId);
      if (a) { a.colors = a.colors || []; a.colors.push({ hex, label: '吸取色' }); renderAnnoList(); scheduleSave(); return; }
    }
    if (!state.palette.some((p) => p.hex === hex)) { state.palette.push({ hex, label: '吸取色' }); renderPalette(); scheduleSave(); }
  }

  function focusAnno(id) {
    const page = getActivePage();
    const a = page?.annotations.find((x) => x.id === id);
    if (!a) return;
    state.selType = 'anno'; state.selId = id;
    const vp = $('boardViewport');
    const tx = a.kind === 'rect' ? a.x + a.w / 2 : a.kind === 'arrow' ? (a.x + a.x2) / 2 : a.x;
    const ty = a.kind === 'rect' ? a.y + a.h / 2 : a.kind === 'arrow' ? (a.y + a.y2) / 2 : a.y;
    page.view.x = Math.round(vp.clientWidth / 2 - tx * page.view.zoom);
    page.view.y = Math.round(vp.clientHeight / 2 - ty * page.view.zoom);
    renderAll();
    document.querySelector(`[data-card-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function focusNewCardCopy(id) {
    requestAnimationFrame(() => {
      const c = document.querySelector(`[data-card-id="${id}"]`);
      if (c) {
        c.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        (c.querySelector('.anno-copy-box') || c.querySelector('.anno-note-box'))?.focus();
      }
    });
  }

  function sampleColorAt(page, wp) {
    if (!page) return null;
    const im = findImageAtPoint(page, wp.x, wp.y);
    if (!im) return null;
    const el = document.querySelector(`[data-img-id="${im.id}"] img`);
    if (!el) return null;
    const c = document.createElement('canvas');
    c.width = im.naturalW; c.height = im.naturalH;
    c.getContext('2d').drawImage(el, 0, 0, im.naturalW, im.naturalH);
    const px = Math.min(im.naturalW - 1, Math.max(0, Math.round(((wp.x - im.x) / im.w) * im.naturalW)));
    const py = Math.min(im.naturalH - 1, Math.max(0, Math.round(((wp.y - im.y) / im.h) * im.naturalH)));
    const d = c.getContext('2d').getImageData(px, py, 1, 1).data;
    return rgbToHex(d[0], d[1], d[2]);
  }

  /* ---------- Whiteboard Pointer Engine ---------- */
  function initPointer() {
    const vp = $('boardViewport');
    let drag = null;

    vp.addEventListener('pointerdown', (e) => {
      const page = getActivePage();
      if (!page || e.target.closest('.selection-bar') || e.target.closest('.drop-card')) return;
      const wp = screenToWorld(e.clientX, e.clientY);

      if (e.button === 1) {
        drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: page.view.x, vy: page.view.y };
        vp.classList.add('panning'); vp.setPointerCapture(e.pointerId); return;
      }

      // Text selection mode: NEVER drag/move images!
      if (state.tool === 'textsel') {
        const imEl = e.target.closest('.wb-image');
        if (imEl && !imEl.querySelector('.pdf-text-layer')) {
          const im = page.images.find((x) => x.id === imEl.dataset.imgId);
          if (im) runOcrForImage(im);
        }
        return;
      }

      if (state.tool === 'eyedropper') {
        const hex = sampleColorAt(page, wp);
        if (hex) addPickedColor(hex); else toast('请点击在图片上吸取颜色');
        setTool('select'); return;
      }

      if (state.tool === 'pin') {
        pushUndo();
        const tImg = findImageAtPoint(page, wp.x, wp.y);
        const a = { id: uid('a'), kind: 'pin', targetImageId: tImg?.id || null, x: wp.x, y: wp.y, color: '#7c3aed', copyText: '', note: '', done: false, colors: [], refs: [] };
        page.annotations.push(a); state.selType = 'anno'; state.selId = a.id;
        renderAll(); scheduleSave(); focusNewCardCopy(a.id); return;
      }

      if (state.tool === 'text') {
        pushUndo();
        const tImg = findImageAtPoint(page, wp.x, wp.y);
        const a = { id: uid('a'), kind: 'text', targetImageId: tImg?.id || null, x: wp.x, y: wp.y, color: '#d97706', copyText: '', note: '', done: false, colors: [], refs: [] };
        page.annotations.push(a); state.selType = 'anno'; state.selId = a.id;
        setTool('select'); renderAll(); scheduleSave(); focusNewCardCopy(a.id); return;
      }

      if (state.tool === 'rect' || state.tool === 'arrow') {
        drag = { mode: 'draw', kind: state.tool, start: wp };
        vp.setPointerCapture(e.pointerId); return;
      }

      // Select / move / resize
      const rh = e.target.closest('[data-resize-img]');
      if (rh) {
        const im = page.images.find((x) => x.id === rh.dataset.resizeImg);
        if (im && !im.locked) {
          pushUndo();
          drag = { mode: 'resize-img', im, corner: rh.dataset.corner || 'se', start: wp, ox: im.x, oy: im.y, ow: im.w, oh: im.h, ratio: im.naturalH / im.naturalW };
          vp.setPointerCapture(e.pointerId);
        }
        return;
      }

      const ae = e.target.closest('[data-arrow-end]');
      if (ae) {
        const [aid, which] = ae.dataset.arrowEnd.split(':');
        const a = page.annotations.find((x) => x.id === aid);
        if (a) { pushUndo(); drag = { mode: 'drag-arrow-end', a, which }; vp.setPointerCapture(e.pointerId); }
        return;
      }

      const rr = e.target.closest('[data-resize-rect]');
      if (rr) {
        const a = page.annotations.find((x) => x.id === rr.dataset.resizeRect);
        if (a) { pushUndo(); drag = { mode: 'resize-rect', a, start: wp, ow: a.w, oh: a.h }; vp.setPointerCapture(e.pointerId); }
        return;
      }

      const ah = e.target.closest('[data-anno-id]');
      if (ah) {
        const a = page.annotations.find((x) => x.id === ah.dataset.annoId);
        if (a) {
          state.selType = 'anno'; state.selId = a.id; pushUndo();
          drag = { mode: 'move-anno', a, start: wp, ox: a.x, oy: a.y, ox2: a.x2, oy2: a.y2 };
          vp.setPointerCapture(e.pointerId); renderAll();
          document.querySelector(`[data-card-id="${a.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }

      const rNote = e.target.closest('[data-resize-note]');
      if (rNote) {
        const a = page.annotations.find((x) => x.id === rNote.dataset.resizeNote);
        if (a) { pushUndo(); drag = { mode: 'resize-note', a, start: wp, ow: a.w || 160 }; vp.setPointerCapture(e.pointerId); }
        return;
      }

      const nt = e.target.closest('[data-note-id]');
      if (nt) {
        const a = page.annotations.find((x) => x.id === nt.dataset.noteId);
        if (a) {
          state.selType = 'anno'; state.selId = a.id; pushUndo();
          drag = { mode: 'move-anno', a, start: wp, ox: a.x, oy: a.y };
          vp.setPointerCapture(e.pointerId); renderAll();
        }
        return;
      }

      const imEl = e.target.closest('[data-img-id]');
      if (imEl) {
        const im = page.images.find((x) => x.id === imEl.dataset.imgId);
        if (im) {
          state.selType = 'image'; state.selId = im.id;
          if (!im.locked) {
            pushUndo();
            drag = { mode: 'move-img', im, start: wp, ox: im.x, oy: im.y };
            vp.setPointerCapture(e.pointerId);
          } else {
            // Truly locked: select so user can unlock, NO move, NO resize, NO canvas pan!
            drag = null;
          }
          renderAll();
        }
        return;
      }

      state.selType = null; state.selId = null;
      drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: page.view.x, vy: page.view.y };
      vp.classList.add('panning'); vp.setPointerCapture(e.pointerId);
      renderBoardImages(); renderOverlaySvg(); renderBoardNotes(); renderSelectionBar(); renderAnnoList();
    });

    vp.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const page = getActivePage();
      if (!page) return;
      if (drag.mode === 'pan') {
        page.view.x = drag.vx + (e.clientX - drag.sx);
        page.view.y = drag.vy + (e.clientY - drag.sy);
        applyViewTransform(); return;
      }
      const wp = screenToWorld(e.clientX, e.clientY);
      if (drag.mode === 'draw') {
        if (drag.kind === 'rect') {
          renderOverlaySvg({ kind: 'rect', x: Math.min(drag.start.x, wp.x), y: Math.min(drag.start.y, wp.y), w: Math.abs(wp.x - drag.start.x), h: Math.abs(wp.y - drag.start.y) });
        } else {
          let ex = wp.x, ey = wp.y;
          if (e.shiftKey) {
            if (Math.abs(ex - drag.start.x) >= Math.abs(ey - drag.start.y)) ey = drag.start.y;
            else ex = drag.start.x;
          }
          renderOverlaySvg({ kind: 'arrow', x: drag.start.x, y: drag.start.y, x2: ex, y2: ey });
        }
      } else if (drag.mode === 'move-img') {
        drag.im.x = drag.ox + (wp.x - drag.start.x);
        drag.im.y = drag.oy + (wp.y - drag.start.y);
        renderBoardImages();
      } else if (drag.mode === 'resize-img') {
        const dx = wp.x - drag.start.x;
        const nw = Math.max(80, drag.corner.includes('w') ? drag.ow - dx : drag.ow + dx);
        const nh = Math.round(nw * drag.ratio);
        if (drag.corner.includes('w')) drag.im.x = Math.round(drag.ox + (drag.ow - nw));
        if (drag.corner.includes('n')) drag.im.y = Math.round(drag.oy + (drag.oh - nh));
        drag.im.w = Math.round(nw); drag.im.h = nh;
        renderBoardImages(); renderSelectionBar();
      } else if (drag.mode === 'move-anno') {
        const dx = wp.x - drag.start.x, dy = wp.y - drag.start.y;
        drag.a.x = drag.ox + dx; drag.a.y = drag.oy + dy;
        if (drag.a.kind === 'arrow') { drag.a.x2 = drag.ox2 + dx; drag.a.y2 = drag.oy2 + dy; }
        renderOverlaySvg(); renderBoardNotes();
      } else if (drag.mode === 'drag-arrow-end') {
        const a = drag.a;
        let nx = wp.x, ny = wp.y;
        const ax = drag.which === 'start' ? a.x2 : a.x;
        const ay = drag.which === 'start' ? a.y2 : a.y;
        if (e.shiftKey) {
          if (Math.abs(nx - ax) >= Math.abs(ny - ay)) ny = ay;
          else nx = ax;
        }
        if (drag.which === 'start') { a.x = nx; a.y = ny; }
        else { a.x2 = nx; a.y2 = ny; }
        renderOverlaySvg();
      } else if (drag.mode === 'resize-note') {
        drag.a.w = Math.max(76, Math.min(440, Math.round(drag.ow + (wp.x - drag.start.x))));
        renderBoardNotes();
      } else if (drag.mode === 'resize-rect') {
        drag.a.w = Math.max(20, drag.ow + (wp.x - drag.start.x));
        drag.a.h = Math.max(20, drag.oh + (wp.y - drag.start.y));
        renderOverlaySvg();
      }
    });

    vp.addEventListener('pointerup', (e) => {
      if (!drag) return;
      const page = getActivePage();
      if (drag.mode === 'pan') {
        vp.classList.remove('panning');
      } else if (page && drag.mode === 'draw') {
        const wp = screenToWorld(e.clientX, e.clientY);
        const tImg = findImageAtPoint(page, drag.start.x, drag.start.y);
        if (drag.kind === 'rect') {
          const w = Math.abs(wp.x - drag.start.x), h = Math.abs(wp.y - drag.start.y);
          if (w > 10 && h > 10) {
            pushUndo();
            const a = { id: uid('a'), kind: 'rect', targetImageId: tImg?.id || null, x: Math.min(drag.start.x, wp.x), y: Math.min(drag.start.y, wp.y), w, h, color: '#dc2626', copyText: '', note: '', done: false, colors: [], refs: [] };
            page.annotations.push(a); state.selType = 'anno'; state.selId = a.id;
            renderAll(); scheduleSave(); focusNewCardCopy(a.id);
          } else renderOverlaySvg();
        } else {
          let ex = wp.x, ey = wp.y;
          if (e.shiftKey) {
            if (Math.abs(ex - drag.start.x) >= Math.abs(ey - drag.start.y)) ey = drag.start.y;
            else ex = drag.start.x;
          }
          if (Math.hypot(ex - drag.start.x, ey - drag.start.y) > 14) {
            pushUndo();
            const a = { id: uid('a'), kind: 'arrow', targetImageId: tImg?.id || null, x: drag.start.x, y: drag.start.y, x2: ex, y2: ey, color: '#2563eb', copyText: '', note: '', done: false, colors: [], refs: [] };
            page.annotations.push(a); state.selType = 'anno'; state.selId = a.id;
            renderAll(); scheduleSave(); focusNewCardCopy(a.id);
          } else renderOverlaySvg();
        }
      } else if (page && (drag.mode === 'resize-rect' || drag.mode === 'move-anno') && drag.a?.kind === 'rect') {
        const updated = extractTextInsideRect(page, drag.a);
        if (updated !== null && (drag.a.originalText || updated)) {
          drag.a.originalText = updated;
          renderAnnoList();
        }
        scheduleSave();
      } else {
        scheduleSave();
      }
      drag = null;
    });

    vp.addEventListener('wheel', (e) => {
      const page = getActivePage();
      if (!page) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(e.deltaY < 0 ? 1.12 : 0.89, e.clientX, e.clientY);
      else { page.view.x -= e.deltaX; page.view.y -= e.deltaY; applyViewTransform(); }
    }, { passive: false });
  }

  /* ---------- Demo Multi-Page Project ---------- */
  function makeCanvasAsset(w, h, fn, filename) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    fn(c.getContext('2d'), w, h);
    const dataUrl = c.toDataURL('image/png');
    return { id: uid('img'), filename, mime: 'image/png', size: Math.round(dataUrl.length * 0.75), naturalW: w, naturalH: h, dataUrl, sourceKind: 'file', textItems: [] };
  }

  function loadDemo() {
    const p1Main = makeCanvasAsset(700, 1000, (ctx, w, h) => {
      ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, w, h);
      const g = ctx.createLinearGradient(0, 0, w, 160); g.addColorStop(0, '#005BAC'); g.addColorStop(1, '#0284C7');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, 160);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 34px sans-serif'; ctx.fillText('P1 · 宣传长图示例', 40, 80);
      ctx.font = '18px sans-serif'; ctx.fillStyle = '#dbeafe'; ctx.fillText('主图 + 归属本页的 1 张参考图（不占用左侧页面）', 40, 125);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#cbd5e1'; ctx.fillRect(36, 210, 628, 300); ctx.strokeRect(36, 210, 628, 300);
      ctx.fillStyle = '#dc2626'; ctx.font = 'bold 28px sans-serif'; ctx.fillText('重点模块标题', 64, 270);
      ctx.fillStyle = '#475569'; ctx.font = '20px sans-serif'; ctx.fillText('需把右侧参考图移到此处下方', 64, 330);
    }, '宣传长图_第1页.png');

    const p1Ref = makeCanvasAsset(400, 260, (ctx, w, h) => {
      ctx.fillStyle = '#f0fdfa'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#0d9488'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = '#0f766e'; ctx.font = 'bold 24px sans-serif'; ctx.fillText('参考图：配图与版式说明', 28, 60);
      ctx.fillStyle = '#334155'; ctx.font = '18px sans-serif';
      ctx.fillText('• 归属 P1，左侧不单开页面', 28, 120);
      ctx.fillText('• 也可以直接在它上面标注修改', 28, 165);
    }, '版式配图参考.png');

    const p2Main = makeCanvasAsset(700, 520, (ctx, w, h) => {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0f5ea8'; ctx.fillRect(0, 0, w, 120);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 34px sans-serif'; ctx.fillText('P2 · 产品单页示例', 40, 74);
      ctx.fillStyle = '#0f172a'; ctx.font = '22px sans-serif'; ctx.fillText('点击左侧 P1 / P2 或按 ↑↓ 可切换', 40, 220);
    }, '产品单页_第2页.png');

    const p1RefId = p1Ref.id;
    hydrateProject({
      meta: { title: '演示_多页父子关联修改单', date: todayStr() },
      palette: DEFAULT_PALETTE.map((c) => ({ ...c })),
      pages: [
        {
          id: uid('pg'), filename: p1Main.filename, view: { x: 60, y: 50, zoom: 1 },
          images: [
            { ...p1Main, role: 'main', locked: false, x: 0, y: 0, w: 540, h: 771 },
            { ...p1Ref, role: 'ref', locked: false, x: 620, y: 140, w: 380, h: 247 },
          ],
          annotations: [
            { id: uid('a'), kind: 'rect', targetImageId: p1Main.id, x: 40, y: 205, w: 380, h: 66, color: '#dc2626', copyText: '重点模块：核心亮点与说明', note: '标题加粗，参考右侧配图', done: false, colors: [], refs: [] },
            { id: uid('a'), kind: 'arrow', targetImageId: p1Main.id, x: 425, y: 238, x2: 615, y2: 248, color: '#2563eb', copyText: '将右侧配图排版到主图该模块下方', note: '', done: false, colors: [], refs: [] },
            { id: uid('a'), kind: 'pin', targetImageId: p1RefId, x: 760, y: 295, color: '#7c3aed', copyText: '把这行字改成统一字号', note: '标在参考图上的修改点同样归属 P1', done: false, colors: [], refs: [] },
          ],
        },
        {
          id: uid('pg'), filename: p2Main.filename, view: { x: 60, y: 50, zoom: 1 },
          images: [{ ...p2Main, role: 'main', locked: false, x: 0, y: 0, w: 620, h: 460 }],
          annotations: [
            { id: uid('a'), kind: 'pin', targetImageId: p2Main.id, x: 260, y: 190, color: '#7c3aed', copyText: '检查产品参数与角标', note: '', done: false, colors: [], refs: [] },
          ],
        },
      ],
    });
    toast('已载入演示：左侧 2 页主图（可折叠），P1 内的参考图不单独占页');
  }

  /* ---------- Events ---------- */
  function initEvents() {
    $('projectTitle').value = state.meta.title;
    $('projectDate').value = state.meta.date;
    $('projectTitle').addEventListener('input', (e) => { state.meta.title = e.target.value; scheduleSave(); });
    $('projectDate').addEventListener('change', (e) => { state.meta.date = e.target.value; scheduleSave(); });

    $('ocrIndicator')?.addEventListener('click', async () => {
      const ok = await detectOcrBridge();
      toast(ok ? '本地中英文 OCR 已连接，可以直接「选字 (S)」或点「提取文字」' : '仍未检测到 OCR 服务：请双击「启动白板_含图片选字.bat」并保持黑窗口开启');
    });

    $('btnTogglePages').addEventListener('click', () => {
      state.sidebarCollapsed = !state.sidebarCollapsed;
      $('workspace').classList.toggle('pages-collapsed', state.sidebarCollapsed);
      setTimeout(() => applyViewTransform(), 180);
    });

    const openMainPicker = () => { $('fileInputPages').value = ''; $('fileInputPages').click(); };
    $('btnAddPage').addEventListener('click', openMainPicker);
    $('btnAddPageSide').addEventListener('click', openMainPicker);
    $('btnPickInitial').addEventListener('click', openMainPicker);
    $('btnLoadDemo').addEventListener('click', loadDemo);
    $('fileInputPages').addEventListener('change', (e) => addMainPages(e.target.files, 'file'));

    $('btnInsertRef').addEventListener('click', () => { $('fileInputBoardRef').value = ''; $('fileInputBoardRef').click(); });
    $('fileInputBoardRef').addEventListener('change', (e) => insertRefImagesToCurrentPage(e.target.files, null, 'file'));
    $('fileInputCardRef').addEventListener('change', (e) => {
      if (state.cardRefTargetAnnoId) addRefsToCard(state.cardRefTargetAnnoId, e.target.files, 'file');
    });

    document.querySelectorAll('.tool-btn').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
    $('btnUndo').addEventListener('click', undo);
    $('btnZoomIn').addEventListener('click', () => zoomAt(1.2));
    $('btnZoomOut').addEventListener('click', () => zoomAt(0.83));
    $('btnFitAll').addEventListener('click', fitAll);

    // Selection bar controls
    $('btnSelLock').addEventListener('click', () => {
      const page = getActivePage();
      const im = page?.images.find((x) => x.id === state.selId);
      if (!im) return;
      im.locked = !im.locked;
      renderAll(); scheduleSave();
      toast(im.locked ? '图片已锁定（不会误触拖动）' : '图片已解锁');
    });
    $('btnSelOcr').addEventListener('click', () => {
      const im = getActivePage()?.images.find((x) => x.id === state.selId);
      if (im) runOcrForImage(im);
    });
    const scaleSel = (f) => {
      const im = getActivePage()?.images.find((x) => x.id === state.selId);
      if (!im || im.locked) return;
      pushUndo();
      im.w = Math.max(80, Math.min(4000, Math.round(im.w * f)));
      im.h = Math.round((im.naturalH / im.naturalW) * im.w);
      renderBoardImages(); renderSelectionBar(); scheduleSave();
    };
    $('btnSelSmaller').addEventListener('click', () => scaleSel(0.8));
    $('btnSelLarger').addEventListener('click', () => scaleSel(1.25));
    $('btnSelBringFront').addEventListener('click', () => {
      const page = getActivePage();
      const idx = page?.images.findIndex((x) => x.id === state.selId);
      if (idx >= 0) { pushUndo(); const [im] = page.images.splice(idx, 1); page.images.push(im); renderBoardImages(); scheduleSave(); }
    });
    $('btnSelSendBack').addEventListener('click', () => {
      const page = getActivePage();
      const idx = page?.images.findIndex((x) => x.id === state.selId);
      if (idx >= 0) { pushUndo(); const [im] = page.images.splice(idx, 1); page.images.unshift(im); renderBoardImages(); scheduleSave(); }
    });
    $('btnSelPromote').addEventListener('click', () => {
      const page = getActivePage();
      const idx = page?.images.findIndex((x) => x.id === state.selId && x.role === 'ref');
      if (idx < 0) return;
      const [im] = page.images.splice(idx, 1);
      const movedAnnos = page.annotations.filter((a) => a.targetImageId === im.id);
      page.annotations = page.annotations.filter((a) => a.targetImageId !== im.id);
      const dx = -im.x, dy = -im.y;
      const newPg = {
        id: uid('pg'), filename: im.filename, view: { x: 60, y: 50, zoom: 1 },
        images: [{ ...im, role: 'main', x: 0, y: 0 }],
        annotations: movedAnnos.map((a) => ({
          ...a, x: a.x + dx, y: a.y + dy,
          ...(a.kind === 'arrow' ? { x2: a.x2 + dx, y2: a.y2 + dy } : {}),
        })),
      };
      state.pages.push(newPg);
      state.activePageId = newPg.id;
      state.selType = 'image'; state.selId = im.id;
      renderAll(); fitAll(); scheduleSave();
      toast('已转为独立主图页（点「改为参考图」可随时合回）');
    });
    $('btnSelDemote').addEventListener('click', () => {
      if (state.pages.length < 2) return toast('至少需要 2 个页面才能合并为参考图');
      const curIdx = state.pages.findIndex((p) => p.id === state.activePageId);
      if (curIdx < 0) return;
      const targetIdx = curIdx > 0 ? curIdx - 1 : 1;
      const curPg = state.pages[curIdx];
      const tgtPg = state.pages[targetIdx];
      const rightMost = Math.max(...tgtPg.images.map((i) => i.x + i.w));
      const topMost = Math.min(...tgtPg.images.map((i) => i.y));
      const mainIm = curPg.images.find((i) => i.role === 'main') || curPg.images[0];
      const shiftX = rightMost + 56 - mainIm.x;
      const shiftY = topMost - mainIm.y;
      curPg.images.forEach((im) => {
        tgtPg.images.push({ ...im, role: 'ref', x: im.x + shiftX, y: im.y + shiftY });
      });
      curPg.annotations.forEach((a) => {
        tgtPg.annotations.push({
          ...a, x: a.x + shiftX, y: a.y + shiftY,
          ...(a.kind === 'arrow' ? { x2: a.x2 + shiftX, y2: a.y2 + shiftY } : {}),
        });
      });
      state.pages.splice(curIdx, 1);
      state.activePageId = tgtPg.id;
      state.selType = 'image'; state.selId = mainIm.id;
      renderAll(); fitAll(); scheduleSave();
      toast(`已合并回 P${state.pages.indexOf(tgtPg) + 1} 作为参考图`);
    });
    $('btnSelDownload').addEventListener('click', () => {
      const im = getActivePage()?.images.find((x) => x.id === state.selId);
      if (!im) return;
      if (im.pdfId && state.pdfFiles[im.pdfId]) downloadDataUrl(state.pdfFiles[im.pdfId].dataUrl, state.pdfFiles[im.pdfId].filename);
      else downloadDataUrl(im.dataUrl, im.filename);
    });
    $('btnSelDelete').addEventListener('click', deleteSelected);

    // PDF / OCR text pick popover — capture EXACT selection rect in world coordinates!
    document.addEventListener('mouseup', () => {
      if (state.tool !== 'textsel') { $('textPickPopover').classList.add('hidden'); return; }
      const sel = window.getSelection();
      const txt = (sel ? sel.toString() : '').trim();
      if (!txt || !sel.rangeCount) { $('textPickPopover').classList.add('hidden'); return; }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect.width && !rect.height) { $('textPickPopover').classList.add('hidden'); return; }
      state.lastPickedText = txt;
      state.lastPickedRect = {
        left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
      };
      const pop = $('textPickPopover');
      pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 220, rect.left))}px`;
      pop.style.top = `${Math.max(60, rect.top - 40)}px`;
      pop.classList.remove('hidden');
    });
    $('btnCopyPickedText').addEventListener('click', () => {
      if (state.lastPickedText) copyText(state.lastPickedText, '选中文字');
      $('textPickPopover').classList.add('hidden');
    });
    $('btnMakeAnnoFromText').addEventListener('click', () => {
      const page = getActivePage();
      if (!page || !state.lastPickedText) return;
      pushUndo();

      // Anchor directly onto the selected text like a PDF editor (thin box + small corner badge)!
      let ax = 40, ay = 40, aw = 140, ah = 28;
      if (state.lastPickedRect) {
        const p1 = screenToWorld(state.lastPickedRect.left, state.lastPickedRect.top);
        const p2 = screenToWorld(state.lastPickedRect.right, state.lastPickedRect.bottom);
        ax = Math.min(p1.x, p2.x) - 2;
        ay = Math.min(p1.y, p2.y) - 2;
        aw = Math.max(24, Math.abs(p2.x - p1.x) + 4);
        ah = Math.max(18, Math.abs(p2.y - p1.y) + 4);
      }
      const tImg = findImageAtPoint(page, ax + aw / 2, ay + ah / 2);
      const a = {
        id: uid('a'), kind: 'rect', targetImageId: tImg?.id || null,
        x: ax, y: ay, w: aw, h: ah,
        color: '#2563eb', originalText: state.lastPickedText, copyText: '', note: '', done: false, colors: [], refs: [],
      };
      page.annotations.push(a); state.selType = 'anno'; state.selId = a.id;
      try { window.getSelection()?.removeAllRanges(); } catch {}
      $('textPickPopover').classList.add('hidden');
      setTool('select');
      renderAll(); scheduleSave(); focusNewCardCopy(a.id);
      toast('已在选中文字处添加细框与编号，右侧直接改写即可');
    });

    // Palette
    $('btnPaletteToggle').addEventListener('click', () => $('paletteDrawer').classList.toggle('hidden'));
    $('btnAddPaletteColor').addEventListener('click', () => $('colorModal').classList.remove('hidden'));
    $('btnCancelColor').addEventListener('click', () => $('colorModal').classList.add('hidden'));
    $('modalColorPicker').addEventListener('input', (e) => { $('modalColorHex').value = e.target.value.toUpperCase(); });
    $('modalColorHex').addEventListener('input', (e) => { const h = normalizeHex(e.target.value); if (h) $('modalColorPicker').value = h; });
    $('btnSaveColor').addEventListener('click', () => {
      const hex = normalizeHex($('modalColorHex').value);
      if (!hex) return toast('请输入 6 位色值');
      state.palette.push({ hex, label: $('modalColorLabel').value.trim() || '' });
      $('modalColorLabel').value = ''; $('colorModal').classList.add('hidden');
      renderPalette(); scheduleSave();
    });

    // Lightbox
    $('btnLightboxClose').addEventListener('click', () => $('lightbox').classList.add('hidden'));
    $('lightbox').addEventListener('click', (e) => { if (e.target === $('lightbox')) $('lightbox').classList.add('hidden'); });
    $('btnLightboxDownload').addEventListener('click', () => { if (state.lightboxAsset) downloadDataUrl(state.lightboxAsset.dataUrl, state.lightboxAsset.filename); });

    // Drag & drop onto whiteboard -> inserts as reference/supporting image on CURRENT page (or creates P1 if empty!)
    const vp = $('boardViewport');
    let dc = 0;
    vp.addEventListener('dragenter', (e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); dc++; $('dragOverlay').classList.remove('hidden'); });
    vp.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    vp.addEventListener('dragleave', () => { dc = Math.max(0, dc - 1); if (!dc) $('dragOverlay').classList.add('hidden'); });
    vp.addEventListener('drop', async (e) => {
      e.preventDefault(); dc = 0; $('dragOverlay').classList.add('hidden');
      const files = Array.from(e.dataTransfer.files || []);
      if (!files.length) return;
      const htmlFile = files.find((f) => /\.html?$/i.test(f.name || ''));
      if (htmlFile && files.length === 1) {
        try {
          const doc = new DOMParser().parseFromString(await htmlFile.text(), 'text/html');
          const tag = doc.getElementById('__wb_project_data__');
          if (tag?.textContent) {
            hydrateProject(JSON.parse(tag.textContent));
            state.dirty = false;
            setSaveBadge('已导入 HTML，可继续编辑', true);
            toast(`已恢复可编辑白板：${htmlFile.name}`);
            return;
          }
        } catch {}
      }
      insertRefImagesToCurrentPage(files, screenToWorld(e.clientX, e.clientY), 'file');
    });

    // Track which zone the mouse/focus is in for smart Ctrl+V paste!
    const updateZone = (e) => {
      const t = e.target;
      if (t?.closest?.('.anno-card')) state.lastZone = 'card';
      else if (t?.closest?.('#pagesSidebar')) state.lastZone = 'pages';
      else if (t?.closest?.('#boardViewport')) state.lastZone = 'board';
    };
    window.addEventListener('pointerdown', updateZone, { capture: true });
    window.addEventListener('pointermove', (e) => {
      const t = e.target;
      if (t?.closest?.('#pagesSidebar')) state.lastZone = 'pages';
      else if (t?.closest?.('#boardViewport')) state.lastZone = 'board';
    });

    // Smart zone-based Ctrl+V paste:
    //  - Inside a card -> attach as card ref image
    //  - Over left pages sidebar (or when board has 0 pages) -> create NEW main page
    //  - Over center whiteboard -> insert as ref/supporting image on current page
    //  - Ctrl+Shift+V -> always insert as ref on current page
    let lastShiftForPaste = false;
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV') lastShiftForPaste = e.shiftKey;
    }, { capture: true });
    window.addEventListener('paste', (e) => {
      const items = Array.from(e.clipboardData?.items || []).filter((it) => it.type.startsWith('image/'));
      if (!items.length) return;
      const files = items.map((it) => it.getAsFile()).filter(Boolean);
      if (!files.length) return;
      e.preventDefault();
      const inCard = document.activeElement?.closest('.anno-card');
      const useRefOverride = lastShiftForPaste;
      lastShiftForPaste = false;
      if (inCard?.dataset.cardId) addRefsToCard(inCard.dataset.cardId, files, 'paste');
      else if (useRefOverride) insertRefImagesToCurrentPage(files, null, 'paste');
      else if (state.lastZone === 'pages' || state.pages.length === 0) addMainPages(files, 'paste');
      else insertRefImagesToCurrentPage(files, null, 'paste');
    });

    // Export single self-contained HTML (prefer direct save to configured folder!)
    $('btnExportPrimary').addEventListener('click', async () => {
      if (!state.pages.length) return toast('请先添加至少一张主图页面');
      const proj = serializeProject();
      const html = window.WhiteboardExporter.buildSingleHtml(proj, KIND_META);
      const fname = window.WhiteboardExporter.buildSmartFilename(proj, 'html');

      // 1) Local server direct save (local-config.json exportDir) — zero browser save dialog!
      if (!state.exportDir) await detectOcrBridge();
      if (state.exportDir) {
        try {
          const r = await fetch(`${OCR_BASE}/api/save-html?name=${encodeURIComponent(fname)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
            body: html,
          });
          const data = await r.json();
          if (r.ok && data && data.ok) {
            state.dirty = false;
            setSaveBadge('已直存到指定文件夹', true);
            toast(`已保存到：${data.savedPath || (state.exportDir + '\\' + fname)}`);
            return;
          }
          toast(`直存失败（${data?.error || r.status}），改为浏览器下载`);
        } catch (err) {
          toast(`未连上本地保存服务，改为浏览器下载`);
        }
      }

      // 2) Pure-browser File System Access API directory handle
      if (state.exportDirHandle) {
        try {
          const perm = await state.exportDirHandle.queryPermission({ mode: 'readwrite' });
          const granted = perm === 'granted' ? true : (await state.exportDirHandle.requestPermission({ mode: 'readwrite' })) === 'granted';
          if (granted) {
            const fh = await state.exportDirHandle.getFileHandle(fname, { create: true });
            const w = await fh.createWritable();
            await w.write(new Blob([html], { type: 'text/html;charset=utf-8' }));
            await w.close();
            state.dirty = false;
            setSaveBadge(`已存入 ${state.exportDirHandle.name}`, true);
            toast(`已保存到文件夹「${state.exportDirHandle.name}」：${fname}`);
            return;
          }
        } catch {}
      }

      // 3) Fallback: normal browser download
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = fname;
      document.body.appendChild(a); a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 600);
      state.dirty = false;
      setSaveBadge('已导出 HTML（下载目录）', true);
      toast(`已导出到默认下载目录：${fname}`);
    });

    $('btnOpenDirTop')?.addEventListener('click', openExportFolder);
    $('chkKeepOnReload')?.addEventListener('change', async (e) => {
      state.keepOnReload = Boolean(e.target.checked);
      await savePref('keepOnReload', state.keepOnReload);
      updateRestorePrefUI();
      toast(state.keepOnReload ? '已设为：刷新/重开保留上次页面' : '已设为：重开为空白（仍可在 ⋯ 恢复上次会话）');
    });
    $('btnSetExportDir')?.addEventListener('click', async () => {
      if (!window.showDirectoryPicker) {
        toast('当前浏览器不支持选目录直存，请使用 Edge/Chrome 或运行 启动白板_含图片选字.bat');
        return;
      }
      try {
        const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
        state.exportDirHandle = handle;
        await savePref('exportDirHandle', handle);
        updateExportDirHint();
        toast(`已设置默认导出文件夹：${handle.name}`);
      } catch {}
    });

    const expDrop = $('exportDropdown');
    $('btnExportMenu').addEventListener('click', (e) => { e.stopPropagation(); expDrop.classList.toggle('hidden'); });
    document.addEventListener('click', () => expDrop.classList.add('hidden'));
    $('btnRestoreLast').addEventListener('click', async () => {
      const saved = await loadFromDB();
      if (saved && Array.isArray(saved.pages) && saved.pages.length) {
        hydrateProject(saved);
        state.dirty = true;
        setSaveBadge('已恢复上次会话（未导出）', false);
        toast('已恢复上次会话');
      } else {
        toast('没有可恢复的会话');
      }
    });
    $('btnImportProject').addEventListener('click', () => { $('fileInputProject').value = ''; $('fileInputProject').click(); });
    $('fileInputProject').addEventListener('change', async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try {
        const text = await f.text();
        let data = null;
        if (/\.html?$/i.test(f.name) || text.trimStart().startsWith('<!DOCTYPE') || text.trimStart().startsWith('<html')) {
          const doc = new DOMParser().parseFromString(text, 'text/html');
          const tag = doc.getElementById('__wb_project_data__');
          if (!tag || !tag.textContent) throw new Error('此 HTML 中未包含可编辑的白板数据（请使用本工具导出的新版 HTML）');
          data = JSON.parse(tag.textContent);
        } else {
          data = JSON.parse(text);
        }
        hydrateProject(data);
        state.dirty = false;
        setSaveBadge('已导入，可继续编辑', true);
        toast(`已导入并还原完整白板：${f.name}`);
      } catch (err) {
        toast(`导入失败：${err.message}`);
      }
    });
    $('btnSaveJson').addEventListener('click', () => {
      const proj = serializeProject();
      const fname = window.WhiteboardExporter.buildSmartFilename(proj, 'json');
      const url = URL.createObjectURL(new Blob([JSON.stringify(proj, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = fname; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 500);
      state.dirty = false;
      setSaveBadge('已保存备份', true);
      toast(`已保存：${fname}`);
    });
    $('btnClearBoard').addEventListener('click', async () => {
      if (!confirm('确定清空全部页面、参考图和标注吗？')) return;
      state.pages = []; state.activePageId = null; state.selId = null; state.selType = null; state.undoStack = [];
      state.dirty = false;
      clearTimeout(saveTimer);
      await clearDB();
      $('btnRestoreLast').classList.add('hidden');
      renderAll(); setSaveBadge('已清空', true);
    });

    // Always flush latest edits into IndexedDB when leaving/refreshing so F5 / Ctrl+F5 keeps content
    window.addEventListener('pagehide', () => flushSave());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushSave();
    });

    // Warn before closing/refreshing if there are unexported changes
    window.addEventListener('beforeunload', (e) => {
      flushSave();
      if (!state.dirty || !state.pages.length) return;
      e.preventDefault();
      e.returnValue = '还有未导出的修改单，建议留在页面先点击「导出修改单 (HTML)」保存。';
      return e.returnValue;
    });

    // Capture-phase Ctrl+Z (works with IME & right after drawing)
    window.addEventListener('keydown', (e) => {
      const active = document.activeElement;
      const inText = active && ['INPUT', 'TEXTAREA'].includes(active.tagName);
      const isCtrlZ = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === 'KeyZ' || (e.key || '').toLowerCase() === 'z');
      if (isCtrlZ) {
        if (!inText || !active.value) { e.preventDefault(); e.stopPropagation(); undo(); }
        return;
      }
      if (inText || active?.tagName === 'SELECT') return;
      const k = (e.key || '').toLowerCase();
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        $('fileInputPages').value = '';
        $('fileInputPages').click();
        return;
      }
      if ((e.key === 'ArrowUp' || e.key === 'PageUp') && state.pages.length > 1) {
        e.preventDefault();
        const idx = state.pages.findIndex((p) => p.id === state.activePageId);
        if (idx > 0) {
          state.activePageId = state.pages[idx - 1].id;
          state.selType = null; state.selId = null;
          renderAll(); fitAll();
          document.querySelector(`[data-pg-id="${state.activePageId}"]`)?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'PageDown') && state.pages.length > 1) {
        e.preventDefault();
        const idx = state.pages.findIndex((p) => p.id === state.activePageId);
        if (idx >= 0 && idx < state.pages.length - 1) {
          state.activePageId = state.pages[idx + 1].id;
          state.selType = null; state.selId = null;
          renderAll(); fitAll();
          document.querySelector(`[data-pg-id="${state.activePageId}"]`)?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (k === 'v') setTool('select');
      else if (k === 's') setTool('textsel');
      else if (k === 'r') setTool('rect');
      else if (k === 'a') setTool('arrow');
      else if (k === 'p') setTool('pin');
      else if (k === 't') setTool('text');
      else if (k === 'i') setTool('eyedropper');
      else if (k === '0') fitAll();
      else if (k === '+' || k === '=') zoomAt(1.2);
      else if (k === '-') zoomAt(0.83);
      else if (k === 'delete' || k === 'backspace') deleteSelected();
      else if (k === 'escape') { $('lightbox').classList.add('hidden'); $('colorModal').classList.add('hidden'); }
    }, { capture: true });

    initPointer();
  }

  function deleteSelected() {
    const page = getActivePage();
    if (!page || !state.selId) return;
    pushUndo();
    if (state.selType === 'image') {
      if (page.images.length <= 1) { toast('每页至少保留 1 张主图；如需删除整页请点左侧 ×'); return; }
      page.images = page.images.filter((x) => x.id !== state.selId);
    } else if (state.selType === 'anno') {
      page.annotations = page.annotations.filter((x) => x.id !== state.selId);
    }
    state.selId = null; state.selType = null;
    renderAll(); scheduleSave();
  }

  async function boot() {
    initEvents();
    const savedHandle = await loadPref('exportDirHandle');
    if (savedHandle) {
      state.exportDirHandle = savedHandle;
    }
    const savedKeep = await loadPref('keepOnReload');
    state.keepOnReload = savedKeep === null ? false : Boolean(savedKeep);
    updateExportDirHint();
    updateRestorePrefUI();
    detectOcrBridge().then((ok) => {
      if (ok) toast(state.exportDir ? '已连接离线 OCR 与默认导出目录' : '已连接本机离线 OCR，图片和 PDF 都可直接「选字 (S)」');
    });
    const saved = await loadFromDB();
    const hasSaved = Boolean(saved && Array.isArray(saved.pages) && saved.pages.length);
    if (state.keepOnReload && hasSaved) {
      hydrateProject(saved);
      $('btnRestoreLast').classList.add('hidden');
      setSaveBadge('已保留当前内容', true);
    } else {
      renderAll();
      if (hasSaved) $('btnRestoreLast').classList.remove('hidden');
      setSaveBadge(state.keepOnReload ? '已就绪' : '空白启动 · 已就绪', true);
    }
  }

  boot();
})();
