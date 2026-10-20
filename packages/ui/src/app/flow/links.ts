// One definition of "the busiest link" for every Flow readout (P6 visual review round 3, R3-FIX4b): the cell × heading
// with the most people in the window drawn now. The readout, the scale stamp, the peak-vs-day caption and the toggle
// chip all use it, and name it by the corridor, door or edge it lies on, not by the room the 2 m cell centre falls in.
import { SECTORS, type Plan, type Pt } from '@behavior-sim/sim-core';
import { doorGeom } from '../../layers/movement';
import { displayName } from '../names';
import type { FlowView } from './model';

export interface Link { n: number; level: string; li: number; j: number; p: Pt }

/** The busiest link (cell × heading sector) of a view, or null when nothing moved. */
export function busiestLink(v: FlowView | null | undefined): Link | null {
  if (!v) return null;
  let best: Link | null = null;
  v.levels.forEach((L, li) => {
    for (let j = 0; j < L.counts.length; j++) {
      const n = L.counts[j];
      if (!(n > 0) || (best && n <= best.n)) continue;
      const cell = Math.floor(j / SECTORS), tot = L.tot[j];
      const p: Pt = tot > 0 ? [L.pos[j * 2] / tot, L.pos[j * 2 + 1] / tot] : [L.x0 + ((cell % L.cols) + 0.5) * L.cell, L.y0 + (Math.floor(cell / L.cols) + 0.5) * L.cell];
      best = { n, level: L.id, li, j, p };
    }
  });
  return best;
}

/** The same link's count in another view of the same grid (peak link → its day mean). */
export const linkIn = (v: FlowView | null | undefined, l: Link | null): number => (v && l ? Number(v.levels[l.li]?.counts[l.j] ?? NaN) : NaN);

/** Largest door arrow (one direction) of a view: [count, door id, 'in' | 'out' of the named room]. */
export function busiestDoor(plan: Plan | null, v: FlowView | null | undefined): { n: number; id: string; dir: 'in' | 'out' } | null {
  if (!v) return null;
  const geo = plan ? doorGeom(plan) : null;
  let best: { n: number; id: string; dir: 'in' | 'out' } | null = null;
  for (const [id, d] of v.doors) {
    const namedIsB = geo?.get(id)?.namedIsB ?? true;
    for (const [n, dir] of [[namedIsB ? d.ab.mean : d.ba.mean, 'in'], [namedIsB ? d.ba.mean : d.ab.mean, 'out']] as const) if (n > (best?.n ?? 0)) best = { n, id, dir };
  }
  return best;
}

/** Thickest mark drawn in a view: the larger of its busiest link and its busiest door arrow (one width scale). */
export const thickestDrawn = (plan: Plan | null, v: FlowView | null | undefined) => Math.max(busiestLink(v)?.n ?? 0, busiestDoor(plan, v)?.n ?? 0);

const inPoly = (p: readonly (readonly [number, number])[], [x, y]: Pt) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};

/** Where a link lies, in plan words: "corridor outside Men's Room door D-20", "Coffee Bar by door D-07", "corridor
 *  (Corridor East)"; the nearest door within 2.5 m names it, else the room. */
export function linkName(plan: Plan, level: string, p: Pt): string {
  const geo = doorGeom(plan);
  let door: { d: number; code: string; name: string; open: boolean } | null = null;
  for (const d of plan.doors) {
    if (d.level !== level) continue;
    const g = geo.get(d.id);
    if (!g) continue;
    const dd = Math.hypot(g.m[0] - p[0], g.m[1] - p[1]);
    if (dd < 2.5 && (!door || dd < door.d)) door = { d: dd, code: g.code, name: g.name, open: g.open };
  }
  const room = plan.rooms.find((r) => r.level === level && inPoly(r.polygon, p));
  const tag = plural(plan.levels.length) ? ` (${level})` : '';
  if (door) {
    const what = door.open ? `open edge ${door.code} of ${door.name}` : `${door.name} door ${door.code}`;
    if (room?.is_circulation || !room) return `corridor outside ${what}${tag}`;
    return door.name === displayName(room) ? `${displayName(room)} at its door ${door.code}${tag}` : `${displayName(room)} by ${what}${tag}`;
  }
  if (room) return room.is_circulation ? `corridor (${displayName(room)})${tag}` : `${displayName(room)}${tag}`;
  return `${level} (outside the rooms)`;
}
const plural = (n: number) => n > 1;

/** What sets a scale top (R3-FIX4a): "door D-17 out" or "corridor outside …"; the top value. */
export function scaleSource(plan: Plan | null, v: FlowView | null | undefined): { n: number; text: string } {
  const l = busiestLink(v), d = busiestDoor(plan, v);
  if (d && (!l || d.n >= l.n)) {
    const g = plan ? doorGeom(plan).get(d.id) : undefined;
    return { n: d.n, text: `door ${g?.code ?? d.id} ${d.dir}` };
  }
  if (l) return { n: l.n, text: `line: ${plan ? linkName(plan, l.level, l.p) : l.level}` };
  return { n: 0, text: '' };
}
