import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {PDFDocument, StandardFonts} from 'pdf-lib';
import {watermarkPdf, exportEditedDocument, DEFAULT_WATERMARK} from '../src/pdf-export.js';

async function sourceDoc(){
 const doc=await PDFDocument.create();
 const font=await doc.embedFont(StandardFonts.Helvetica);
 for(let i=0;i<3;i++) doc.addPage([612,792]).drawText('ORIGINAL PAGE '+(i+1),{x:40,y:740,size:18,font});
 return new Uint8Array(await doc.save());
}
async function pageText(bytes,n){
 const doc=await pdfjs.getDocument({data:bytes.slice(),useSystemFonts:true,disableFontFace:true}).promise;
 const page=await doc.getPage(n);
 const text=(await page.getTextContent()).items.map(x=>x.str).join(' ');
 const annotations=await page.getAnnotations();
 if(typeof doc.destroy==='function')await doc.destroy();else if(typeof doc.cleanup==='function')await doc.cleanup();
 return {text,annotations};
}

test('watermark inserts text on each page, with selected-page control',async()=>{
 const src=await sourceDoc();
 const output=await watermarkPdf(src,{...DEFAULT_WATERMARK,text:'FOR QUASHED ONLY',opacity:.2,rotation:-30,pages:'custom',range:'1,3'});
 assert.ok((await pageText(output,1)).text.includes('FOR QUASHED ONLY'));
 assert.ok(!(await pageText(output,2)).text.includes('FOR QUASHED ONLY'));
 assert.ok((await pageText(output,3)).text.includes('FOR QUASHED ONLY'));
 assert.equal((await pageText(src,1)).text.includes('FOR QUASHED ONLY'),false);
});

test('watermark validates page range and image input',async()=>{
 const src=await sourceDoc();
 await assert.rejects(watermarkPdf(src,{...DEFAULT_WATERMARK,range:'100',pages:'custom'}));
 await assert.rejects(watermarkPdf(src,{...DEFAULT_WATERMARK,kind:'image'}),/PNG or JPEG/);
 const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9aTdkAAAAASUVORK5CYII=','base64'));
 const result=await watermarkPdf(src,{...DEFAULT_WATERMARK,kind:'image',imageBytes:png,imageMime:'image/png',repeat:'tile',size:75});
 assert.ok(result.byteLength>src.byteLength);
});

test('added text is permanent content and creates no text-box annotation',async()=>{
 const src=await sourceDoc();
 const fields=[{id:'added-test',name:'Text',source:'added',type:'text',page:1,x:100,y:600,width:280,height:25,fontSize:13,value:'For Quashed Employment Only'}];
 const exported=await exportEditedDocument(src,fields);
 const page=await pageText(exported,1);
 assert.ok(page.text.includes('For Quashed Employment Only'),page.text);
 assert.equal(page.annotations.length,0,'PDF should have no added widget borders');
 const doc=await PDFDocument.load(exported);
 assert.equal(doc.getForm().getFields().length,0);
});

test('existing form values are updated and not deleted',async()=>{
 const doc=await PDFDocument.create(),page=doc.addPage([612,792]);
 const field=doc.getForm().createTextField('fullName');
 field.addToPage(page,{x:80,y:600,width:240,height:25});
 const src=new Uint8Array(await doc.save());
 const output=await exportEditedDocument(src,[{source:'existing',fieldName:'fullName',type:'text',value:'Sam Yao',page:1}]);
 const result=await PDFDocument.load(output);
 assert.equal(result.getForm().getTextField('fullName').getText(),'Sam Yao');
});

test('custom watermark position follows the dragged normalized center',async()=>{
 const src=await sourceDoc();
 const result=await watermarkPdf(src,{...DEFAULT_WATERMARK,
   text:'POSITION TARGET',rotation:0,size:18,opacity:.5,
   placement:'custom',xRatio:.72,yRatio:.28,pages:'first',repeat:'single'});
 const reader=await pdfjs.getDocument({data:result.slice()}).promise;
 const page=await reader.getPage(1);
 const items=(await page.getTextContent()).items;
 const item=items.find(x=>x.str.includes('POSITION TARGET'));
 assert.ok(item,'watermark text must remain selectable and be written into the PDF');
 const centerX=item.transform[4]+item.width/2;
 const centerY=item.transform[5]+18/2;
 assert.ok(Math.abs(centerX-612*.72)<7,'watermark x centered on pointer coordinate: '+centerX);
 assert.ok(Math.abs(centerY-792*(1-.28))<15,'watermark y centered on pointer coordinate: '+centerY);
 if(typeof reader.destroy==='function')await reader.destroy();
});
