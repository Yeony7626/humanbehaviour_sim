// Gaze sample store (spec §11.2 "Tier 1 — re-gaze on the recorded walks"; owner 2026-10-20, elements): the per-tick
// `gazeSamples(sim)` lists of one run, in their order, every field at full precision (Float64; not the Float32 frames),
// hold-encoded (an actor's record is written only when a field differs bitwise from its previous record — seated actors
// repeat for hours), plus the `door_crossing` and elevator `queue` records the gaze pass consumes. `decodeSampleStore`
// returns exactly the lists and records that were written. Re-gaze = `createGaze(variant plan, config)` fed the decoded
// records (store order), then every tick in order (§5: no trigger fires before its record is emitted).
//
// Layout (little-endian): "BSGS" · u32 header byte length · header (UTF-8 JSON) · u32 tick count · ticks · u32 event
// byte length · events (UTF-8 JSON array). Tick: f64 t_s · u32 n · u8 same-ids flag · [n × u32 id unless same] ·
// changed bitmap (⌈n / 8⌉ bytes) · one record per changed sample. Record: u8 state · u16 role index · u16 level index ·
// u8 field flags (1 lead_xy, 2 remaining_m, 4 speed_mps, 8 lift_wait true) · f64 x, y, heading_rad · [f64 lead x, lead y] ·
// [f64 remaining_m] · [f64 speed_mps].
import type { EventRecord } from '../record/events';
import type { GazeSample } from './gaze';

export const STORE_VERSION = '1.0';

/** Store header (§11.2): `roles` maps the stored role index, `levels` the stored level index to the sample's level id. */
export interface SampleStoreHeader {
  store_version: string; run_id: string; plan_hash: string; walk_hash: string; config_hash: string;
  seed: number; build_hash: string; sample_s: number; roles: string[]; levels: string[];
}
/** The header a caller states; `levels` (and roles missing from `roles`) are filled from the samples. */
export type SampleStoreHeaderIn = Omit<SampleStoreHeader, 'levels' | 'roles'> & { roles?: string[]; levels?: string[] };
export interface SampleTick { t_s: number; samples: GazeSample[] }
export interface SampleStore { header: SampleStoreHeader; ticks: SampleTick[]; events: EventRecord[] }

/** The records the gaze pass consumes (§11.1): door crossings and queue records (it keeps the lift ones). */
export const storedEvent = (e: EventRecord) => e.kind === 'door_crossing' || e.kind === 'queue';

const F_LEAD = 1, F_REM = 2, F_SPEED = 4, F_LIFT = 8;
const MAGIC = [0x42, 0x53, 0x47, 0x53]; // "BSGS"

/** Growable little-endian byte writer. */
class Bytes {
  buf = new Uint8Array(1 << 16);
  view = new DataView(this.buf.buffer);
  n = 0;
  private room(k: number) {
    if (this.n + k <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + k) size *= 2;
    const b = new Uint8Array(size);
    b.set(this.buf.subarray(0, this.n));
    this.buf = b; this.view = new DataView(b.buffer);
  }
  u8(v: number) { this.room(1); this.buf[this.n++] = v; }
  u16(v: number) { this.room(2); this.view.setUint16(this.n, v, true); this.n += 2; }
  u32(v: number) { this.room(4); this.view.setUint32(this.n, v, true); this.n += 4; }
  f64(v: number) { this.room(8); this.view.setFloat64(this.n, v, true); this.n += 8; }
  bytes(b: Uint8Array) { this.room(b.length); this.buf.set(b, this.n); this.n += b.length; }
  /** Reserve k zero bytes, returning their offset. */
  reserve(k: number) { this.room(k); const at = this.n; this.buf.fill(0, at, at + k); this.n += k; return at; }
  done() { return this.buf.slice(0, this.n); }
}

/** Same record, bitwise (Object.is per number: −0 ≠ 0, NaN = NaN). */
function same(a: GazeSample, b: GazeSample): boolean {
  if (!Object.is(a.x, b.x) || !Object.is(a.y, b.y) || !Object.is(a.heading_rad, b.heading_rad) || a.state !== b.state || a.level !== b.level || a.role !== b.role) return false;
  if (('speed_mps' in a) !== ('speed_mps' in b) || !Object.is(a.speed_mps, b.speed_mps)) return false;
  if (('remaining_m' in a) !== ('remaining_m' in b) || !Object.is(a.remaining_m, b.remaining_m)) return false;
  if (('lift_wait' in a) !== ('lift_wait' in b) || a.lift_wait !== b.lift_wait) return false;
  if (('lead_xy' in a) !== ('lead_xy' in b)) return false;
  if (a.lead_xy || b.lead_xy) {
    if (!a.lead_xy || !b.lead_xy || !Object.is(a.lead_xy[0], b.lead_xy[0]) || !Object.is(a.lead_xy[1], b.lead_xy[1])) return false;
  }
  return true;
}

/**
 * A streaming store writer (the sim worker feeds it at every gaze tick, so the run's samples are never held as objects).
 * `tick` copies what it needs; `event` keeps only the records the pass consumes.
 */
