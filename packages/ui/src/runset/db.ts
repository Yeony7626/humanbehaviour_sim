// Run-set store (spec §4, Phase 5): run records (contract 4) in IndexedDB, keyed by run_id and indexed by their set key
// (build_hash | plan.hash | config.hash; the config hash leaves the seed out, spec §2.6, so one set = one config over N
// seeds). Aggregation goes through aggregate(), which refuses mismatched hashes.
// Browser only (IndexedDB); not exercised by the Node vitest gate.
import type { RunRecord } from '@behavior-sim/sim-core';
import { aggregate, type RunSetSummary } from './aggregate';

const DB_NAME = 'behavior-sim', DB_VERSION = 1, STORE = 'runs', BY_SET = 'by_set';

/** Records that may be aggregated together share this key (only the seed differs). */
export const setKey = (r: RunRecord) => `${r.build_hash}|${r.plan.hash}|${r.config.hash}`;

interface Row { run_id: string; set: string; record: RunRecord }

const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export interface RunSetDb {
  put(record: RunRecord): Promise<void>;
  get(run_id: string): Promise<RunRecord | undefined>;
  /** Records of one set (setKey), or every record when omitted. */
  list(set?: string): Promise<RunRecord[]>;
  /** Aggregate the given runs; throws E_RUNSET_MISMATCH if their build / plan / config hashes differ. */
  aggregate(run_ids: string[]): Promise<RunSetSummary>;
  close(): void;
}

export async function openRunSetDb(factory: IDBFactory = indexedDB): Promise<RunSetDb> {
  const open = factory.open(DB_NAME, DB_VERSION);
  open.onupgradeneeded = () => {
    const store = open.result.createObjectStore(STORE, { keyPath: 'run_id' });
    store.createIndex(BY_SET, 'set');
  };
  const db = await req(open);
  const store = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
  const get = async (run_id: string) => ((await req(store('readonly').get(run_id))) as Row | undefined)?.record;
  return {
    async put(record) { await req(store('readwrite').put({ run_id: record.run_id, set: setKey(record), record } satisfies Row)); },
    get,
    async list(set) {
      const s = store('readonly');
      const rows = (await req(set === undefined ? s.getAll() : s.index(BY_SET).getAll(set))) as Row[];
      return rows.map((r) => r.record);
    },
    async aggregate(run_ids) {
      const records: RunRecord[] = [];
      for (const id of run_ids) {
        const r = await get(id);
        if (!r) throw Object.assign(new Error(`E_RUNSET_UNKNOWN: no run ${id}`), { code: 'E_RUNSET_UNKNOWN' });
        records.push(r);
      }
      return aggregate(records);
    },
    close: () => db.close(),
  };
}
