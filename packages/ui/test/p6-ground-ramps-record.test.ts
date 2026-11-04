// Phase 6 gate — whole-ground ramps, ui side of `ground_ramps.resume_and_record_compatibility` (spec §13 P6, sentence
// "Ramp records are 1.1; legacy records remain 1.0. Both versions survive the run-record reader/persistence/export
// without semantic loss"). Owner decision 2026-11-04 "Add UI gate test". The core half (keyframe 7, stride, resume,
// canonicalJson) stays in `packages/sim-core/test/p6-ground-ramps.test.ts` (baseline 02a127a).
// Written by the test agent (gate-author) before any fix; the coding agent may not edit this file.
//
// Oracle: direct core runs (`createSim` stepped to `done`) of the two committed fixtures, configs as in the core gate.
// Path under test (real ui code, nothing reimplemented):
//   run      `RunSession.run` over the real sim worker adapter (`test/simWorkerNode.ts`, worker_threads)
//   persist  `src/app/session.ts` auto-save of ramp runs → `saveReplayArtifact` / `getReplayArtifact`
//            (`src/export/replayArtifact.ts`, IndexedDB `behavior-sim-replay-evidence`, store `replays`), and the
//            per-seed run store `saveSeed` / `loadSeed` (`src/runset/cache.ts`, fed by `runHeadless`)
//   export   `captureReplayArtifact` → `exportReplayArtifact` (JSON text) → `readReplayArtifact`
//   restore  `restoreReplayArtifact` (re-runs in a browser-style worker, refuses changed evidence); frames re-read
//            through `session.replay`
// Transport stubs only (not behaviour under test): Node has no Web `Worker` and no IndexedDB, so `globalThis.Worker`
// is mapped onto worker_threads running the same adapter, and `globalThis.indexedDB` is an in-memory store that
// structured-clones on put and get, as IndexedDB does.
import { readFileSync } from 'node:fs';
import { Worker as NodeWorker } from 'node:worker_threads';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canonicalJson, createSim, hashOf, loadPlan, type FromWorker, type Plan, type PartialRunConfig, type RunRecord, type ScriptedActor, type Sim } from '@behavior-sim/sim-core';
import { RunSession } from '../src/app/session';
import { captureReplayArtifact, exportReplayArtifact, getReplayArtifact, readReplayArtifact, restoreReplayArtifact, saveReplayArtifact, type ReplayArtifact } from '../src/export/replayArtifact';
import { runHeadless } from '../src/ab/runHeadless';
import { loadSeed, saveSeed, seedKeyPrefix } from '../src/runset/cache';

