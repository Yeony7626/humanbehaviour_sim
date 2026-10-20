// Interaction layer (architecture node UI "interaction layers"; spec §10 encounter kinds and observer groups):
// (1) where encounters happened in the window — one dot per walk-grid cell and kind, area ∝ count; (2) pairs in an
// encounter at the playhead, joined by a line in the kind's colour; (3) at a snapshot tick, the visiting / chatting
// groups (spec §10) ringed.
import type { EventRecord } from '@behavior-sim/sim-core';
import type { SnapshotMsg } from '../app/session';
import { ENCOUNTER_STYLE, INK } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import type { CellGrid } from './grid';

type Enc = Extract<EventRecord, { kind: 'encounter' }>;
export const ENCOUNTER_KINDS = ['planned', 'chance', 'copresence'] as const;

export function encountersIn(events: readonly EventRecord[], levelId: string, t0: number, t1: number, kinds: readonly string[] = ENCOUNTER_KINDS): Enc[] {
  return events.filter((e): e is Enc => e.kind === 'encounter' && e.level === levelId && kinds.includes(e.encounter) && e.t1 >= t0 && e.t0 <= t1);
}

export function drawEncounterSpots(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, encs: readonly Enc[]) {
  const by = new Map<string, { kind: string; cell: number; n: number }>();
  for (const e of encs) {
    if (e.cell < 0) continue;
    const k = `${e.encounter}:${e.cell}`;
    const b = by.get(k) ?? { kind: e.encounter, cell: e.cell, n: 0 };
    b.n++; by.set(k, b);
  }
  // copresence first (most numerous), chance and planned on top
  const order = (k: string) => ENCOUNTER_KINDS.indexOf(k as never);
  for (const b of [...by.values()].sort((x, y) => order(y.kind) - order(x.kind))) {
    const x = g.x0 + ((b.cell % g.cols) + 0.5) * g.cell, y = g.y0 + (Math.floor(b.cell / g.cols) + 0.5) * g.cell;
    const [px, py] = toScreen(v, x, y), r = 3 + 2.5 * Math.sqrt(b.n);
    // Ring outlines in the neutral encounter style (R3-FIX6b), never a people-state fill.
    const st = ENCOUNTER_STYLE[b.kind] ?? ENCOUNTER_STYLE.candidate;
    ctx.beginPath(); ctx.arc(px, py, r, 0, 2 * Math.PI);
    ctx.globalAlpha = st.alpha; ctx.setLineDash(st.dash); ctx.lineWidth = Math.max(1.25, st.width * 0.7); ctx.strokeStyle = st.ink; ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
}

/** Lines between the two actors of every encounter running at t (positions from the frame on screen). */
export function drawLivePairs(ctx: CanvasRenderingContext2D, v: View, frame: ArrayLike<number>, levelIndex: number, encs: readonly Enc[], t: number) {
  ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  for (const e of encs) {
    if (!(e.t0 <= t && t <= e.t1)) continue;
    const oa = 2 + 6 * e.a, ob = 2 + 6 * e.b;
    if (!(frame[oa + 5] > 0 && frame[ob + 5] > 0) || frame[oa + 2] !== levelIndex || frame[ob + 2] !== levelIndex) continue;
    const [ax, ay] = toScreen(v, frame[oa], frame[oa + 1]), [bx, by] = toScreen(v, frame[ob], frame[ob + 1]);
    // co-presence is the most common kind (every pair within 1.5 m): thin, so planned / chance pairs stand out
    const st = ENCOUNTER_STYLE[e.encounter] ?? ENCOUNTER_STYLE.candidate;
    ctx.globalAlpha = st.alpha; ctx.lineWidth = st.width; ctx.setLineDash(st.dash);
    ctx.strokeStyle = st.ink; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  ctx.lineCap = 'butt';
}

/** Rings around visiting / chatting group members when the playhead is on a snapshot tick. */
export function drawGroups(ctx: CanvasRenderingContext2D, v: View, frame: ArrayLike<number>, levelIndex: number, snap: SnapshotMsg | undefined, t: number) {
  if (!snap || Math.abs(snap.t_s - t) > 0.26) return;
  ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
  for (const [name, groups, dash] of [['visiting', snap.visiting ?? [], [4, 3]], ['chatting', snap.chatting ?? [], []]] as const) {
    for (const g of groups) {
      const pts = g.map((id) => 2 + 6 * id).filter((o) => frame[o + 5] > 0 && frame[o + 2] === levelIndex).map((o) => toScreen(v, frame[o], frame[o + 1]));
      if (!pts.length) continue;
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const r = 14 + Math.max(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy)));
      ctx.setLineDash([...dash]); ctx.lineWidth = 1.5; ctx.strokeStyle = INK.secondary;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = INK.secondary; ctx.fillText(name, cx + r * 0.72, cy - r * 0.72);
    }
  }
}
