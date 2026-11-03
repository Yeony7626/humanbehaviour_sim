// Imported plans (spec §11.3 "Import entry"; owner 2026-10-22, D1–D10, step 1): kept in IndexedDB keyed by `plan.hash`
// (A), so an opened plan is in the picker after a reload. Browser only; a missing IndexedDB (Node tests) keeps nothing.
import type {PartialRunConfig} from '@behavior-sim/sim-core';
const DB_NAME = 'behavior-sim-imports', DB_VERSION = 1, STORE = 'plans';

export interface ImportedPlan { hash: string; name: string; file: string; rawPlan: unknown; imported_at: string;runConfig?:PartialRunConfig;runLabel?:string }

const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

async function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  const o = indexedDB.open(DB_NAME, DB_VERSION);
  o.onupgradeneeded = () => { if (!o.result.objectStoreNames.contains(STORE)) o.result.createObjectStore(STORE, { keyPath: 'hash' }); };
  return req(o);
}

export async function saveImported(p: ImportedPlan): Promise<void> {
  const db = await open().catch(() => null);
  if (!db) return;
  try { await req(db.transaction(STORE, 'readwrite').objectStore(STORE).put(p)); } finally { db.close(); }
}

export async function listImported(): Promise<ImportedPlan[]> {
  const db = await open().catch(() => null);
  if (!db) return [];
  try {
    const rows = (await req(db.transaction(STORE, 'readonly').objectStore(STORE).getAll())) as ImportedPlan[];
    return rows.sort((a, b) => (a.imported_at < b.imported_at ? -1 : a.imported_at > b.imported_at ? 1 : 0));
  } finally { db.close(); }
}

export async function removeImported(hash: string): Promise<void> {
  const db = await open().catch(() => null);
  if (!db) return;
  try { await req(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(hash)); } finally { db.close(); }
}
