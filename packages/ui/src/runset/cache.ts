// Run-set result cache (P6 visual review round 2, R2F8e): each finished run set of the design review (design model,
// findings, summary aggregate, flow set) in IndexedDB, keyed by plan id, plan hash, config hash, seeds and build hash,
// so reopening the page or switching back to a scene restores it instead of re-simulating 6–11 min. Values go through
// the structured clone (typed arrays, Maps, Infinity survive). Every call is wrapped: a blocked or missing IndexedDB
// (private window, quota) just means no cache. A "+dirty" dev build hash changes on every edit, so the cache misses
// in development by design (spec §5: a new build hash is a new set).
import { configHash, hashOf, loadPlan, resolveConfig, type PartialRunConfig } from '@behavior-sim/sim-core';
import type { DesignModel } from '../app/design/model';
import type { Finding } from '../app/design/findings';
import type { FlowSet } from '../app/flow/model';
import type { RunSetSummary } from './aggregate';

const DB = 'behavior-sim-runset-cache', STORE = 'sets', VERSION = 1;

export interface CachedSet { key: string; saved_at: string; model: DesignModel; findings: Finding[]; summary: RunSetSummary; flow: FlowSet | null; duration: number }

/** Cache key: plan id · plan hash · config hash (seed left out, spec §2.6) · seeds · build hash. '' when the plan does not load. */
export function cacheKey(rawPlan: unknown, config: PartialRunConfig, seeds: readonly number[], build: string): string {
  try {
    const p = loadPlan(rawPlan);
    if (Array.isArray(p)) return '';
    return [p.id, hashOf(p), configHash(resolveConfig(config)), seeds.join(','), build].join('|');
  } catch { return ''; }
}

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => { try { r.result.createObjectStore(STORE, { keyPath: 'key' }); } catch { /* exists */ } };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function loadCached(key: string): Promise<CachedSet | null> {
  if (!key) return null;
  const db = await open();
  if (!db) return null;
  try {
    return await new Promise<CachedSet | null>((resolve) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      r.onsuccess = () => resolve((r.result as CachedSet | undefined) ?? null);
      r.onerror = () => resolve(null);
    });
  } catch { return null; } finally { try { db.close(); } catch { /* closed */ } }
}

export async function saveCached(v: CachedSet): Promise<boolean> {
  if (!v.key) return false;
  const db = await open();
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(v);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch { return false; } finally { try { db.close(); } catch { /* closed */ } }
}
