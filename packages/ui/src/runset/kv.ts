// Saved results (UX loop 1, R3e): finished gaze and What-if results in IndexedDB, keyed by plan, config, seed, variant
// and build hash, so a reload restores them instead of re-simulating. Values go through the structured clone (typed
// arrays survive). Every call is wrapped: no IndexedDB (Node tests, private window, quota) means nothing is saved.
const DB = 'behavior-sim-results', STORE = 'kv', VERSION = 1;

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => { try { r.result.createObjectStore(STORE); } catch { /* exists */ } };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function kvGet<T>(key: string): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  try {
    return await new Promise<T | null>((resolve) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      r.onsuccess = () => resolve((r.result as T | undefined) ?? null);
      r.onerror = () => resolve(null);
    });
  } catch { return null; } finally { try { db.close(); } catch { /* closed */ } }
}

export async function kvPut(key: string, value: unknown): Promise<boolean> {
  const db = await open();
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch { return false; } finally { try { db.close(); } catch { /* closed */ } }
}
