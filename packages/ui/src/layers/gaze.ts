// Gaze map layers (spec §11.1; owner 2026-10-20: two separate maps, never merged). G: floor look-s per m² (height-
// integrated on the plan) and wall faces as bands, the top-5 signage walls numbered "n · peak lo–hi m". E: desks, offices
// and meeting rooms by passer exposure, café / lounge cells seen from routes, the five most exposed ringed. Wall
// elevations: along × height cells at true scale, the 50 % peak band boxed, reference lines 1.5 / 2.1 / 2.3 m.
// Colours from the theme roles only (gazeHeat, exposure, gazeRef, neutral, selection).
import { gazeFaceElement, type GazeFace, type GazeLevel, type Plan } from '@behavior-sim/sim-core';
import { FONT } from '../charts/core';
import { fmt } from '../charts/format';
import { GAZE_REF, HALO, INK, PLAN, RAMPS, SELECTION, rampAt, rgb } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { drawPlan, drawWalls } from './plan';
import { drawScaleBar } from './design';
import { bandText, ceilingOf, facePerM2, floorPerM2, REF_LINES, signWalls, type ExposureRow } from '../gaze/derive';

/** Colour of a value on a ramp against a shared maximum (0 → transparent). */
export const heat = (ramp: readonly string[], v: number, max: number) => rgb(rampAt(ramp, max > 0 ? Math.sqrt(Math.min(1, v / max)) : 0));

/** Inward unit normal of a face (into its room), from the room polygon's orientation; an element face (`el:{id}:{a|b}:…`)
 *  faces its side: a = left of a → b, b = right (sim-core gazeGeom). */
export function faceNormal(plan: Plan, f: Pick<GazeFace, 'a' | 'b' | 'room'> & { id?: string }): [number, number] {
  if (f.id && gazeFaceElement(f.id) !== null) {
    const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1], L = Math.hypot(dx, dy) || 1;
    return /:a:d+$/.test(f.id) ? [-dy / L, dx / L] : [dy / L, -dx / L];
  }
  const p = plan.rooms.find((r) => r.id === f.room)?.polygon ?? [];
  let area = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; area += x1 * y2 - x2 * y1; }
  const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1], L = Math.hypot(dx, dy) || 1;
  return area > 0 ? [-dy / L, dx / L] : [dy / L, -dx / L];
}

function badge(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, ring: string) {
  ctx.font = `700 12px ${FONT}`;
  const w = ctx.measureText(text).width + 12, h = 18;
  ctx.fillStyle = HALO; ctx.strokeStyle = ring; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 9); ctx.fill(); ctx.stroke();
  ctx.fillStyle = INK.primary; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 0.5);
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
}

type Rect = [number, number, number, number];
const hit = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/**
 * A badge near an anchor that keeps clear of the badges already placed: tried at growing distances along the preferred
 * direction, then turned ±45° and ±90°; a leader line joins it to the anchor when it moved away (legibility, A).
 */
function placeBadge(ctx: CanvasRenderingContext2D, placed: Rect[], ax: number, ay: number, dx: number, dy: number, base: number, text: string, ring: string) {
  ctx.font = `700 12px ${FONT}`;
  const w = ctx.measureText(text).width + 12, h = 18;
  const L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  let best: [number, number] | null = null;
  outer: for (const d of [base, base + 22, base + 44, base + 66, base + 88]) for (const turn of [0, 45, -45, 90, -90, 135, -135]) {
    const a = (turn * Math.PI) / 180, vx = ux * Math.cos(a) - uy * Math.sin(a), vy = ux * Math.sin(a) + uy * Math.cos(a);
    const x = ax + vx * d, y = ay + vy * d, r: Rect = [x - w / 2 - 2, y - h / 2 - 2, x + w / 2 + 2, y + h / 2 + 2];
    if (!placed.some((p) => hit(p, r))) { best = [x, y]; break outer; }
  }
  const [x, y] = best ?? [ax + ux * base, ay + uy * base];
  placed.push([x - w / 2 - 2, y - h / 2 - 2, x + w / 2 + 2, y + h / 2 + 2]);
  if (Math.hypot(x - ax, y - ay) > base + 4) { ctx.strokeStyle = ring; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(x, y); ctx.stroke(); }
  badge(ctx, x, y, text, ring);
}

export interface GScale { floorMax: number; wallMax: number }

