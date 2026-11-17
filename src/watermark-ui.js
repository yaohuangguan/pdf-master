import {DEFAULT_WATERMARK, watermarkPdf} from './pdf-export.js';

// Each PDF and image remains in memory inside the browser.
export function openWatermarkWorkspace({main, state, icon, icons, ensureRenderer, getPdfjs, download, toast, reportError, stem, size}) {
  if(!state.watermark)state.watermark={...DEFAULT_WATERMARK};
  const w=state.watermark;
  main.innerHTML=`
    <section class="utility-page watermark-workspace">
      <span class="eyebrow">${icon('shield-check')} PRIVATE PDF WATERMARKS</span>
      <div class="utility-heading"><span class="icon">${icon('type')}</span><h1>Watermark PDF</h1></div>
      <p class="subtitle">Add purpose-specific text or a logo to selected pages. Nothing leaves your browser.</p>
      <div class="watermark-layout">
        <div class="utility-card watermark-settings">
          <div class="watermark-file-row">
            <div><strong id="wm-filename">${state.watermarkSource?.name || 'No PDF selected'}</strong><small id="wm-filesize">${state.watermarkSource ? size(state.watermarkSource.bytes.length) : 'Choose a PDF to start'}</small></div>
            <button type="button" class="btn small" id="wm-choose">${icon('folder-open')} ${state.watermarkSource?'Change PDF':'Choose PDF'}</button>
          </div>
          <div class="watermark-presets">
            <label for="wm-preset">Quick preset</label>
            <select id="wm-preset">
              <option value="custom">Custom watermark</option>
              <option value="For Quashed Employment Verification Only">Employment verification</option>
              <option value="CONFIDENTIAL">Confidential</option>
              <option value="DRAFT">Draft</option>
              <option value="COPY">Copy</option>
            </select>
          </div>
          <div class="wm-grid">
            <label class="wm-span">Watermark type
              <select id="wm-kind"><option value="text">Text</option><option value="image">PNG / JPEG logo</option></select>
            </label>
            <label class="wm-span" id="wm-text-area">Text to stamp
              <textarea id="wm-text" rows="2" spellcheck="false"></textarea>
            </label>
            <label class="wm-span" id="wm-image-area" hidden>Image watermark
              <input type="file" id="wm-image" accept=".png,.jpg,.jpeg,image/png,image/jpeg" />
              <small>Transparent PNG recommended. Files are processed locally.</small>
            </label>
            <label>Pattern
              <select id="wm-repeat"><option value="single">Single</option><option value="tile">Repeat across page</option></select>
            </label>
            <label>Placement
              <select id="wm-placement">
                <option value="center">Center</option><option value="header">Top center</option><option value="footer">Bottom center</option>
                <option value="top-left">Top left</option><option value="top-right">Top right</option>
                <option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option>
              </select>
            </label>
            <label>Size <output id="wm-size-label"></output>
              <input type="range" id="wm-size" min="12" max="120" step="2" />
            </label>
            <label>Opacity <output id="wm-opacity-label"></output>
              <input type="range" id="wm-opacity" min="5" max="90" step="1" />
            </label>
            <label>Rotation <output id="wm-rotation-label"></output>
              <input type="range" id="wm-rotation" min="-75" max="75" step="5" />
            </label>
            <label id="wm-color-area">Text color
              <input type="color" id="wm-color" />
            </label>
            <label>Pages
              <select id="wm-pages"><option value="all">All pages</option><option value="first">First page</option><option value="last">Last page</option><option value="custom">Custom ranges</option></select>
            </label>
            <label id="wm-range-area" hidden>Page ranges
              <input id="wm-range" type="text" placeholder="e.g. 1-3, 5" />
            </label>
          </div>
          <button type="button" class="btn primary wm-export" id="wm-run">${icon('download')} Export watermarked PDF</button>
          <p id="wm-status" class="hint" role="status">The exported copy contains the watermark permanently. Your source PDF is unchanged.</p>
        </div>
        <div class="watermark-preview-card">
          <div class="watermark-preview-head"><strong>Live preview</strong><small id="wm-preview-page">Page 1</small></div>
          <div class="watermark-preview-stage" id="wm-preview">
            <div class="watermark-empty">Choose a PDF to preview the watermark.</div>
          </div>
          <p class="watermark-preview-note">Preview approximates placement. The exported PDF uses crisp vector text or embedded images.</p>
        </div>
      </div>
      <input type="file" id="wm-pdf-file" accept=".pdf,application/pdf" hidden />
    </section>`;
  icons();
  const $ = (id) => document.getElementById('wm-'+id);
  const map={kind:'kind',repeat:'repeat',placement:'placement',pages:'pages',range:'range',text:'text',color:'color',size:'size',rotation:'rotation',opacity:'opacity'};
  function syncControls() {
    for(const [id,key] of Object.entries(map)) {
      if($(id)) $(id).value=id==='opacity'?String(Math.round(w.opacity*100)):String(w[key]??'');
    }
    $('kind').value=w.kind;
    $('text-area').hidden=w.kind==='image';$('image-area').hidden=w.kind!=='image';
    $('color-area').hidden=w.kind==='image';$('range-area').hidden=w.pages!=='custom';
    $('placement').disabled=w.repeat==='tile';
    $('size-label').textContent=w.size+(w.kind==='image'?' pt wide':' pt');
    $('opacity-label').textContent=Math.round(w.opacity*100)+'%';
    $('rotation-label').textContent=w.rotation+'°';
  }
  function refreshOverlay() {
    const layer=$('preview-layer');if(!layer)return;
    layer.replaceChildren();
    if(w.kind==='image' && !state.watermarkImageUrl)return;
    if(w.kind==='text'&&!w.text?.trim())return;
    if(w.pages==='custom' && w.range?.trim() && !w.range.split(/[^0-9]+/).includes('1')) {
      layer.innerHTML='<span class="wm-outside-page">Page 1 may not be selected</span>';return;
    }
    if(w.pages==='last' && (state.watermarkPageCount||1)>1) {
      layer.innerHTML='<span class="wm-outside-page">The last page will be watermarked</span>';return;
    }
    const ratio=($('preview-canvas')?.clientWidth||420)/(state.watermarkPageWidth||612);
    const width=layer.clientWidth||420, height=layer.clientHeight||560;
    let positions;
    if(w.repeat==='tile') {
      const stepX=Math.max(115,w.size*ratio*3.5),stepY=Math.max(95,w.size*ratio*2.8);
      positions=[];
      for(let y=stepY*.45;y<height;y+=stepY)for(let x=stepX*.45;x<width;x+=stepX)positions.push([x,y]);
    }else {
      const m=40;
      const loc={
        center:[width/2,height/2],header:[width/2,m],footer:[width/2,height-m],
        'top-left':[width*.25,m+14],'top-right':[width*.75,m+14],
        'bottom-left':[width*.25,height-m-14],'bottom-right':[width*.75,height-m-14]
      };
      positions=[loc[w.placement]||loc.center];
    }
    for(const [x,y] of positions.slice(0,150)) {
      const element=document.createElement(w.kind==='image'?'img':'span');
      element.className='wm-preview-item';element.style.left=x+'px';element.style.top=y+'px';
      element.style.opacity=String(w.opacity);
      element.style.transform=`translate(-50%, -50%) rotate(${-w.rotation}deg)`;
      if(w.kind==='image') {
        element.src=state.watermarkImageUrl;
        element.style.width=(w.size*ratio)+'px';element.alt='';
      } else {
        element.textContent=w.text;
        element.style.whiteSpace='pre-line';
        element.style.fontSize=Math.max(7,w.size*ratio)+'px';
        element.style.color=w.color;element.style.fontWeight='700';
      }
      layer.appendChild(element);
    }
  }
  async function paintFirstPage() {
    const source=state.watermarkSource;
    if(!source){$('preview').innerHTML='<div class="watermark-empty">Choose a PDF to preview the watermark.</div>';return;}
    $('preview').innerHTML='<div class="watermark-empty">Rendering first page…</div>';
    try {
      await ensureRenderer();
      const doc=await getPdfjs().getDocument({data:source.bytes.slice()}).promise;
      const page=await doc.getPage(1),base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(.9,460/base.width)});
      const canvas=document.createElement('canvas');canvas.id='wm-preview-canvas';
      const dpr=Math.min(window.devicePixelRatio||1,2);
      canvas.width=Math.ceil(viewport.width*dpr);canvas.height=Math.ceil(viewport.height*dpr);
      canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
      await page.render({canvasContext:canvas.getContext('2d'),viewport,transform:[dpr,0,0,dpr,0,0]}).promise;
      state.watermarkPageWidth=base.width;state.watermarkPageCount=doc.numPages;
      page.cleanup();if(typeof doc.destroy==='function')await doc.destroy();else if(typeof doc.cleanup==='function')await doc.cleanup();
      if(state.watermarkSource!==source)return;
      const holder=document.createElement('div');holder.className='wm-paper';
      holder.style.width=viewport.width+'px';holder.style.height=viewport.height+'px';
      const layer=document.createElement('div');layer.id='wm-preview-layer';layer.className='wm-preview-layer';
      holder.append(canvas,layer);$('preview').replaceChildren(holder);
      $('preview-page').textContent='Page 1 of '+state.watermarkPageCount;
      refreshOverlay();
    }catch(err){$('preview').textContent='Could not preview this PDF: '+err.message;reportError(err);}
  }
  async function choosePdf(file) {
    if(!file)return;
    try {
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(String.fromCharCode(...bytes.slice(0,4))!=='%PDF')throw Error('Choose a valid PDF.');
      state.watermarkSource={name:file.name,bytes};
      $('filename').textContent=file.name;$('filesize').textContent=size(bytes.byteLength);
      await paintFirstPage();
    }catch(err){reportError(err);}
  }
  for(const [id,key] of Object.entries(map)) {
    $(id).addEventListener(id==='text'||id==='range'||id==='color'||id==='size'||id==='opacity'||id==='rotation'?'input':'change',(e)=>{
      const v=e.target.value;
      w[key]=id==='opacity'?Number(v)/100:(id==='size'||id==='rotation'?Number(v):v);
      syncControls();refreshOverlay();
    });
  }
  $('preset').addEventListener('change',(e)=>{
    if(e.target.value==='custom')return;
    w.kind='text';w.text=e.target.value;syncControls();refreshOverlay();
  });
  $('image').addEventListener('change',async(e)=>{
    const file=e.target.files?.[0];if(!file)return;
    if(!['image/png','image/jpeg'].includes(file.type))return toast('Choose a PNG or JPEG.');
    if(state.watermarkImageUrl)URL.revokeObjectURL(state.watermarkImageUrl);
    state.watermarkImageUrl=URL.createObjectURL(file);
    w.imageBytes=new Uint8Array(await file.arrayBuffer());w.imageMime=file.type;w.imageName=file.name;
    refreshOverlay();
  });
  $('choose').addEventListener('click',()=>$('pdf-file').click());
  $('pdf-file').addEventListener('change',e=>void choosePdf(e.target.files?.[0]));
  $('preview').addEventListener('dragover',e=>e.preventDefault());
  $('preview').addEventListener('drop',e=>{e.preventDefault();void choosePdf([...e.dataTransfer.files].find(f=>/\.pdf$/i.test(f.name)));});
  $('run').addEventListener('click',async()=>{
    if(!state.watermarkSource)return toast('Choose a PDF first.');
    if(state.working)return;
    state.working=true;$('run').disabled=true;$('status').textContent='Creating watermarked PDF locally…';
    try {
      const result=await watermarkPdf(state.watermarkSource.bytes,w);
      download(result,stem(state.watermarkSource.name)+'-watermarked.pdf');
      $('status').textContent='Downloaded '+size(result.byteLength)+'. Your original PDF was not changed.';
      toast('Watermarked PDF ready: '+size(result.byteLength));
    }catch(err){$('status').textContent='Export failed: '+err.message;reportError(err);}
    finally{state.working=false;$('run').disabled=false;}
  });
  syncControls();
  if(state.watermarkSource)void paintFirstPage();
}
