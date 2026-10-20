// Plan-canvas interaction (P6 visual review round 2, R2F1): click vs drag, hit testing and what a click does. Pure (no
// DOM), so the click threshold and the dispatch are unit-tested in Node; `attachPlanPointer` (view/pointer.ts) wires it
// to a canvas for the plan views and the A|B flow panes.
// Round 5 (R5-FIX3): every drawn data mark is a hit (desk dots, Q4 squares, flow-line segments, Q2 gutter callouts) and
// wins over the room under it; a "+N" chip only toggles its fan-out.
import type { Hit } from '../layers/design';

/** A pointerup within this distance of its pointerdown is a click, not a pan [CSS px]. */
export const CLICK_TOL_PX = 4;

export function isClick(down: readonly [number, number], up: readonly [number, number], tol = CLICK_TOL_PX): boolean {
  return Math.hypot(up[0] - down[0], up[1] - down[1]) <= tol;
}

/** Distance from (x, y) to the segment a → b. */
export function segDist(s: readonly [number, number, number, number], x: number, y: number): number {
  const [ax, ay, bx, by] = s, dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const u = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
  return Math.hypot(x - ax - u * dx, y - ay - u * dy);
}

/** Hit priority on a tie (R5-FIX3): pins and chips over callouts over data marks; data marks over the room fallback. */
const RANK: Record<string, number> = { pin: 4, cluster: 4, core: 3, door: 3, element: 3, mark: 1 };

/** The hit under (x, y): the nearest one whose area covers the point (a box: inside it; a segment: within r of it; else
 *  the circle x, y, r); on a tie the higher kind, then the later-drawn (topmost) one. */
export function hitAt(hits: readonly Hit[], x: number, y: number): Hit | null {
  let best: Hit | null = null, bd = Infinity, br = -1;
  for (const h of hits) {
    // A box hit (callout boxes, Q4 squares) covers its rectangle; inside it counts as the distance to its centre, capped
    // at its r. A segment hit (a flow-line leg) covers the band within r of the segment.
    const inBox = !!h.box && x >= h.box[0] && x <= h.box[2] && y >= h.box[1] && y <= h.box[3];
    const d = h.seg ? segDist(h.seg, x, y) : inBox ? Math.min(h.r, Math.hypot(h.x - x, h.y - y)) : h.box ? Infinity : Math.hypot(h.x - x, h.y - y);
    if (d > h.r) continue;
    const rk = RANK[h.kind ?? ''] ?? 2;
    // A higher kind wins when both cover the point (a pin over the desk dot under it); within a kind the nearest.
    if (rk > br || (rk === br && d <= bd)) { best = h; bd = d; br = rk; }
  }
  return best;
}

/** What a click on the plan does. */
export type PlanAction =
  | { type: 'pick'; id: string }
  | { type: 'toggleCluster'; key: string }
  | { type: 'popover'; title: string; lines: string[]; x: number; y: number; /** Ring this screen point while open (R5-FIX3). */ halo?: [number, number] }
  | { type: 'core'; key: string; title: string; lines: string[]; x: number; y: number }
  | { type: 'none' };

/** Room under the cursor, as the popover shows it. */
export interface RoomInfo { title: string; lines: string[] }

/**
 * Dispatch: a pin picks its finding (the card is selected and the plan frames it); a "+N" chip toggles its fan-out and
 * nothing else (R5-FIX3); a door callout, a Q2 element circle or gutter box, or a drawn data mark (desk dot, Q4 square,
 * flow line) opens a popover with its own numbers; else the room under the cursor opens one with its name, area, peak
 * occupancy and capacity; empty floor does nothing.
 */
export function dispatchClick(hit: Hit | null, room: RoomInfo | null, x: number, y: number): PlanAction {
  if (hit?.kind === 'pin' && hit.ids?.length) return { type: 'pick', id: hit.ids[0] };
  if (hit?.kind === 'cluster') return hit.key ? { type: 'toggleCluster', key: hit.key } : { type: 'none' };
  // A Q1 core callout box (R3-FIX1e): highlight that core's catchment and open its row.
  if (hit?.kind === 'core' && hit.key) { const lines = hit.lines ?? [hit.text]; return { type: 'core', key: hit.key, title: lines[0], lines: lines.slice(1), x: hit.x, y: hit.y }; }
  if (hit && (hit.kind === 'door' || hit.kind === 'element' || hit.kind === 'mark')) {
    const lines = hit.lines ?? hit.text.split(' · ');
    // A data mark's popover opens where it was clicked (a long flow line); a gutter box's at its circle, ringed.
    const at: [number, number] = hit.halo ?? (hit.kind === 'mark' ? [x, y] : [hit.x, hit.y]);
    return { type: 'popover', title: lines[0], lines: lines.slice(1), x: at[0], y: at[1], ...(hit.halo ? { halo: hit.halo } : {}) };
  }
  if (room) return { type: 'popover', title: room.title, lines: room.lines, x, y };
  return { type: 'none' };
}
