import {
  saveWorkspaceDocument, listWorkspaceDocuments, getWorkspaceDocument,
  deleteWorkspaceDocument, renameWorkspaceDocument
} from './workspace-storage.js';

const escapeHtml = value => String(value??'').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const formatSize = bytes => bytes >= 1048576 ? (bytes/1048576).toFixed(1)+' MB' : (bytes/1024).toFixed(1)+' KB';
const stamp = date => new Date(date).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'});
const actions = [
  ['edit','file-pen-line','Edit & Fill'],['watermark','shield-check','Watermark'],
  ['merge','files','Merge'],['split','scissors','Split'],
  ['compress','minimize-2','Compress'],['organize','layout-grid','Organize']
];

// The picker is shared by editing, merging, splitting, organizing and watermarking.
export async function pickWorkspaceDocuments({multiple=false,title='Choose from Workspace'}={}) {
  const items=await listWorkspaceDocuments();
  const dialog=document.createElement('dialog');
  dialog.className='workspace-dialog';
  dialog.setAttribute('aria-label',title);
  const selection=new Set();
  dialog.innerHTML=`
    <div class="ws-dialog-title"><strong>${escapeHtml(title)}</strong><button type="button" data-close aria-label="Close">×</button></div>
    <p class="ws-modal-hint">Your PDFs remain in this browser. Choose ${multiple?'one or more documents':'a document'} to continue.</p>
    <div class="ws-picker-list">${items.length ? items.map(item=>`
      <label class="ws-picker-item"><input type="${multiple?'checkbox':'radio'}" name="ws-selection" value="${escapeHtml(item.id)}" />
      <span class="ws-mini-file">PDF</span><span class="ws-picker-label"><strong>${escapeHtml(item.name)}</strong>
      <small>${formatSize(item.size)} · ${stamp(item.updatedAt)}</small></span></label>`).join('') : '<div class="ws-empty-state">No PDFs saved yet. Import a PDF from your computer in Workspace, or save the result of any PDF tool.</div>'}</div>
    <div class="ws-dialog-actions"><button type="button" class="btn" data-close>Cancel</button>
      <button type="button" class="btn primary" data-confirm disabled>Use selected PDF${multiple?'s':''}</button></div>`;
  document.body.append(dialog);
  dialog.showModal();
  const selected=dialog.querySelector('[data-confirm]');
  const onChange=()=>{
    selection.clear();
    dialog.querySelectorAll('input:checked').forEach(x=>selection.add(x.value));
    selected.disabled=!selection.size;
    selected.textContent=multiple?`Use ${selection.size} selected PDF${selection.size===1?'':'s'}`:'Use selected PDF';
  };
  dialog.addEventListener('change',onChange);
  return new Promise(resolve=>{
    let settled=false;
    const finish=async ids=>{
      if(settled)return;settled=true;
      dialog.close();dialog.remove();
      if(!ids.length){resolve([]);return;}
      try {resolve(await Promise.all(ids.map(getWorkspaceDocument)));}
      catch(err){resolve([]);window.alert(err.message);}
    };
    dialog.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>finish([])));
    dialog.addEventListener('cancel',event=>{event.preventDefault();void finish([]);});
    dialog.addEventListener('click',event=>{if(event.target===dialog)void finish([]);});
    selected.addEventListener('click',()=>void finish([...selection]));
  });
}

