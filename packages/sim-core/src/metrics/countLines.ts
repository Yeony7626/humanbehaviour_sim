// Counting lines (spec §11 "Counting lines", §1.2 `count_lines[]`, §3 `done.count_lines`; owner 2026-10-22, D1–D10, step 1).
// Read-only: computed only from what a run already records, so no log byte changes; no stream, no clock.
// *Threshold lines* (every passable threshold, under its own id): from the `door_crossing` records — + = dir "ab", − = "ba".
// *Drawn lines* (`count_lines[]`): from the recorded frames (§3.1, every record tick). For each actor and each pair of
// consecutive recorded frames in which it is active (x not NaN) on the line's level in both: side(p) = L if
// cross(q₂ − q₁, p − q₁) > 0, else R (a point on the line counts as R). A crossing is a side change whose chord meets the
// closed segment [q₁, q₂]; L → R is +, R → L is −. An actor that changes level or becomes inactive between the two frames
// is not counted. Bins of 60 s from run start; a record bins by its t, a chord by the later frame's t.
import { segLength } from '../geom';
import type { Plan } from '../plan/schema';
import type { EventRecord } from '../record/events';
import { isPassable } from '../plan/thresholds';

export const COUNT_BIN_S = 60;

export interface CountLineResult {
  id: string; level: string; kind: 'threshold' | 'drawn';
  /** Line length [m]: `width_m` for a threshold, the segment length for a drawn line (p/min/m = p/min ÷ length_m). */
  length_m: number;
  bin_s: 60;
  /** Crossings per 60-s bin from run start, by direction. */
  plus: Uint32Array; minus: Uint32Array;
}
export interface CountLineOutput { lines: CountLineResult[] }

export interface CountLines {
  /** One recorded frame (§3.1 layout) at its sim time. */
  observe(t_s: number, frame: Float32Array): void;
  /** Any event record (kinds other than `door_crossing` are ignored). */
  event(rec: EventRecord): void;
  result(): CountLineOutput;
}

interface Acc { id: string; level: string; li: number; kind: 'threshold' | 'drawn'; length_m: number; plus: number[]; minus: number[]; q: [number, number, number, number] }

const bump = (a: number[], b: number) => { while (a.length <= b) a.push(0); a[b]++; };

export function createCountLines(plan: Plan): CountLines {
  const levelIdx = new Map(plan.levels.map((l, i) => [l.id, i]));
  const lines: Acc[] = [];
  const byThreshold = new Map<string, Acc>();
  for (const d of plan.doors) {
    if (!isPassable(d)) continue;
    const s = d.segment;
    const a: Acc = { id: d.id, level: d.level, li: levelIdx.get(d.level) ?? -1, kind: 'threshold', length_m: d.width_m, plus: [], minus: [], q: [s[0][0], s[0][1], s[1][0], s[1][1]] };
    lines.push(a); byThreshold.set(d.id, a);
  }
  const drawn: Acc[] = [];
  for (const c of plan.count_lines ?? []) {
    const s = c.segment;
    const a: Acc = { id: c.id, level: c.level, li: levelIdx.get(c.level) ?? -1, kind: 'drawn', length_m: segLength(s), plus: [], minus: [], q: [s[0][0], s[0][1], s[1][0], s[1][1]] };
    lines.push(a); drawn.push(a);
  }
  // Previous recorded frame per actor: x, y, level index (NaN x = inactive).
  let px: Float64Array | null = null, py: Float64Array | null = null, pl: Float64Array | null = null;

  return {
    observe(t_s, frame) {
      const M = Math.max(0, Math.floor((frame.length - 2) / 6));
      if (!px || px.length !== M) { px = new Float64Array(M).fill(NaN); py = new Float64Array(M); pl = new Float64Array(M); }
      const bin = Math.floor(t_s / COUNT_BIN_S + 1e-9);
      for (let i = 0; i < M; i++) {
        const o = 2 + 6 * i, x = frame[o + 5] === 8 ? NaN : frame[o], y = frame[o + 1], lv = frame[o + 2];
        const x0 = px[i], y0 = py![i], l0 = pl![i];
        if (!Number.isNaN(x) && !Number.isNaN(x0) && lv === l0 && drawn.length) {
          for (const a of drawn) {
            if (a.li !== lv) continue;
            const s = crossing(a.q, x0, y0, x, y);
            if (s > 0) bump(a.plus, bin);
            else if (s < 0) bump(a.minus, bin);
          }
        }
        px[i] = x; py![i] = y; pl![i] = lv;
      }
    },
    event(rec) {
      if (rec.kind !== 'door_crossing') return;
      const a = byThreshold.get(rec.door);
      if (!a) return;
      const bin = Math.floor(rec.t / COUNT_BIN_S + 1e-9);
      bump(rec.dir === 'ab' ? a.plus : a.minus, bin);
    },
    result() {
      return {
        lines: lines.map((a) => {
          const n = Math.max(a.plus.length, a.minus.length);
          const plus = new Uint32Array(n), minus = new Uint32Array(n);
          plus.set(a.plus); minus.set(a.minus);
          return { id: a.id, level: a.level, kind: a.kind, length_m: a.length_m, bin_s: COUNT_BIN_S, plus, minus };
        }),
      };
    },
  };
}

/** +1 for an L → R crossing of the closed segment q, −1 for R → L, 0 otherwise (§11 side rule; on the line = R). */
export function crossing(q: readonly [number, number, number, number], x0: number, y0: number, x1: number, y1: number): number {
  const [ax, ay, bx, by] = q, dx = bx - ax, dy = by - ay;
  const c0 = dx * (y0 - ay) - dy * (x0 - ax), c1 = dx * (y1 - ay) - dy * (x1 - ax);
  const l0 = c0 > 0, l1 = c1 > 0;
  if (l0 === l1) return 0;
  // The chord meets the line at parameter f (one end may lie on it: c = 0); it must meet the closed segment.
  const f = c0 / (c0 - c1);
  const mx = x0 + f * (x1 - x0), my = y0 + f * (y1 - y0);
  const L2 = dx * dx + dy * dy, u = ((mx - ax) * dx + (my - ay) * dy) / L2;
  if (u < -1e-9 || u > 1 + 1e-9) return 0;
  return l0 ? 1 : -1;
}

/** The transferable buffers of a count-line output (§3 `done.count_lines`). */
export function countLineBuffers(out: CountLineOutput): ArrayBuffer[] {
  const bufs: ArrayBuffer[] = [];
  for (const l of out.lines) for (const a of [l.plus, l.minus]) if (a.buffer instanceof ArrayBuffer && !bufs.includes(a.buffer)) bufs.push(a.buffer);
  return bufs;
}
