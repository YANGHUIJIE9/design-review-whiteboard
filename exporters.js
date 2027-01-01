/* Single-file Lossless Multi-Page Interactive Whiteboard Exporter (V4) */
(function () {
  'use strict';

  function escHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function safeFilename(name) {
    return String(name || '设计修改单').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || '设计修改单';
  }

  function buildSingleHtml(project, kindMeta) {
    const projectJson = JSON.stringify(project).replace(/<\//g, '<\\/');
    const kindMetaJson = JSON.stringify(kindMeta).replace(/<\//g, '<\\/');
    const title = `${project.meta?.title || '设计修改单'} · ${project.meta?.date || ''}`;

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin:0; height:100vh; display:flex; flex-direction:column; overflow:hidden; font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif; background:#eef1f5; color:#0f172a; font-size:13px; }
  header { height:52px; background:#fff; border-bottom:1px solid #e2e8f0; padding:0 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-shrink:0; }
  header h1 { margin:0; font-size:14.5px; }
  .sub { font-size:11px; color:#64748b; }
  .pill-ok { background:#dcfce7; color:#15803d; padding:3px 8px; border-radius:999px; font-size:11px; font-weight:600; }
  .hbtn { border:1px solid #cbd5e1; background:#fff; color:#0f172a; border-radius:7px; padding:4px 9px; cursor:pointer; font:inherit; font-weight:600; font-size:12px; }
  .hbtn:hover { background:#f1f5f9; }
  .ws { flex:1; display:grid; grid-template-columns:192px 1fr 355px; min-height:0; overflow:hidden; transition:grid-template-columns .15s; }
  .ws.collapsed { grid-template-columns:0px 1fr 355px; }
  .ws.collapsed .left { visibility:hidden; overflow:hidden; border:none; }
  .left { background:#fff; border-right:1px solid #e2e8f0; overflow-y:auto; padding:8px; display:flex; flex-direction:column; gap:7px; }
  .pcard { border:1.5px solid #e2e8f0; border-radius:8px; padding:5px; cursor:pointer; }
  .pcard.active { border-color:#0f5ea8; background:#eaf3fc; }
  .pthumb { height:88px; border-radius:5px; overflow:hidden; background:#e9eef4; position:relative; margin-bottom:4px; }
  .pthumb img { width:100%; height:100%; object-fit:cover; object-position:top center; display:block; }
  .pnum { position:absolute; top:4px; left:4px; background:rgba(15,23,42,.82); color:#fff; font-size:10px; font-weight:700; padding:1px 5px; border-radius:4px; }
  .ptitle { font-size:11px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .psub { font-size:10px; color:#64748b; display:flex; justify-content:space-between; }
  .vp { position:relative; overflow:hidden; background-color:#f4f6f9; background-image:radial-gradient(#cbd5e1 1px, transparent 1px); background-size:24px 24px; cursor:grab; user-select:none; }
  .vp.pan { cursor:grabbing; }
  .canvas { position:absolute; top:0; left:0; transform-origin:0 0; }
  .wb-img { position:absolute; background:#fff; box-shadow:0 6px 22px rgba(15,23,42,.14); }
  .wb-img img { display:block; width:100%; height:100%; pointer-events:none; }
  .wb-img-bar { position:absolute; left:0; top:-25px; display:flex; align-items:center; gap:5px; background:rgba(15,23,42,.84); color:#fff; padding:2px 7px; border-radius:5px; font-size:10.5px; white-space:nowrap; }
  .wb-img-bar button { border:none; background:#0f5ea8; color:#fff; border-radius:4px; padding:1px 6px; font-size:10px; cursor:pointer; }
  .badge-ref { background:#0d9488; padding:0 4px; border-radius:3px; font-size:9.5px; }
  .badge-main { background:#0f5ea8; padding:0 4px; border-radius:3px; font-size:9.5px; }
  .pdf-tx { position:absolute; inset:0; overflow:hidden; line-height:1; user-select:text; pointer-events:auto; }
  .pdf-tx span { position:absolute; color:transparent; white-space:pre; cursor:text; }
  .pdf-tx ::selection { background:rgba(15,94,168,.32); color:transparent; }
  .wb-note { position:absolute; min-width:82px; max-width:210px; background:rgba(255,255,255,.96); border:1px solid #cbd5e1; border-left:2.5px solid #d97706; border-radius:5px; padding:4px 7px; box-shadow:0 2px 8px rgba(15,23,42,.09); z-index:20; cursor:pointer; }
  .wb-ov { position:absolute; top:0; left:0; width:1px; height:1px; overflow:visible; pointer-events:none; z-index:15; }
  .wb-ov g { pointer-events:all; cursor:pointer; }
  aside.right { background:#fff; border-left:1px solid #e2e8f0; overflow-y:auto; padding:10px; display:flex; flex-direction:column; gap:9px; }
  .card { border:1.5px solid #e2e8f0; border-radius:10px; padding:9px; display:flex; flex-direction:column; gap:6px; background:#fff; }
  .card.sel { border-color:#0f5ea8; box-shadow:0 0 0 2px rgba(15,94,168,.12); }
  .chead { display:flex; align-items:center; gap:5px; }
  .num { width:22px; height:22px; border-radius:50%; color:#fff; display:grid; place-items:center; font-weight:700; font-size:11.5px; cursor:pointer; flex-shrink:0; }
  .tag { font-size:10.5px; background:#f1f5f9; color:#334155; padding:1px 5px; border-radius:4px; }
  .tag-ref { font-size:10px; background:#ccfbf1; color:#0f766e; padding:1px 5px; border-radius:4px; }
  .done-lbl { margin-left:auto; font-size:11px; color:#64748b; display:inline-flex; align-items:center; gap:3px; cursor:pointer; }
  .flbl { display:flex; justify-content:space-between; align-items:center; font-size:11px; font-weight:600; color:#334155; }
  .box { background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:6px 8px; white-space:pre-wrap; user-select:text; line-height:1.45; }
  .orig-chip { font-size:11px; color:#475569; background:#f1f5f9; border-left:2.5px solid #94a3b8; border-radius:4px; padding:4px 7px; white-space:pre-wrap; user-select:text; line-height:1.4; margin-bottom:4px; }
  .sws { display:flex; flex-wrap:wrap; gap:4px; }
  .sw { display:inline-flex; align-items:center; gap:4px; border:1px solid #e2e8f0; border-radius:5px; padding:2px 5px 2px 3px; font-size:10.5px; cursor:pointer; background:#f8fafc; }
  .dot { width:12px; height:12px; border-radius:3px; border:1px solid rgba(0,0,0,.15); }
  .refs { display:grid; grid-template-columns:repeat(2,1fr); gap:5px; }
  .ref-c { border:1px solid #e2e8f0; border-radius:6px; overflow:hidden; background:#f8fafc; }
  .ref-c img { width:100%; height:68px; object-fit:cover; display:block; cursor:zoom-in; }
  .ref-f { padding:3px 5px; font-size:10px; display:flex; align-items:center; justify-content:space-between; gap:3px; }
  .ref-f span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .toast { position:fixed; left:50%; bottom:24px; transform:translateX(-50%); background:#0f172a; color:#fff; padding:7px 14px; border-radius:999px; font-size:12px; display:none; z-index:99; }
  .modal { position:fixed; inset:0; background:rgba(15,23,42,.6); display:none; place-items:center; padding:20px; z-index:90; }
  .modal img { max-width:92vw; max-height:82vh; background:#fff; border-radius:10px; }
</style>
</head>
<body>
<header>
  <div style="display:flex;align-items:center;gap:8px;">
    <button class="hbtn" id="btnToggle">☰ 页面</button>
    <div>
      <h1 id="hTitle"></h1>
      <div class="sub" id="hSub"></div>
    </div>
  </div>
  <div style="display:flex;align-items:center;gap:7px;">
    <span class="pill-ok">无损原图 · 可选文字 · 可复制</span>
    <button class="hbtn" id="btnFit">全览</button>
    <button class="hbtn" id="btnCopyAll">复制本页文案</button>
  </div>
</header>
<div class="ws" id="ws">
  <div class="left" id="pList"></div>
  <div class="vp" id="vp">
    <div class="canvas" id="canvas">
      <div id="imgLayer"></div>
      <svg class="wb-ov" id="ov" xmlns="http://www.w3.org/2000/svg"></svg>
      <div id="noteLayer"></div>
    </div>
  </div>
  <aside class="right" id="side"></aside>
</div>
<div class="modal" id="modal"><img id="mImg" /></div>
<div class="toast" id="toast"></div>
<script type="application/json" id="__wb_project_data__">${projectJson}</script>
<script>
const project = JSON.parse(document.getElementById('__wb_project_data__').textContent);
const kindMeta = ${kindMetaJson};
let activePageId = project.pages[0]?.id || null;
let selId = null;
const view = { x: 60, y: 50, z: 1 };
const key = 'wb4_done_' + (project.meta?.title || '') + '_' + (project.meta?.date || '');
let doneMap = {};
try { doneMap = JSON.parse(localStorage.getItem(key) || '{}'); } catch {}
const $ = id => document.getElementById(id);
const esc = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const fmt = b => b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':(b/1048576).toFixed(2)+' MB';
const toast = m => { const t=$('toast'); t.textContent=m; t.style.display='block'; clearTimeout(window._t); window._t=setTimeout(()=>t.style.display='none',2000); };
const copy = async (s,l='文本') => { try{ await navigator.clipboard.writeText(s); }catch{ const a=document.createElement('textarea'); a.value=s; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); } toast('已复制'+l); };
const dl = (src,name) => { const a=document.createElement('a'); a.href=src; a.download=name; document.body.appendChild(a); a.click(); a.remove(); };
const curPage = () => project.pages.find(p => p.id === activePageId) || project.pages[0];

$('hTitle').textContent = project.meta?.title || '设计修改单';
$('hSub').textContent = (project.meta?.date || '') + ' · ' + project.pages.length + ' 页主图';

function applyV(){
  view.z = Math.max(0.12, Math.min(4, view.z));
  $('canvas').style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.z + ')';
  drawOv();
}
function fitAll(){
  const p = curPage(); if(!p) return;
  let minX=Infinity, minY=Infinity, maxX=-Infinity, maxY=-Infinity;
  p.images.forEach(im => { minX=Math.min(minX,im.x); minY=Math.min(minY,im.y); maxX=Math.max(maxX,im.x+im.w); maxY=Math.max(maxY,im.y+im.h); });
  p.annotations.forEach(a => { minX=Math.min(minX,a.x,a.x2??a.x); minY=Math.min(minY,a.y,a.y2??a.y); maxX=Math.max(maxX,a.x+(a.w||30),a.x2??a.x); maxY=Math.max(maxY,a.y+(a.h||30),a.y2??a.y); });
  if(!isFinite(minX)) return;
  const vp=$('vp'), pad=56, bw=maxX-minX, bh=maxY-minY;
  const z=Math.max(0.15,Math.min(1.5,Math.min((vp.clientWidth-pad*2)/bw,(vp.clientHeight-pad*2)/bh)));
  view.z=z; view.x=Math.round((vp.clientWidth-bw*z)/2-minX*z); view.y=Math.round(Math.max(pad,(vp.clientHeight-bh*z)/2)-minY*z);
  applyV();
}
function renderPages(){
  $('pList').innerHTML = project.pages.map((p,i)=>{
    const main = p.images.find(im=>im.role==='main') || p.images[0];
    const refs = p.images.filter(im=>im.role==='ref').length;
    return '<div class="pcard '+(p.id===activePageId?'active':'')+'" data-pg="'+p.id+'">'+
      '<div class="pthumb"><img src="'+(main?main.dataUrl:'')+'"/><span class="pnum">P'+(i+1)+'</span></div>'+
      '<div class="ptitle">'+esc(p.filename)+'</div>'+
      '<div class="psub"><span>'+p.annotations.length+' 处修改</span><span>'+(refs?refs+' 张参考':'')+'</span></div></div>';
  }).join('');
  $('pList').querySelectorAll('[data-pg]').forEach(el=>el.onclick=()=>{ activePageId=el.dataset.pg; selId=null; renderAll(); fitAll(); });
}
function renderImages(){
  const p=curPage(); if(!p){ $('imgLayer').innerHTML=''; return; }
  $('imgLayer').innerHTML = p.images.map((im,i)=>{
    const isPdf = im.sourceKind==='pdf' && im.pdfId && project.pdfFiles?.[im.pdfId];
    const tx = (im.textItems && im.textItems.length)
      ? '<div class="pdf-tx">'+im.textItems.map(t=>'<span style="left:'+t.x+'%;top:'+t.y+'%;'+(t.w?'width:'+t.w+'%;':'')+'font-size:'+Math.max(6,(t.fs/100)*im.h).toFixed(1)+'px;">'+esc(t.s)+'</span>').join('')+'</div>'
      : '';
    return '<div class="wb-img" style="left:'+im.x+'px;top:'+im.y+'px;width:'+im.w+'px;height:'+im.h+'px;">'+
      '<div class="wb-img-bar"><span class="'+(im.role==='ref'?'badge-ref':'badge-main')+'">'+(im.role==='ref'?'参考图':'主图')+'</span>'+
      '<span>'+esc(im.filename)+' · '+fmt(im.size)+'</span>'+
      '<button data-dlimg="'+i+'">'+(isPdf?'下载原 PDF':'下载原图')+'</button></div>'+
      '<img src="'+im.dataUrl+'" />'+tx+'</div>';
  }).join('');
  $('imgLayer').querySelectorAll('[data-dlimg]').forEach(b=>b.onclick=(e)=>{ e.stopPropagation(); const im=p.images[Number(b.dataset.dlimg)]; if(im.pdfId && project.pdfFiles?.[im.pdfId]){ const pf=project.pdfFiles[im.pdfId]; dl(pf.dataUrl,pf.filename); } else dl(im.dataUrl,im.filename); });
}
function renderNotes(){
  const p=curPage(); if(!p){ $('noteLayer').innerHTML=''; return; }
  $('noteLayer').innerHTML = p.annotations.map((a,i)=>({a,n:i+1})).filter(x=>x.a.kind==='text').map(({a,n})=>
    '<div class="wb-note" data-f="'+a.id+'" style="left:'+a.x+'px;top:'+a.y+'px;'+(a.w?'width:'+a.w+'px;':'max-width:210px;')+'opacity:'+(doneMap[a.id]?0.5:1)+'">'+
    '<div style="display:flex;align-items:center;gap:4px;margin-bottom:1px;"><span class="num" style="width:15px;height:15px;font-size:9px;background:'+(a.color||'#d97706')+'">'+n+'</span><b style="font-size:9.5px;color:#b45309;">提示</b></div>'+
    '<div style="font-size:10.5px;white-space:pre-wrap;line-height:1.35;">'+esc(a.note||a.copyText||'')+'</div></div>'
  ).join('');
  $('noteLayer').querySelectorAll('[data-f]').forEach(el=>el.onclick=()=>focusAnno(el.dataset.f));
}
function drawOv(){
  const p=curPage(); if(!p){ $('ov').innerHTML=''; return; }
  const sw=Math.max(1.0,1.35/Math.max(0.3,view.z)), r=Math.max(7,8.8/Math.max(0.4,view.z)), fs=Math.round(r*1.1);
  let out='<defs>'+['#dc2626','#2563eb','#7c3aed','#d97706','#0d9488'].map(c=>'<marker id="ah_'+c.slice(1)+'" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto-start-reverse"><path d="M0 1.2L9 5L0 8.8z" fill="'+c+'"/></marker>').join('')+'</defs>';
  p.annotations.forEach((a,i)=>{
    if(a.kind==='text') return;
    const n=i+1, c=a.color||(kindMeta[a.kind]||{}).color||'#dc2626', sel=selId===a.id, op=doneMap[a.id]?'0.45':'1';
    if(a.kind==='rect'){
      const bx=a.x-r*0.55, by=a.y-r*0.55;
      out+='<g data-a="'+a.id+'" opacity="'+op+'"><rect x="'+a.x+'" y="'+a.y+'" width="'+a.w+'" height="'+a.h+'" fill="'+c+'" fill-opacity="'+(sel?'.07':'.02')+'" stroke="'+c+'" stroke-width="'+(sel?sw*1.45:sw)+'" rx="2"/><circle cx="'+bx+'" cy="'+by+'" r="'+r+'" fill="'+c+'" stroke="#fff" stroke-width="'+sw*0.7+'"/><text x="'+bx+'" y="'+(by+fs*0.35)+'" text-anchor="middle" fill="#fff" font-size="'+fs+'" font-weight="700">'+n+'</text></g>';
    } else if(a.kind==='arrow'){
      out+='<g data-a="'+a.id+'" opacity="'+op+'"><line x1="'+a.x+'" y1="'+a.y+'" x2="'+a.x2+'" y2="'+a.y2+'" stroke="#fff" stroke-width="'+sw*2.0+'" stroke-linecap="round"/><line x1="'+a.x+'" y1="'+a.y+'" x2="'+a.x2+'" y2="'+a.y2+'" stroke="'+c+'" stroke-width="'+sw*1.15+'" stroke-linecap="round" marker-end="url(#ah_'+c.slice(1).toLowerCase()+')"/><circle cx="'+a.x+'" cy="'+a.y+'" r="'+r+'" fill="'+c+'" stroke="#fff" stroke-width="'+sw*0.7+'"/><text x="'+a.x+'" y="'+(a.y+fs*0.35)+'" text-anchor="middle" fill="#fff" font-size="'+fs+'" font-weight="700">'+n+'</text></g>';
    } else if(a.kind==='pin'){
      out+='<g data-a="'+a.id+'" opacity="'+op+'"><circle cx="'+a.x+'" cy="'+a.y+'" r="'+r+'" fill="'+c+'" stroke="#fff" stroke-width="'+sw*0.7+'"/><text x="'+a.x+'" y="'+(a.y+fs*0.35)+'" text-anchor="middle" fill="#fff" font-size="'+fs+'" font-weight="700">'+n+'</text></g>';
    }
  });
  $('ov').innerHTML=out;
  $('ov').querySelectorAll('[data-a]').forEach(g=>g.onclick=(e)=>{ e.stopPropagation(); focusAnno(g.dataset.a); });
}
function renderSide(){
  const p=curPage(); if(!p){ $('side').innerHTML=''; return; }
  let html='<div style="font-weight:700;font-size:12.5px;display:flex;justify-content:space-between;"><span>本页修改 ('+p.annotations.length+')</span><span style="font-size:10px;color:#64748b;font-weight:400;">1.文案 → 2.说明 → 3.参考图</span></div>';
  p.annotations.forEach((a,i)=>{
    const n=i+1, m=kindMeta[a.kind]||{label:'标记',color:'#dc2626'}, done=!!doneMap[a.id];
    const ti = a.targetImageId ? p.images.find(im=>im.id===a.targetImageId) : null;
    const isTip = a.kind === 'text';
    const bodyHtml = isTip
      ? ((a.note||a.copyText)?'<div><div class="flbl"><span>提示说明</span><button class="hbtn" style="padding:1px 6px;font-size:10.5px;" data-cp="'+a.id+'">复制</button></div><div class="box" style="margin-top:2px;background:#fff;">'+esc(a.note||a.copyText)+'</div></div>':'')
      : (a.originalText||a.copyText?'<div><div class="flbl"><span>1. 文案</span>'+(a.copyText?'<button class="hbtn" style="padding:1px 6px;font-size:10.5px;" data-cp="'+a.id+'">复制</button>':'')+'</div>'+(a.originalText?'<div class="orig-chip"><b>原文：</b>'+esc(a.originalText)+'</div>':'')+(a.copyText?'<div class="box" style="margin-top:2px;">'+esc(a.copyText)+'</div>':'')+'</div>':'')+
        (a.note?'<div><div class="flbl"><span>2. 修改说明</span></div><div class="box" style="margin-top:2px;background:#fff;">'+esc(a.note)+'</div></div>':'');
    html+='<div class="card '+(selId===a.id?'sel':'')+'" id="c_'+a.id+'" style="opacity:'+(done?0.6:1)+'">'+
      '<div class="chead"><span class="num" style="background:'+(a.color||m.color)+'" data-f="'+a.id+'">'+n+'</span>'+
      '<span class="tag">'+m.label+'</span>'+(ti?.role==='ref'?'<span class="tag-ref">标在参考图</span>':'')+
      '<label class="done-lbl"><input type="checkbox" data-d="'+a.id+'" '+(done?'checked':'')+'/> 已改</label></div>'+
      bodyHtml+
      ((a.colors||[]).length?'<div class="sws">'+a.colors.map(c=>'<span class="sw" data-hx="'+c.hex+'"><span class="dot" style="background:'+c.hex+'"></span><code>'+c.hex+'</code></span>').join('')+'</div>':'')+
      ((a.refs||[]).length?'<div><div class="flbl"><span>'+(isTip?'参考图':'3. 参考图')+'</span></div><div class="refs" style="margin-top:4px;">'+a.refs.map((r,ri)=>'<div class="ref-c"><img src="'+r.dataUrl+'" data-zr="'+a.id+':'+ri+'"/><div class="ref-f"><span>'+esc(r.filename)+'</span><button class="hbtn" style="padding:1px 5px;font-size:10px;" data-dlr="'+a.id+':'+ri+'">下载</button></div></div>').join('')+'</div></div>':'')+
      '</div>';
  });
  $('side').innerHTML=html;
  $('side').querySelectorAll('[data-f]').forEach(el=>el.onclick=()=>focusAnno(el.dataset.f));
  $('side').querySelectorAll('[data-cp]').forEach(el=>el.onclick=()=>{ const a=p.annotations.find(x=>x.id===el.dataset.cp); const t=a?(a.kind==='text'?(a.note||a.copyText):a.copyText):''; if(t) copy(t,a.kind==='text'?'提示说明':'文案'); });
  $('side').querySelectorAll('[data-hx]').forEach(el=>el.onclick=()=>copy(el.dataset.hx,el.dataset.hx));
  $('side').querySelectorAll('[data-d]').forEach(el=>el.onchange=()=>{ doneMap[el.dataset.d]=el.checked; try{localStorage.setItem(key,JSON.stringify(doneMap));}catch{} drawOv(); renderNotes(); renderSide(); });
  $('side').querySelectorAll('[data-dlr]').forEach(el=>el.onclick=()=>{ const [aid,ri]=el.dataset.dlr.split(':'); const r=p.annotations.find(x=>x.id===aid)?.refs?.[Number(ri)]; if(r) dl(r.dataUrl,r.filename); });
  $('side').querySelectorAll('[data-zr]').forEach(el=>el.onclick=()=>{ const [aid,ri]=el.dataset.zr.split(':'); const r=p.annotations.find(x=>x.id===aid)?.refs?.[Number(ri)]; if(r){ $('mImg').src=r.dataUrl; $('modal').style.display='grid'; } });
}
function focusAnno(id){
  const p=curPage(); const a=p?.annotations.find(x=>x.id===id); if(!a) return;
  selId=id;
  const vp=$('vp'), tx=a.kind==='rect'?a.x+a.w/2:a.kind==='arrow'?(a.x+a.x2)/2:a.x, ty=a.kind==='rect'?a.y+a.h/2:a.kind==='arrow'?(a.y+a.y2)/2:a.y;
  view.x=Math.round(vp.clientWidth/2-tx*view.z); view.y=Math.round(vp.clientHeight/2-ty*view.z);
  applyV(); renderNotes(); renderSide();
  $('c_'+id)?.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function renderAll(){ renderPages(); renderImages(); renderNotes(); drawOv(); renderSide(); }

const vp=$('vp'); let pan=null;
vp.addEventListener('pointerdown', e => {
  if(e.target.closest('button')||e.target.closest('.wb-note')||e.target.closest('#ov g')||e.target.closest('.pdf-tx span')) return;
  pan={ sx:e.clientX, sy:e.clientY, vx:view.x, vy:view.y }; vp.classList.add('pan'); vp.setPointerCapture(e.pointerId);
});
vp.addEventListener('pointermove', e => { if(!pan) return; view.x=pan.vx+(e.clientX-pan.sx); view.y=pan.vy+(e.clientY-pan.sy); applyV(); });
vp.addEventListener('pointerup', () => { pan=null; vp.classList.remove('pan'); });
vp.addEventListener('wheel', e => {
  e.preventDefault();
  if(e.ctrlKey||e.metaKey){
    const r=vp.getBoundingClientRect(), cx=e.clientX-r.left, cy=e.clientY-r.top, oz=view.z, nz=Math.max(0.12,Math.min(4,oz*(e.deltaY<0?1.12:0.89)));
    view.x=cx-((cx-view.x)/oz)*nz; view.y=cy-((cy-view.y)/oz)*nz; view.z=nz;
  } else { view.x-=e.deltaX; view.y-=e.deltaY; }
  applyV();
}, { passive:false });

$('btnToggle').onclick = () => { $('ws').classList.toggle('collapsed'); setTimeout(fitAll, 170); };
$('btnFit').onclick = fitAll;
$('modal').onclick = () => $('modal').style.display='none';
$('btnCopyAll').onclick = () => { const p=curPage(); if(p) copy(p.annotations.map((a,i)=>(i+1)+'. '+[a.copyText,a.note].filter(Boolean).join(' — ')).join('\\n\\n'),'本页文案'); };

window.addEventListener('keydown', e => {
  if(['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)) return;
  if(project.pages.length < 2) return;
  const idx = project.pages.findIndex(p => p.id === activePageId);
  if((e.key==='ArrowUp'||e.key==='PageUp') && idx > 0){
    e.preventDefault(); activePageId = project.pages[idx-1].id; selId = null; renderAll(); fitAll();
    document.querySelector('[data-pg="'+activePageId+'"]')?.scrollIntoView({block:'nearest'});
  } else if((e.key==='ArrowDown'||e.key==='PageDown') && idx >= 0 && idx < project.pages.length - 1){
    e.preventDefault(); activePageId = project.pages[idx+1].id; selId = null; renderAll(); fitAll();
    document.querySelector('[data-pg="'+activePageId+'"]')?.scrollIntoView({block:'nearest'});
  }
});

renderAll(); fitAll();
</script>
</body>
</html>`;
  }

  function buildSmartFilename(project, ext) {
    const rawTitle = (project.meta?.title || '').trim();
    const firstMain = project.pages?.[0]?.filename || '';
    const baseFromImg = firstMain.replace(/\s*\(P\d+\/\d+\)\s*$/, '').replace(/\.[^.]+$/, '');
    const name = (!rawTitle || rawTitle === '未命名设计修改单') ? (baseFromImg || '设计稿') : rawTitle;

    // Auto-detect tag from actual board contents if not already in title
    let tag = '';
    if (!/(修改|调整|批注|反馈|定稿|审核|评审)/.test(name)) {
      const annos = (project.pages || []).flatMap((p) => p.annotations || []);
      const hasRefs = (project.pages || []).some((p) => (p.images || []).some((i) => i.role === 'ref'));
      const hasOrig = annos.some((a) => a.originalText || a.copyText);
      const hasRectOrArrow = annos.some((a) => a.kind === 'rect' || a.kind === 'arrow');
      if (hasRefs && hasRectOrArrow) tag = '修改意见';
      else if (hasOrig && !hasRefs) tag = '文案修改';
      else if (annos.length > 0) tag = '修改反馈';
      else tag = '审稿底稿';
    }

    const date = project.meta?.date || new Date().toISOString().slice(0, 10);
    return `${safeFilename([name, tag, date].filter(Boolean).join('_'))}.${ext}`;
  }

  function exportSingleHtml(project, kindMeta) {
    const html = buildSingleHtml(project, kindMeta);
    const filename = buildSmartFilename(project, 'html');
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 600);
    return filename;
  }

  window.WhiteboardExporter = { exportSingleHtml, buildSingleHtml, buildSmartFilename };
})();
