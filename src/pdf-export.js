import {PDFDocument, StandardFonts, rgb, degrees} from 'pdf-lib';
import {parsePageRanges} from './detection.js';

export const DEFAULT_WATERMARK = Object.freeze({
  kind: 'text', text: 'For Quashed Employment Verification Only',
  opacity: 0.23, size: 28, rotation: -35, color: '#64748b',
  placement: 'center', xRatio: 0.5, yRatio: 0.5, repeat: 'single', pages: 'all', range: '',
  imageBytes: null, imageMime: '', imageName: ''
});

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0));
const asColor = (hex) => {
  const value = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#64748b';
  return rgb(...[1,3,5].map(p => parseInt(value.slice(p,p+2),16)/255));
};
const readableText = (value) => String(value ?? '').replace(/\r\n?/g, '\n');

function pageIndexes(config, count) {
  if (config.pages === 'first') return [0];
  if (config.pages === 'last') return [count - 1];
  if (config.pages === 'custom') {
    if (!String(config.range || '').trim()) throw Error('Enter the page numbers to watermark.');
    return parsePageRanges(config.range, count);
  }
  return Array.from({length: count}, (_, i) => i);
}

function centerAt(pageW, pageH, placement, config = {}) {
  if(placement === 'custom') return [
    pageW*clamp(config.xRatio ?? 0.5, 0, 1),
    pageH*(1-clamp(config.yRatio ?? 0.5, 0, 1))
  ];
  const m = 48;
  const positions = {
    center: [pageW/2, pageH/2],
    'top-left': [pageW*.25, pageH-m-38],
    'top-right': [pageW*.75, pageH-m-38],
    'bottom-left': [pageW*.25, m+38],
    'bottom-right': [pageW*.75, m+38],
    header: [pageW/2, pageH-m],
    footer: [pageW/2, m]
  };
  return positions[placement] || positions.center;
}

function rotatedAnchor(cx, cy, width, height, angle) {
  const a = angle * Math.PI / 180, c=Math.cos(a), s=Math.sin(a);
  const points = [[0,0],[width,0],[0,height],[width,height]].map(([x,y]) => [x*c-y*s,x*s+y*c]);
  const minX=Math.min(...points.map(p=>p[0])), maxX=Math.max(...points.map(p=>p[0]));
  const minY=Math.min(...points.map(p=>p[1])), maxY=Math.max(...points.map(p=>p[1]));
  return {x:cx-(minX+maxX)/2, y:cy-(minY+maxY)/2};
}

export async function applyWatermark(document, settings) {
  const config = {...DEFAULT_WATERMARK, ...settings};
  const count = document.getPageCount();
  if (!count) throw Error('The PDF has no pages.');
  const selected = pageIndexes(config,count);
  const opacity = clamp(config.opacity, .03, 1);
  const rotation = clamp(config.rotation,-90,90);
  const fontSize = clamp(config.size, 10, 160);
  let image = null;
  let font = null;
  let text = '';
  if(config.kind === 'image') {
    if(!config.imageBytes?.length) throw Error('Choose a PNG or JPEG watermark image.');
    if(config.imageMime === 'image/png') image = await document.embedPng(config.imageBytes);
    else if(config.imageMime === 'image/jpeg') image = await document.embedJpg(config.imageBytes);
    else throw Error('Watermark images must be PNG or JPEG.');
  } else {
    text = readableText(config.text).trim();
    if(!text) throw Error('Enter watermark text.');
    font = await document.embedFont(StandardFonts.Helvetica);
    try { font.encodeText(text); } catch {
      throw Error('Watermark text contains unsupported glyphs. Please use Latin characters for now.');
    }
  }
  for(const index of selected) {
    const page = document.getPage(index),{width,height} = page.getSize();
    const imgW = image ? clamp(config.size,25,400) : 0;
    const imgH = image ? imgW*image.height/image.width : 0;
    const lines = image ? [] : text.split('\n');
    const textW = font ? Math.max(...lines.map(l => font.widthOfTextAtSize(l,fontSize))) : 0;
    const drawW = image ? imgW : textW;
    const drawH = image ? imgH : fontSize*1.18*lines.length;
    const anchors = [];
    if(config.repeat === 'tile') {
      const stepX=Math.max(120,drawW+85),stepY=Math.max(100,drawH+95);
      for(let y=stepY*.45;y<height+stepY*.3;y+=stepY) {
        for(let x=stepX*.45;x<width+stepX*.3;x+=stepX) {
          if(anchors.length<180)anchors.push([x,y]);
        }
      }
    } else anchors.push(centerAt(width,height,config.placement,config));
    for(const [cx,cy] of anchors) {
      const {x,y} = rotatedAnchor(cx,cy,drawW,drawH,rotation);
      if(image) page.drawImage(image,{x,y,width:drawW,height:drawH,rotate:degrees(rotation),opacity});
      else page.drawText(text,{x,y,size:fontSize,font,color:asColor(config.color),opacity,rotate:degrees(rotation),lineHeight:fontSize*1.18});
    }
  }
  return selected.length;
}

