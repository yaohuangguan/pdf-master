// Local-only PDF workspace. Metadata and PDF bytes are stored separately so listing
// a workspace never copies every document into memory.
const DATABASE = 'pdf-master-local-workspace';
const VERSION = 1;
const METADATA = 'documents';
const PAYLOADS = 'pdfBytes';

export function openWorkspaceDb(factory = globalThis.indexedDB) {
  if (!factory) return Promise.reject(new Error('Local document storage is unavailable in this browser.'));
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(METADATA)) {
        const store = db.createObjectStore(METADATA, {keyPath: 'id'});
        store.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains(PAYLOADS)) db.createObjectStore(PAYLOADS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Cannot open PDF workspace.'));
    request.onblocked = () => reject(new Error('Close other PDF Master tabs and try again.'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('PDF workspace transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('PDF workspace transaction was aborted.'));
  });
}
function requestResult(request) {
  return new Promise((resolve,reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not access the saved PDF.'));
  });
}
async function withDb(callback) {
  const db = await openWorkspaceDb();
  try { return await callback(db); } finally { db.close(); }
}

const asBytes = value => value instanceof Uint8Array ? value : new Uint8Array(value);
function ensurePdf(bytes) {
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== '%PDF') {
    throw new Error('Only PDF documents can be saved to the workspace.');
  }
}
function metadataFor(name, bytes, opts = {}) {
  const time = Date.now();
  const id = globalThis.crypto?.randomUUID?.() || ('doc-' + time + '-' + Math.random().toString(36).slice(2));
  return {
    id,
    name: String(name || 'document.pdf').trim() || 'document.pdf',
    size: bytes.byteLength,
    createdAt: time, updatedAt: time,
    sourceIds: [...new Set((opts.sourceIds || []).filter(Boolean))],
    operation: String(opts.operation || 'import'),
    pageCount: Number(opts.pageCount) > 0 ? Number(opts.pageCount) : null
  };
}

/** Always creates a new version. Never overwrites the parent PDF. */
export async function saveWorkspaceDocument(name, data, options = {}) {
  const bytes = asBytes(data);
  ensurePdf(bytes);
  const item = metadataFor(name, bytes, options);
  await withDb(async db => {
    const tx = db.transaction([METADATA, PAYLOADS], 'readwrite');
    const done = txDone(tx);
    tx.objectStore(METADATA).put(item);
    tx.objectStore(PAYLOADS).put(bytes.slice().buffer, item.id);
    await done;
  });
  return item;
}
export async function listWorkspaceDocuments() {
  return withDb(async db => {
    const tx = db.transaction(METADATA, 'readonly');
    const items = await requestResult(tx.objectStore(METADATA).getAll());
    return items.sort((a,b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  });
}
export async function getWorkspaceDocument(id) {
  if (!id) throw new Error('Select a document first.');
  return withDb(async db => {
    const tx = db.transaction([METADATA, PAYLOADS], 'readonly');
    const meta = await requestResult(tx.objectStore(METADATA).get(id));
    if (!meta) throw new Error('This document is no longer in your workspace.');
    const payload = await requestResult(tx.objectStore(PAYLOADS).get(id));
    if (!payload) throw new Error('Saved PDF data is missing. Remove the broken document.');
    const bytes = asBytes(payload);
    return {...meta, bytes};
  });
}
export async function deleteWorkspaceDocument(id) {
  return withDb(async db => {
    const tx = db.transaction([METADATA, PAYLOADS], 'readwrite');
    const done = txDone(tx);
    tx.objectStore(METADATA).delete(id);
    tx.objectStore(PAYLOADS).delete(id);
    await done;
  });
}
export async function renameWorkspaceDocument(id, name) {
  const value = String(name || '').trim();
  if (!value || !/\.pdf$/i.test(value)) throw new Error('Choose a filename ending in .pdf.');
  return withDb(async db => {
    const tx = db.transaction(METADATA, 'readwrite');
    const done = txDone(tx);
    const store = tx.objectStore(METADATA);
    const item = await requestResult(store.get(id));
    if (!item) throw new Error('This document no longer exists.');
    item.name = value; item.updatedAt=Date.now();
    store.put(item);
    await done;
    return item;
  });
}