/** G map of one level: floor heat, wall bands (all viewers), top-5 signage walls (movers). */
export function drawGazeG(ctx: CanvasRenderingContext2D, v: View, width: number, height: number, plan: Plan, l: GazeLevel, sc: GScale, opts: { selected?: number | null; /** Another member level of a split floor drawn over the first: no background, no scale bar. */ overlay?: boolean } = {}) {
  if (!opts.overlay) { ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, width, height); }
  drawPlan(ctx, v, plan, l.id, { labels: false, targets: false, conventions: true });
  const f = l.G.floor, vals = floorPerM2(l), c = f.cell_m * v.scale;
  for (let r = 0; r < f.rows; r++) for (let k = 0; k < f.cols; k++) {
    const val = vals[r * f.cols + k];
    if (!(val > 0)) continue;
    const [x, y] = toScreen(v, f.x0 + k * f.cell_m, f.y0 + (r + 1) * f.cell_m);
    ctx.fillStyle = heat(RAMPS.gaze, val, sc.floorMax);
    ctx.fillRect(x, y, c + 0.5, c + 0.5);
  }
  drawWalls(ctx, v, plan, l.id, { labels: false, targets: false, conventions: true });
  // Wall bands: each face a 5 px strip just inside its room, coloured by its look-s per m² of wall.
  const bw = Math.max(3, Math.min(7, 0.25 * v.scale));
  ctx.lineCap = 'butt';
  for (const face of l.G.faces) {
    const val = facePerM2(l, face, 'all', plan);
    if (!(val > 0)) continue;
    const [nx, ny] = faceNormal(plan, face), off = bw / 2 + 1;
    const [ax, ay] = toScreen(v, face.a[0], face.a[1]), [bx, by] = toScreen(v, face.b[0], face.b[1]);
    ctx.strokeStyle = heat(RAMPS.gaze, val, sc.wallMax); ctx.lineWidth = bw;
    ctx.beginPath(); ctx.moveTo(ax + nx * off, ay - ny * off); ctx.lineTo(bx + nx * off, by - ny * off); ctx.stroke();
  }
  // Top-5 signage walls (badges kept clear of each other).
  const placed: Rect[] = [], walls = signWalls(l, plan), off = bw + 3;
  const ringOf = (rank: number) => (opts.selected === rank ? SELECTION : INK.primary);
  // All wall outlines first, then the badges, so no outline runs through a badge.
  for (const s of walls) {
    const [nx, ny] = faceNormal(plan, s.face);
    const [ax, ay] = toScreen(v, s.face.a[0], s.face.a[1]), [bx, by] = toScreen(v, s.face.b[0], s.face.b[1]);
    ctx.strokeStyle = ringOf(s.rank); ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(ax + nx * off, ay - ny * off); ctx.lineTo(bx + nx * off, by - ny * off); ctx.stroke();
  }
  for (const s of walls) {
    const [nx, ny] = faceNormal(plan, s.face), [mx, my] = toScreen(v, s.mid[0], s.mid[1]);
    placeBadge(ctx, placed, mx + nx * off, my - ny * off, nx, -ny, 22, `${s.rank} · peak ${bandText(s.band)}`, ringOf(s.rank));
  }
  if (!opts.overlay) drawScaleBar(ctx, v, width, height);
}

export interface EScale { max: number }

/** E map of one level: desks as dots, cellular / meeting rooms filled by their mean, café / lounge cells, top-5 ringed. */
export function drawGazeE(ctx: CanvasRenderingContext2D, v: View, width: number, height: number, plan: Plan, l: GazeLevel, rows: readonly ExposureRow[], zones: readonly { room: string; x: number; y: number; inView: number }[], sc: EScale, zoneMax: number, cell_m: number, overlay = false) {
  if (!overlay) { ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, width, height); }
  drawPlan(ctx, v, plan, l.id, { labels: false, targets: false, conventions: true });
  for (const r of rows) {
    if (r.kind === 'desk') continue;
    const room = plan.rooms.find((x) => x.id === r.id);
    if (!room) continue;
    ctx.beginPath();
    room.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.globalAlpha = 0.85; ctx.fillStyle = heat(RAMPS.exposure, r.passersInView, sc.max); ctx.fill(); ctx.globalAlpha = 1;
  }
  const zc = cell_m * v.scale;
  for (const z of zones) {
    if (!(z.inView > 0)) continue;
    const [x, y] = toScreen(v, z.x - cell_m / 2, z.y + cell_m / 2);
    ctx.fillStyle = heat(RAMPS.exposure, z.inView, zoneMax); ctx.fillRect(x, y, zc + 0.5, zc + 0.5);
  }
  drawWalls(ctx, v, plan, l.id, { labels: false, targets: false, conventions: true });
  const rad = Math.max(3, Math.min(7, 0.3 * v.scale));
  for (const r of rows) {
    if (r.kind !== 'desk' || l.id !== plan.targets.find((t) => t.id === r.id)?.level) continue;
    const [x, y] = toScreen(v, r.point[0], r.point[1]);
    ctx.beginPath(); ctx.arc(x, y, rad, 0, 2 * Math.PI);
    ctx.fillStyle = r.passersInView > 0 ? heat(RAMPS.exposure, r.passersInView, sc.max) : PLAN.background; ctx.fill();
    ctx.strokeStyle = INK.secondary; ctx.lineWidth = 0.8; ctx.stroke();
  }
  const placed: Rect[] = [];
  rows.filter((r) => r.passersInView > 0).slice(0, 5).forEach((r, i) => {
    const [x, y] = toScreen(v, r.point[0], r.point[1]);
    ctx.strokeStyle = SELECTION; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, rad + 6, 0, 2 * Math.PI); ctx.stroke();
    placeBadge(ctx, placed, x, y, 1, -1, rad + 18, String(i + 1), SELECTION);
  });
  if (!overlay) drawScaleBar(ctx, v, width, height);
}

