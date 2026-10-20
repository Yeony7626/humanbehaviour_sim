// Plan-canvas interaction (P6 visual review round 2, R2F1): click vs drag, hit testing and what a click does. Pure (no
// DOM), so the click threshold and the dispatch are unit-tested in Node; `attachPlanPointer` (view/pointer.ts) wires it
// to a canvas for the plan views and the A|B flow panes.
import type { Hit } from '../layers/design';

/** A pointerup within this distance of its pointerdown is a click, not a pan [CSS px]. */
export const CLICK_TOL_PX = 4;

export function isClick(down: readonly [number, number], up: readonly [number, number], tol = CLICK_TOL_PX): boolean {
  return Math.hypot(up[0] - down[0], up[1] - down[1]) <= tol;
}

/** The hit under (x, y): the nearest one whose radius covers the point; on a tie the later-drawn (topmost) one. */
export function hitAt(hits: readonly Hit[], x: number, y: number): Hit | null {
  let best: Hit | null = null, bd = Infinity;
  for (const h of hits) {
    // A box hit (callout boxes) covers its rectangle; inside it counts as the distance to its centre, capped at its r.
    const inBox = !!h.box && x >= h.box[0] && x <= h.box[2] && y >= h.box[1] && y <= h.box[3];
    const d = inBox ? Math.min(h.r, Math.hypot(h.x - x, h.y - y)) : h.box ? Infinity : Math.hypot(h.x - x, h.y - y);
    if (d <= h.r && d <= bd) { best = h; bd = d; }
  }
  return best;
}

/** What a click on the plan does. */
export type PlanAction =
  | { type: 'pick'; id: string }
  | { type: 'toggleCluster'; key: string }
  | { type: 'popover'; title: string; lines: string[]; x: number; y: number }
  | { type: 'core'; key: string; title: string; lines: string[]; x: number; y: number }
  | { type: 'none' };

/** Room under the cursor, as the popover shows it. */
export interface RoomInfo { title: string; lines: string[] }

/**
 * Dispatch: a pin picks its finding (the card is selected and the plan frames it); a "+N" chip toggles its fan-out; a
 * door callout or a Q2 element circle opens a popover with its numbers; else the room under the cursor opens one with
 * its name, area, peak occupancy and capacity; empty floor does nothing.
 */
export function dispatchClick(hit: Hit | null, room: RoomInfo | null, x: number, y: number): PlanAction {
  if (hit?.kind === 'pin' && hit.ids?.length) return { type: 'pick', id: hit.ids[0] };
  if (hit?.kind === 'cluster' && hit.key) return { type: 'toggleCluster', key: hit.key };
  // A Q1 core callout box (R3-FIX1e): highlight that core's catchment and open its row.
  if (hit?.kind === 'core' && hit.key) { const lines = hit.lines ?? [hit.text]; return { type: 'core', key: hit.key, title: lines[0], lines: lines.slice(1), x: hit.x, y: hit.y }; }
  if (hit && (hit.kind === 'door' || hit.kind === 'element')) {
    const lines = hit.lines ?? hit.text.split(' · ');
    return { type: 'popover', title: lines[0], lines: lines.slice(1), x: hit.x, y: hit.y };
  }
  if (room) return { type: 'popover', title: room.title, lines: room.lines, x, y };
  return { type: 'none' };
}