export async function watermarkPdf(sourceBytes, config) {
  const document=await PDFDocument.load(sourceBytes.slice());
  await applyWatermark(document,config);
  return document.save({useObjectStreams:true});
}

export async function exportEditedDocument(sourceBytes, fields) {
  const doc=await PDFDocument.load(sourceBytes.slice());
  const pageList=doc.getPages();
  const font=await doc.embedFont(StandardFonts.Helvetica);
  const italic=await doc.embedFont(StandardFonts.HelveticaOblique);
  const originals=fields.filter(f=>f.source==='existing' && f.fieldName);
  if(originals.length) {
    const form=doc.getForm(),seen=new Set();
    for(const f of originals) {
      if(seen.has(f.fieldName))continue;
      seen.add(f.fieldName);
      let field;
      try { field=form.getField(f.fieldName); } catch {continue;}
      if(f.type==='checkbox') {
        if(f.value && typeof field.check==='function')field.check();
        else if(!f.value && typeof field.uncheck==='function')field.uncheck();
      } else if(typeof field.setText==='function')field.setText(readableText(f.value));
      else if(typeof field.select==='function' && f.value)field.select(String(f.value));
    }
    try {form.updateFieldAppearances(font);} catch(err) {
      throw Error('A form value cannot be encoded in Helvetica: '+err.message);
    }
  }
  for(const f of fields.filter(f=>f.source==='added')) {
    const page=pageList[f.page-1];if(!page)continue;
    const x=Math.max(0,Number(f.x)||0),y=Math.max(0,Number(f.y)||0);
    const h=Math.max(11,Number(f.height)||22);
    if(f.type==='checkbox') {
      if(f.value) {
        // A checkmark is permanent page content, not a PDF widget or editing outline.
        const s=Math.max(9,Math.min(26,h));
        page.drawLine({start:{x:x+1,y:y+s*.48},end:{x:x+s*.38,y:y+s*.1},thickness:1.9,color:rgb(.12,.22,.38)});
        page.drawLine({start:{x:x+s*.38,y:y+s*.1},end:{x:x+s*.96,y:y+s*.92},thickness:1.9,color:rgb(.12,.22,.38)});
      }
      continue;
    }
    const value=readableText(f.value);
    if(!value.trim())continue;
    const size=clamp(f.fontSize||11,7,30);
    const face=f.type==='signature'?italic:font;
    try { face.encodeText(value); } catch {
      throw Error('An added text field contains unsupported glyphs. Use Latin text or remove that field before exporting.');
    }
    // Direct page drawing: no AcroForm widget, background, border or focus outline.
    page.drawText(value,{x:x+2,y:y+Math.max(1,(h-size)/2),size,font:face,color:rgb(.11,.17,.26),lineHeight:size*1.25});
  }
  return doc.save({useObjectStreams:true});
}