/** Pixel size of an elevation of total length `len` drawn at true scale into a box. */
export function elevationScale(len: number, ceiling: number, w: number, h: number, pad = { l: 40, r: 96, t: 10, b: 22 }) {
  return Math.max(4, Math.min((w - pad.l - pad.r) / len, (h - pad.t - pad.b) / ceiling));
}

/**
 * Elevation of one wall run (the faces of one room edge between doors, in order), true scale (same px per m along and
 * up): mover look-s per m² per 100 person-h in 0.25 m × 0.1 m cells; the ranked face outlined with its 50 % peak band
 * boxed; reference lines at 1.5 / 2.1 / 2.3 m labelled on the right.
 */
export function drawElevation(ctx: CanvasRenderingContext2D, w: number, h: number, l: GazeLevel, run: readonly GazeFace[], ranked: GazeFace, max: number, uBin: number) {
  const pad = { l: 40, r: 96, t: 10, b: 22 }, ceil = ceilingOf(l), total = run.reduce((s, f) => s + f.len, 0), s = elevationScale(total, ceil, w, h, pad);
  const x0 = pad.l, y0 = pad.t + ceil * s; // floor line
  ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, w, h);
  const nz = l.G.n_z, zb = l.G.z_bin_m, k = l.per_100_person_h;
  let off = 0, rx = 0;
  for (const face of run) {
    if (face === ranked) rx = off;
    for (let u = 0; u < face.n_u; u++) {
      const uw = Math.min(uBin, face.len - u * uBin);
      for (let z = 0; z < nz; z++) {
        const look = face.u_bins[u * nz + z];
        if (!(look > 0)) continue;
        ctx.fillStyle = heat(RAMPS.gaze, (look / (uw * zb)) * k, max);
        ctx.fillRect(x0 + (off + u * uBin) * s, y0 - (z + 1) * zb * s, uw * s + 0.5, zb * s + 0.5);
      }
    }
    off += face.len;
    ctx.strokeStyle = INK.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x0 + off * s, pad.t); ctx.lineTo(x0 + off * s, y0); ctx.stroke();
  }
  ctx.strokeStyle = INK.secondary; ctx.lineWidth = 1; ctx.strokeRect(x0, pad.t, total * s, ceil * s);
  ctx.font = `10px ${FONT}`; ctx.fillStyle = INK.muted; ctx.textAlign = 'right';
  for (let z = 0; z <= ceil + 1e-9; z += 0.5) { const y = y0 - z * s; ctx.fillText(`${fmt(z, 1)}`, x0 - 4, y + 3); ctx.beginPath(); ctx.moveTo(x0 - 2, y); ctx.lineTo(x0, y); ctx.stroke(); }
  ctx.textAlign = 'start';
  ctx.fillText(`${fmt(total, 1)} m wall between doors / corners (true scale); outlined: the ranked ${fmt(ranked.len, 1)} m part`, x0, y0 + 16);
  // Reference lines.
  ctx.setLineDash([5, 3]); ctx.strokeStyle = GAZE_REF.line; ctx.lineWidth = 1.2;
  for (const r of REF_LINES) {
    const y = y0 - r.z * s;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + total * s + 6, y); ctx.stroke();
    ctx.fillStyle = GAZE_REF.line; ctx.font = `600 10px ${FONT}`; ctx.fillText(r.short, x0 + total * s + 8, y + 3);
  }
  ctx.setLineDash([]);
  // The ranked face and its peak band (movers, 50 %).
  ctx.strokeStyle = SELECTION; ctx.lineWidth = 2; ctx.strokeRect(x0 + rx * s, pad.t, ranked.len * s, ceil * s);
  if (ranked.peak_band) {
    const [b0, b1] = ranked.peak_band;
    ctx.strokeStyle = GAZE_REF.band; ctx.lineWidth = 2; ctx.setLineDash([2, 2]);
    ctx.strokeRect(x0 + rx * s - 1, y0 - b1 * s, ranked.len * s + 2, (b1 - b0) * s);
    ctx.setLineDash([]);
  }
}