export function createSampleStoreWriter(header: SampleStoreHeaderIn) {
  const roles = [...(header.roles ?? [])], levels = [...(header.levels ?? [])];
  const roleIx = new Map(roles.map((r, i) => [r, i])), levelIx = new Map(levels.map((l, i) => [l, i]));
  const index = (m: Map<string, number>, list: string[], v: string) => { let i = m.get(v); if (i === undefined) { i = list.length; list.push(v); m.set(v, i); } return i; };
  const body = new Bytes(), events: EventRecord[] = [];
  const prev = new Map<number, GazeSample>();
  let ticks = 0, lastIds: number[] = [];
  return {
    tick(t_s: number, samples: readonly GazeSample[]) {
      ticks++;
      body.f64(t_s);
      body.u32(samples.length);
      const sameIds = samples.length === lastIds.length && samples.every((s, i) => s.id === lastIds[i]);
      body.u8(sameIds ? 1 : 0);
      if (!sameIds) { lastIds = samples.map((s) => s.id); for (const id of lastIds) body.u32(id); }
      const bm = body.reserve(Math.ceil(samples.length / 8));
      samples.forEach((s, i) => {
        const p = prev.get(s.id);
        if (p && same(p, s)) return;
        body.buf[bm + (i >> 3)] |= 1 << (i & 7);
        const flags = (s.lead_xy ? F_LEAD : 0) | ('remaining_m' in s && s.remaining_m !== undefined ? F_REM : 0) | ('speed_mps' in s && s.speed_mps !== undefined ? F_SPEED : 0) | (s.lift_wait === true ? F_LIFT : 0);
        body.u8(s.state); body.u16(index(roleIx, roles, s.role)); body.u16(index(levelIx, levels, s.level)); body.u8(flags);
        body.f64(s.x); body.f64(s.y); body.f64(s.heading_rad);
        if (s.lead_xy) { body.f64(s.lead_xy[0]); body.f64(s.lead_xy[1]); }
        if (flags & F_REM) body.f64(s.remaining_m!);
        if (flags & F_SPEED) body.f64(s.speed_mps!);
        prev.set(s.id, s.lead_xy ? { ...s, lead_xy: [s.lead_xy[0], s.lead_xy[1]] } : { ...s });
      });
    },
    event(e: EventRecord) { if (storedEvent(e)) events.push(structuredClone(e)); },
    /** Bytes so far (the store is complete once the run is done). */
    finish(): Uint8Array {
      const enc = new TextEncoder();
      const h: SampleStoreHeader = { ...header, store_version: header.store_version ?? STORE_VERSION, roles, levels };
      const hb = enc.encode(JSON.stringify(h)), eb = enc.encode(JSON.stringify(events));
      const out = new Bytes();
      for (const m of MAGIC) out.u8(m);
      out.u32(hb.length); out.bytes(hb);
      out.u32(ticks); out.bytes(body.buf.subarray(0, body.n));
      out.u32(eb.length); out.bytes(eb);
      return out.done();
    },
    /** Bytes held so far (the UI caps stores at WHATIF_STORE_MB). */
    get size() { return body.n; },
  };
}
export type SampleStoreWriter = ReturnType<typeof createSampleStoreWriter>;

/** Encode a whole store (§6): the tick lists in order, the consumed records (others are dropped), the header. */
export function encodeSampleStore(ticks: readonly SampleTick[], events: readonly EventRecord[], header: SampleStoreHeaderIn): Uint8Array {
  const w = createSampleStoreWriter(header);
  for (const e of events) w.event(e);
  for (const t of ticks) w.tick(t.t_s, t.samples);
  return w.finish();
}

/** Decode a store: exactly the per-tick lists and records written (fields absent at encode stay absent). */
export function decodeSampleStore(buf: Uint8Array): SampleStore {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), dec = new TextDecoder();
  let p = 0;
  for (const m of MAGIC) if (buf[p++] !== m) throw new Error('not a gaze sample store');
  const u8 = () => buf[p++];
  const u16 = () => { const v = view.getUint16(p, true); p += 2; return v; };
  const u32 = () => { const v = view.getUint32(p, true); p += 4; return v; };
  const f64 = () => { const v = view.getFloat64(p, true); p += 8; return v; };
  const hl = u32();
  const header = JSON.parse(dec.decode(buf.subarray(p, p + hl))) as SampleStoreHeader;
  p += hl;
  if (header.store_version !== STORE_VERSION) throw new Error(`gaze sample store version ${header.store_version} (expected ${STORE_VERSION})`);
  const nT = u32(), ticks: SampleTick[] = [], prev = new Map<number, GazeSample>();
  let ids: number[] = [];
  for (let k = 0; k < nT; k++) {
    const t_s = f64(), n = u32(), sameIds = u8() === 1;
    if (!sameIds) { ids = new Array(n); for (let i = 0; i < n; i++) ids[i] = u32(); }
    const bm = p;
    p += Math.ceil(n / 8);
    const samples: GazeSample[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const id = ids[i];
      if (buf[bm + (i >> 3)] & (1 << (i & 7))) {
        const state = u8(), role = header.roles[u16()] as GazeSample['role'], level = header.levels[u16()], flags = u8();
        const s: GazeSample = { id, x: f64(), y: f64(), level, heading_rad: 0, state, role };
        s.heading_rad = f64();
        if (flags & F_LEAD) { const lx = f64(), ly = f64(); s.lead_xy = [lx, ly]; }
        if (flags & F_REM) s.remaining_m = f64();
        if (flags & F_SPEED) s.speed_mps = f64();
        if (flags & F_LIFT) s.lift_wait = true;
        prev.set(id, s);
        samples[i] = s;
      } else {
        const q = prev.get(id);
        if (!q) throw new Error(`gaze sample store: tick ${k} holds actor ${id} with no earlier record`);
        samples[i] = { ...q, ...(q.lead_xy ? { lead_xy: [q.lead_xy[0], q.lead_xy[1]] as [number, number] } : {}) };
      }
    }
    ticks.push({ t_s, samples });
  }
  const el = u32();
  const events = JSON.parse(dec.decode(buf.subarray(p, p + el))) as EventRecord[];
  return { header, ticks, events };
}
