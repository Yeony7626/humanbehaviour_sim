// Plan view transform (spec §1.1: metres, Rhino world XY, y up). Canvas CSS px from the canvas top-left:
// ((x − ox) × scale, (oy − y) × scale) — the render-gate contract (`/?test=1&level=&scale=&origin=ox,oy`).
import type { Plan } from '@behavior-sim/sim-core';
import { contextOutlines } from './contextRegistry';

export interface View { scale: number; ox: number; oy: number }

export const toScreen = (v: View, x: number, y: number): [number, number] => [(x - v.ox) * v.scale, (v.oy - y) * v.scale];
export const toWorld = (v: View, px: number, py: number): [number, number] => [px / v.scale + v.ox, v.oy - py / v.scale];

export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Bounding box of one level's rooms (metres), with its residential-context outlines (spec §11.8 W11: drawn, so fitted). */
export function levelBox(plan: Plan, levelId: string | readonly string[]): Box {
  const ids = typeof levelId === 'string' ? [levelId] : levelId;
  const pts = plan.rooms.filter((r) => ids.includes(r.level)).flatMap((r) => r.polygon).concat(contextOutlines(plan, ids).flat());
  if (!pts.length) return { x0: 0, y0: 0, x1: 1, y1: 1 };
  return { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) };
}

/** View that fits a box into w × h CSS px with a margin in metres. */
export function fitView(b: Box, w: number, h: number, margin_m = 1): View {
  const bw = b.x1 - b.x0 + 2 * margin_m, bh = b.y1 - b.y0 + 2 * margin_m;
  const scale = Math.max(1, Math.min(w / bw, h / bh));
  // Centre the box.
  const ox = b.x0 - margin_m - (w / scale - bw) / 2, oy = b.y1 + margin_m + (h / scale - bh) / 2;
  return { scale, ox, oy };
}

/** Parse the test URL view (`level`, `scale`, `origin=ox,oy`); null when absent or malformed. */
export function viewFromUrl(search: string): { level: string; view: View } | null {
  const q = new URLSearchParams(search);
  const level = q.get('level'), scale = Number(q.get('scale')), origin = (q.get('origin') ?? '').split(',').map(Number);
  if (!level || !(scale > 0) || origin.length !== 2 || origin.some((n) => !Number.isFinite(n))) return null;
  return { level, view: { scale, ox: origin[0], oy: origin[1] } };
}