/** A document library with first-page thumbnails, page-by-page preview, and reuse. */
export async function showWorkspaceView({main,icon,drawIcons,ensureRenderer,getPdfjs,download,toast,reportError,onOpen,active}) {
  main.innerHTML=`<section class="workspace-view">
    <header class="ws-header">
      <div><span class="eyebrow">${icon('folder-open')} LOCAL PDF WORKSPACE</span>
        <h1>Your PDF Workspace</h1>
        <p>Every edit, merge, split or watermark can become the next input. Your files never leave this browser.</p></div>
      <div class="ws-header-actions"><button class="btn primary" id="ws-import">${icon('plus')} Add PDFs</button></div>
    </header>
    <div class="ws-overview"><span id="ws-count">Loading…</span><span id="ws-total"></span>
      <small>Saved in this browser's IndexedDB — not synced across devices or domains.</small></div>
    <div class="ws-layout"><div class="ws-library">
      <div class="ws-list-title"><h2>Documents</h2><input id="ws-filter" type="search" placeholder="Search PDFs..." aria-label="Search workspace PDFs" /></div>
      <div class="ws-cards" id="ws-cards"></div>
    </div><aside class="ws-detail" id="ws-detail"><div class="ws-empty-detail">Select a PDF to preview pages and use it in another tool.</div></aside></div>
    <input id="ws-import-file" type="file" accept=".pdf,application/pdf" multiple hidden />
  </section>`;
  drawIcons();
  const $=id=>main.querySelector('#'+id);
  let items=[], selectedId=null, displayPdf=null, displayBytes=null, currentPage=1, renderSerial=0;
  let destroyed=false;
  async function closePdf() {if(displayPdf){try{await displayPdf.destroy?.();}catch{}displayPdf=null;}}
  function isValid(){return !destroyed && active();}
  async function loadItems() {
    items=await listWorkspaceDocuments();
    if(!isValid())return;
    $('ws-count').textContent=items.length+' PDF'+(items.length===1?'':'s');
    $('ws-total').textContent=formatSize(items.reduce((total,item)=>total+item.size,0))+' stored locally';
    renderCards();
    if(!selectedId && items.length)void selectItem(items[0].id);
    if(!items.length)$('ws-detail').innerHTML='<div class="ws-empty-detail">Add a PDF to get started. Each save creates a new version.</div>';
  }
  function renderCards(){
    const filter=$('ws-filter').value.toLowerCase().trim();
    const shown=items.filter(item=>item.name.toLowerCase().includes(filter));
    $('ws-cards').innerHTML=shown.length?shown.map(item=>`
      <button type="button" data-doc-id="${escapeHtml(item.id)}" class="ws-doc-card ${item.id===selectedId?'is-selected':''}">
        <span class="ws-doc-thumb" data-thumb-id="${escapeHtml(item.id)}"><span>PDF</span></span>
        <span class="ws-doc-copy"><strong title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</strong>
        <small>${formatSize(item.size)} · ${escapeHtml(item.operation)}</small>
        <small>${stamp(item.updatedAt)}</small></span>
      </button>`).join(''):'<p class="ws-no-match">'+(items.length?'No matching documents.':'No PDFs yet. Use Add PDFs to start your workspace.')+'</p>';
    drawIcons();
    // Thumbnails are generated only for visible cards, with at most two renderers.
    void drawThumbnails(shown.slice(0,24));
  }
  async function drawThumbnails(shown) {
    await ensureRenderer();
    for(const item of shown) {
      if(!isValid())return;
      const holder=$('ws-cards')?.querySelector('[data-thumb-id="'+item.id+'"]');
      if(!holder || holder.querySelector('canvas'))continue;
      let doc;
      try{
        const data=await getWorkspaceDocument(item.id);
        doc=await getPdfjs().getDocument({data:data.bytes.slice()}).promise;
        const page=await doc.getPage(1),base=page.getViewport({scale:1}),view=page.getViewport({scale:Math.min(.25,100/base.width)});
        const canvas=document.createElement('canvas');
        canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
        await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;
        if(holder.isConnected && isValid())holder.replaceChildren(canvas);
        page.cleanup();
      }catch(err){console.warn('Thumbnail skipped',item.name,err);}
      finally{try{await doc?.destroy?.();}catch{}}
    }
  }
  async function selectItem(id){
    const item=items.find(x=>x.id===id);if(!item)return;
    selectedId=id;currentPage=1;renderSerial++;
    renderCards();
    const target=$('ws-detail');target.innerHTML='<div class="ws-empty-detail">Opening PDF…</div>';
    try {
      await closePdf();
      const data=await getWorkspaceDocument(id);
      if(!isValid()||selectedId!==id)return;
      displayBytes=data.bytes;
      await ensureRenderer();
      displayPdf=await getPdfjs().getDocument({data:data.bytes.slice()}).promise;
      if(!isValid()||selectedId!==id)return;
      target.innerHTML=`
        <div class="ws-detail-top"><div><small>DOCUMENT PREVIEW</small><h2 title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</h2></div></div>
        <div class="ws-document-stage" id="ws-document-stage"><canvas id="ws-document-canvas"></canvas></div>
        <div class="ws-preview-nav"><button class="btn small" id="ws-prev">← Prev</button>
          <span id="ws-page-label">Page 1 of ${displayPdf.numPages}</span>
          <button class="btn small" id="ws-next">Next →</button></div>
        <div class="ws-meta"><span>${formatSize(item.size)}</span><span>${displayPdf.numPages} pages</span>
          <span>${stamp(item.updatedAt)}</span></div>
        <div class="ws-actions"><h3>Continue with this PDF</h3>
          ${actions.map(([mode,ico,label])=>`<button type="button" class="btn" data-reuse="${mode}">${icon(ico)} ${label}</button>`).join('')}</div>
        <div class="ws-file-actions"><button class="btn small" id="ws-rename">Rename</button>
          <button class="btn small" id="ws-download">${icon('download')} Download</button>
          <button class="btn small danger" id="ws-delete">Delete</button></div>
        <p class="ws-lineage">${item.sourceIds?.length?'Derived from '+item.sourceIds.length+' workspace document(s)':'Imported document'} · Original versions are never overwritten.</p>`;
      drawIcons();
      const selectedTarget=id;
      target.querySelector('#ws-prev').addEventListener('click',()=>{currentPage=Math.max(1,currentPage-1);void paintPage();});
      target.querySelector('#ws-next').addEventListener('click',()=>{currentPage=Math.min(displayPdf.numPages,currentPage+1);void paintPage();});
      target.querySelectorAll('[data-reuse]').forEach(button=>button.addEventListener('click',()=>{
        if(!isValid()||selectedId!==selectedTarget)return;
        void onOpen({...item,bytes:displayBytes.slice()},button.dataset.reuse);
      }));
      target.querySelector('#ws-download').addEventListener('click',()=>download(displayBytes,item.name));
      target.querySelector('#ws-rename').addEventListener('click',async()=>{
        const name=window.prompt('Rename PDF',item.name);if(name===null)return;
        try{await renameWorkspaceDocument(item.id,name);await loadItems();void selectItem(item.id);}catch(err){reportError(err);}
      });
      target.querySelector('#ws-delete').addEventListener('click',async()=>{
        if(!window.confirm('Delete "'+item.name+'" from this browser? This cannot be undone.'))return;
        try{
          await deleteWorkspaceDocument(item.id);selectedId=null;displayBytes=null;
          await closePdf();await loadItems();toast('PDF removed from workspace');
        }catch(err){reportError(err);}
      });
      await paintPage();
    }catch(err){if(isValid()){target.textContent='Could not open this document: '+err.message;reportError(err);}}
  }
  async function paintPage(){
    if(!displayPdf || !isValid())return;
    const token=++renderSerial,doc=displayPdf,n=currentPage;
    try{
      const page=await doc.getPage(n),base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(1,Math.max(.3,550/base.width))});
      const previous=$('ws-document-canvas');if(!previous||!isValid())return;
      // Never render two pages into the same canvas when users navigate rapidly.
      const canvas=document.createElement('canvas');canvas.id='ws-document-canvas';previous.replaceWith(canvas);
      const dpr=Math.min(window.devicePixelRatio||1,2);
      canvas.width=Math.ceil(viewport.width*dpr);canvas.height=Math.ceil(viewport.height*dpr);
      canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
      await page.render({canvasContext:canvas.getContext('2d'),viewport,transform:[dpr,0,0,dpr,0,0]}).promise;
      if(token===renderSerial) {
        $('ws-page-label').textContent='Page '+n+' of '+doc.numPages;
        $('ws-prev').disabled=n===1;$('ws-next').disabled=n===doc.numPages;
      }
      page.cleanup();
    }catch(err){if(isValid())console.warn('Preview page failed',err);}
  }
  $('ws-cards').addEventListener('click',e=>{
    const button=e.target.closest('[data-doc-id]');if(button)void selectItem(button.dataset.docId);
  });
  $('ws-filter').addEventListener('input',renderCards);
  $('ws-import').addEventListener('click',()=>{$('ws-import-file').value='';$('ws-import-file').click();});
  $('ws-import-file').addEventListener('change',async e=>{
    const files=[...e.target.files];
    if(!files.length)return;
    try{
      for(const file of files){
        const bytes=new Uint8Array(await file.arrayBuffer());
        const item=await saveWorkspaceDocument(file.name,bytes,{operation:'import'});
        selectedId=item.id;
      }
      selectedId=null;await loadItems();
      toast(files.length+' PDF'+(files.length===1?'':'s')+' saved locally');
    }catch(err){reportError(err);}
  });
  await loadItems();
  return ()=>{destroyed=true;void closePdf();};
}
