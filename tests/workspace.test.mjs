import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {PDFDocument} from 'pdf-lib';
import {
  saveWorkspaceDocument,listWorkspaceDocuments,getWorkspaceDocument,
  renameWorkspaceDocument,deleteWorkspaceDocument
} from '../src/workspace-storage.js';

async function sample(label){
  const pdf=await PDFDocument.create();
  pdf.addPage([612,792]).drawText(label,{x:40,y:700});
  return new Uint8Array(await pdf.save());
}
test('workspace roundtrip: import, list, retrieve, rename and delete without changing PDF bytes',async()=>{
  const firstBytes=await sample('PRIVATE SOURCE');
  const first=await saveWorkspaceDocument('passport.pdf',firstBytes,{operation:'import'});
  assert.equal(first.operation,'import');
  const original=await getWorkspaceDocument(first.id);
  assert.deepEqual([...original.bytes],[...firstBytes]);
  assert.equal(original.name,'passport.pdf');
  const derivedBytes=await sample('WATERMARKED COPY');
  const result=await saveWorkspaceDocument('passport-watermarked.pdf',derivedBytes,{operation:'watermark',sourceIds:[first.id]});
  assert.notEqual(result.id,first.id);
  assert.deepEqual(result.sourceIds,[first.id]);
  const list=await listWorkspaceDocuments();
  assert.ok(list.some(x=>x.id===first.id));
  assert.ok(list.some(x=>x.id===result.id));
  assert.ok(list.every(x=>!('bytes' in x)), 'list should retrieve metadata only');
  await renameWorkspaceDocument(result.id,'passport-verification.pdf');
  assert.equal((await getWorkspaceDocument(result.id)).name,'passport-verification.pdf');
  assert.deepEqual([...(await getWorkspaceDocument(first.id)).bytes],[...firstBytes],'original unchanged');
  await assert.rejects(renameWorkspaceDocument(result.id,'not-a-pdf.txt'),/ending in .pdf/);
  await deleteWorkspaceDocument(result.id);
  await assert.rejects(getWorkspaceDocument(result.id),/no longer/);
  await deleteWorkspaceDocument(first.id);
  assert.equal((await listWorkspaceDocuments()).length,0);
});
test('workspace rejects invalid inputs',async()=>{
  await assert.rejects(saveWorkspaceDocument('bad.pdf',new TextEncoder().encode('not pdf')),/Only PDF/);
});