const HERE = import.meta.url;
const fx = (name: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/ground-ramps/${name}.json`, HERE), 'utf8'));
const BASE = fx('native-bend'), LEGACY = fx('legacy-control'), PINS = fx('legacy-pins');
const ENV = { build_hash: 'ground-ramp-record-gate', engine: 'V8' };
const DT = .05;
const actor = (): ScriptedActor => ({ arrive_s: 0, entrance: 'street', trips: false, role: 'occupant', agenda: [{ level: 'G1', point: [4, 5], dwell_s: 1 }, { level: 'G0', point: [1, 1], dwell_s: 100 }], depart: false });
/** Same ramp config as the core gate (`p6-ground-ramps.test.ts` `config()`). */
const RAMP_CONFIG: PartialRunConfig = {
  run: { seed: 42, dt_s: DT, duration_s: 35, walk_cell_m: .25, record_every_steps: 1, snapshot_every_s: DT, snapshot_offset_s: 0 },
  population: { actors: [actor()] }, parameters: { vertical: { stair_share: { up: { '1': .5, '2': .5, '3+': .5 }, down: { '1': .5, '2': .5, '3+': .5 } } } },
};
const CASES = [
  { name: '1.1 ramp', version: '1.1', raw: BASE, config: RAMP_CONFIG, runId: 'gate-record-ramp' },
  { name: '1.0 legacy', version: '1.0', raw: LEGACY, config: PINS.config as PartialRunConfig, runId: 'gate-record-legacy' },
] as const;

// ---- transport stubs -------------------------------------------------------------------------------------------
const spawned: NodeWorker[] = [];
class WorkerStub {
  private w: NodeWorker;
  constructor(_url: unknown, _opts?: unknown) {
    this.w = new NodeWorker(new URL('./simWorkerNode.ts', HERE), { execArgv: ['--import', new URL('./ts-register.mjs', HERE).href] });
    spawned.push(this.w);
  }
  postMessage(m: unknown, transfer?: Transferable[]) { this.w.postMessage(m, (transfer ?? []) as any); }
  addEventListener(type: string, cb: (e: any) => void) { if (type === 'message') this.w.on('message', (data) => cb({ data })); if (type === 'error') this.w.on('error', cb); }
  terminate() { void this.w.terminate(); }
}
type Store = { keyPath?: string; rows: Map<unknown, unknown>; indexes: Map<string, string> };
const DBS = new Map<string, { version: number; stores: Map<string, Store> }>();
const later = (fn: () => void) => setTimeout(fn, 0);
const at = (v: any, path: string) => path.split('.').reduce((o, k) => o?.[k], v);
function request<T>(compute: () => T) {
  const r: any = { onsuccess: null, onerror: null, result: undefined, error: null };
  later(() => { try { r.result = compute(); r.onsuccess?.({ target: r }); } catch (e) { r.error = e; r.onerror?.({ target: r }); } });
  return r;
}
function database(name: string) {
  const d = DBS.get(name)!;
  return {
    get objectStoreNames() { return { contains: (s: string) => d.stores.has(s) }; },
    createObjectStore(s: string, o: { keyPath?: string } = {}) {
      if (d.stores.has(s)) throw new Error('ConstraintError: store exists');
      const st: Store = { keyPath: o.keyPath, rows: new Map(), indexes: new Map() }; d.stores.set(s, st);
      return { createIndex: (i: string, kp: string) => { st.indexes.set(i, kp); } };
    },
    transaction(_names: string | string[], _mode?: string) {
      const tx: any = { oncomplete: null, onerror: null, onabort: null, error: null };
      later(() => later(() => tx.oncomplete?.({ target: tx })));
      tx.objectStore = (s: string) => {
        const st = d.stores.get(s); if (!st) throw new Error('NotFoundError: ' + s);
        return {
          put: (v: unknown, key?: unknown) => { const copy = structuredClone(v); const k = key ?? at(copy, st.keyPath!); st.rows.set(k, copy); return request(() => k); },
          get: (k: unknown) => request(() => (st.rows.has(k) ? structuredClone(st.rows.get(k)) : undefined)),
          getAll: () => request(() => [...st.rows.values()].map((v) => structuredClone(v))),
          index: (i: string) => ({ getAll: (q: unknown) => request(() => [...st.rows.values()].filter((v) => at(v, st.indexes.get(i)!) === q).map((v) => structuredClone(v))) }),
        };
      };
      return tx;
    },
    close() {},
  };
}
const indexedDBStub = {
  open(name: string, version = 1) {
    const r: any = { onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null, result: undefined };
    later(() => {
      const old = DBS.get(name);
      if (!old) DBS.set(name, { version, stores: new Map() });
      r.result = database(name);
      if (!old || old.version < version) { DBS.get(name)!.version = version; r.onupgradeneeded?.({ target: r }); }
      r.onsuccess?.({ target: r });
    });
    return r;
  },
};

// ---- oracle and readers ----------------------------------------------------------------------------------------
const load = (raw: unknown): Plan => { const p = loadPlan(raw); if (Array.isArray(p)) throw Error(JSON.stringify(p)); return p; };
function direct(c: (typeof CASES)[number]): Sim { const s = createSim(load(c.raw), c.config, { run_id: c.runId, ...ENV }); while (!s.done) s.step(); return s; }
/** started_at / finished_at are wall-clock stamps added by the session (§5 non-semantic); everything else must match. */
const semantic = (r: RunRecord) => { const { started_at: _a, finished_at: _b, ...rest } = r as any; return rest; };
/** Every recorded frame as the ui replay presents it, concatenated (§3.1 layout). */
async function replayBytes(session: RunSession, count: number): Promise<Buffer> {
  await session.replay.seek(0);
  const out = [Buffer.from(session.replay.frame().slice().buffer)];
  for (let k = 1; k < count; k++) out.push(Buffer.from((await session.replay.advance(1)).slice().buffer));
  return Buffer.concat(out);
}
function nodeSession(runId: string): RunSession {
  const w = new WorkerStub(null);
  return new RunSession({ runId, env: ENV, port: { post: (m: unknown, t?: Transferable[]) => w.postMessage(m, t), onMessage: (cb: (m: FromWorker) => void) => w.addEventListener('message', (e) => cb(e.data)) }, onTerminate: () => w.terminate() });
}

describe('P6 whole-ground ramps — run-record compatibility through the ui', () => {
  beforeAll(() => { (globalThis as any).Worker = WorkerStub; (globalThis as any).indexedDB = indexedDBStub; });
  afterAll(async () => { delete (globalThis as any).Worker; delete (globalThis as any).indexedDB; await Promise.all(spawned.map((w) => w.terminate())); });

  it('ground_ramps.resume_and_record_compatibility', { timeout: 240_000 }, async () => {
    for (const c of CASES) {
      const tag = c.name;
      const oracle = direct(c), want = oracle.runRecord(), wantEvents = oracle.events, wantFrames = Buffer.from(oracle.log.bytes());
      expect(want.record_version, `${tag}: core record version`).toBe(c.version);
      const rampEvents = wantEvents.filter((e: any) => e.kind === 'ramp_traversal');
      if (c.version === '1.1') expect(rampEvents.length, `${tag}: oracle has ramp traversals`).toBeGreaterThan(0);
      else {
        expect(rampEvents, `${tag}: no ramp traversal`).toEqual([]);
        expect(Object.keys(want.summary.metrics).some((k) => k.startsWith('ramp_')), `${tag}: no ramp_ metric`).toBe(false);
        expect(load(c.raw).vertical_links.map((l) => l.type).sort(), `${tag}: legacy stair + lift control`).toEqual(['elevator', 'stair']);
      }

      // Run through the ui session (worker adapter). Ramp runs are saved locally by session.ts itself.
      const s = nodeSession(c.runId);
      let captured: ReplayArtifact;
      try {
        const rec = await s.run(c.raw, c.config);
        expect(semantic(rec), `${tag}: session record = core record`).toEqual(semantic(want));
        expect(canonicalJson(s.events), `${tag}: session events = core events`).toBe(canonicalJson(wantEvents));
        expect(s.ready.frame_stride, `${tag}: stride 2+6*M`).toBe(2 + 6 * s.ready.max_actors);
        expect(Buffer.compare(await replayBytes(s, oracle.log.count), wantFrames), `${tag}: session frames byte-equal core log`).toBe(0);
        captured = captureReplayArtifact(s);
      } finally { s.dispose(); }

      const check = (a: ReplayArtifact, where: string) => {
        expect(a.record.record_version, `${tag} ${where}: record_version`).toBe(c.version);
        expect(semantic(a.record), `${tag} ${where}: record (plan/config hash, seed, build, summary.metrics, warnings)`).toEqual(semantic(want));
        expect(a.record.summary.metrics, `${tag} ${where}: metrics`).toEqual(want.summary.metrics);
        expect(canonicalJson(a.events), `${tag} ${where}: events`).toBe(canonicalJson(wantEvents));
        expect(canonicalJson(a.rawPlan), `${tag} ${where}: plan`).toBe(canonicalJson(c.raw));
        expect(hashOf(load(a.rawPlan)), `${tag} ${where}: plan hash`).toBe(want.plan.hash);
        expect(canonicalJson(a.config), `${tag} ${where}: config`).toBe(canonicalJson(c.config));
        expect([a.frame_stride, a.max_actors], `${tag} ${where}: frame layout`).toEqual([oracle.frame_stride, oracle.max_actors]);
        if (c.version === '1.1') {
          expect(a.events.filter((e: any) => e.kind === 'ramp_traversal'), `${tag} ${where}: ramp traversals`).toEqual(rampEvents);
          for (const e of a.events.filter((e: any) => e.kind === 'ramp_traversal') as any[]) { expect(typeof e.from_level).toBe('string'); expect(typeof e.to_level).toBe('string'); }
          expect((a.rawPlan as any).vertical_links[0].ramp, `${tag} ${where}: ramp geometry and path`).toEqual(BASE.vertical_links[0].ramp);
          expect((load(a.rawPlan).vertical_links[0] as any).ramp.path, `${tag} ${where}: loaded ramp path`).toEqual(BASE.vertical_links[0].ramp.path);
          expect([(a.rawPlan as any).vertical_links[0].id, (a.rawPlan as any).vertical_links[0].type], `${tag} ${where}: ramp identity`).toEqual([BASE.vertical_links[0].id, BASE.vertical_links[0].type]);
        } else {
          expect(a.events.some((e: any) => e.kind === 'ramp_traversal'), `${tag} ${where}: no ramp traversal`).toBe(false);
          expect(Object.keys(a.record.summary.metrics).some((k) => k.startsWith('ramp_')), `${tag} ${where}: no ramp_ metric`).toBe(false);
          expect(load(a.rawPlan).vertical_links, `${tag} ${where}: legacy stair / lift links (ids, types, stops, payloads)`).toEqual(load(c.raw).vertical_links);
        }
      };
      check(captured, 'captured');

      // Export: JSON text → reader.
      const text = exportReplayArtifact(captured), read = readReplayArtifact(text);
      expect(read, `${tag}: export → read`).toEqual(captured);
      check(read, 'export → read');

      // Persistence: ramp runs were saved by session.run; legacy is saved explicitly through the same store.
      if (c.version === '1.0') { expect(await getReplayArtifact(c.runId), `${tag}: legacy not auto-saved`).toBeUndefined(); await saveReplayArtifact(read); }
      const stored = await getReplayArtifact(c.runId);
      expect(stored, `${tag}: persisted artifact found`).toBeDefined();
      expect(stored, `${tag}: persist → get`).toEqual(captured);
      check(stored!, 'persist → get');

      // Restore from the stored artifact: re-runs and refuses changed evidence; frames re-read through the replay.
      const restored = await restoreReplayArtifact(stored!, ENV.build_hash);
      try {
        expect(semantic(restored.record!), `${tag} restore: record`).toEqual(semantic(want));
        expect(restored.record!.record_version, `${tag} restore: record_version`).toBe(c.version);
        expect(canonicalJson(restored.events), `${tag} restore: events`).toBe(canonicalJson(wantEvents));
        const frames = await replayBytes(restored, oracle.log.count);
        expect(Buffer.compare(frames, wantFrames), `${tag} restore: frames byte-equal core log`).toBe(0);
        if (c.version === '1.1') {
          const e: any = rampEvents[0], mid = (e.t0 + e.t1) / 2;
          await restored.replay.seek(mid);
          expect(restored.replay.frame()[2 + 6 * e.actor + 5], `${tag} restore: state 8 mid-ramp`).toBe(8);
        }
      } finally { restored.dispose(); }

      // Per-seed run store (design review): record + events of a headless run survive save → load.
      // Oracle: the same direct core run with `run.headless` (spec §2.6), which is what runHeadless asks the worker for.
      const hOracle = direct({ ...c, runId: c.runId + '-seed', config: { ...c.config, run: { ...c.config.run!, headless: true } } } as any);
      const headless = await runHeadless(c.raw, c.config, c.runId + '-seed', undefined, ENV);
      expect(semantic(headless.record), `${tag} headless: record = core headless record`).toEqual(semantic(hOracle.runRecord()));
      expect(headless.record.record_version, `${tag} headless: record_version`).toBe(c.version);
      const prefix = seedKeyPrefix(c.raw, c.config, ENV.build_hash);
      expect(prefix, `${tag}: seed key prefix`).not.toBe('');
      expect(await saveSeed(prefix, want.seed, headless), `${tag}: seed saved`).toBe(true);
      const back = await loadSeed(prefix, want.seed);
      expect(back, `${tag}: seed loaded`).not.toBeNull();
      expect(back!.record, `${tag} seed store: record`).toEqual(headless.record);
      expect(back!.record.record_version, `${tag} seed store: record_version`).toBe(c.version);
      expect(canonicalJson(back!.events), `${tag} seed store: events`).toBe(canonicalJson(headless.events));
      expect(canonicalJson(back!.events), `${tag} seed store: events = core headless`).toBe(canonicalJson(hOracle.events));
      expect(back!.record.summary.metrics, `${tag} seed store: metrics = core headless`).toEqual(hOracle.runRecord().summary.metrics);
      if (c.version === '1.1') expect(back!.events.filter((e: any) => e.kind === 'ramp_traversal'), `${tag} seed store: ramp traversals`).toEqual(hOracle.events.filter((e: any) => e.kind === 'ramp_traversal'));
    }
  });
});
