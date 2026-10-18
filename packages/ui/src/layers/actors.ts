// Actor layer (spec §3.1 frame layout; §12 / §13 P6 rendered position ≤ 0.5 px). Each active actor on the level is one
// opaque disc centred exactly on its frame position, coloured by state; point-symmetric so the drawn centre is the
// position (decisions.md 2026-10-17 actor-marks row). Heading lives in a separate layer (short tick outside the disc).
import { PLAN, STATE_COLOUR } from '../view/theme';
import { toScreen, type View } from '../view/transform';

/** Disc radius in CSS px: ≈ 0.25 m body radius at the view scale, clamped to 3–8 px (< 21 px, the gate's window). */
export const actorRadius = (v: View) => Math.max(3, Math.min(8, 0.25 * v.scale));

export function drawActors(ctx: CanvasRenderingContext2D, v: View, frame: ArrayLike<number>, levelIndex: number, highlight = -1) {
  const r = actorRadius(v), n = (frame.length - 2) / 6;
  for (let id = 0; id < n; id++) {
    const o = 2 + 6 * id, state = frame[o + 5];
    if (!(state > 0) || frame[o + 2] !== levelIndex) continue;
    const [x, y] = toScreen(v, frame[o], frame[o + 1]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = STATE_COLOUR[state] ?? '#000'; ctx.fill();
    ctx.lineWidth = 1.25; ctx.strokeStyle = PLAN.outline; ctx.stroke();
    if (id === highlight) { ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.stroke(); }
  }
}

/** Heading ticks: from just outside the disc outward along the heading (moving actors and seated actors alike). */
export function drawHeadings(ctx: CanvasRenderingContext2D, v: View, frame: ArrayLike<number>, levelIndex: number) {
  const r = actorRadius(v), n = (frame.length - 2) / 6;
  ctx.strokeStyle = PLAN.outline; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  for (let id = 0; id < n; id++) {
    const o = 2 + 6 * id;
    if (!(frame[o + 5] > 0) || frame[o + 2] !== levelIndex) continue;
    const [x, y] = toScreen(v, frame[o], frame[o + 1]), h = frame[o + 4], c = Math.cos(h), s = -Math.sin(h); // screen y down
    ctx.beginPath(); ctx.moveTo(x + c * (r + 2), y + s * (r + 2)); ctx.lineTo(x + c * (r + 6), y + s * (r + 6)); ctx.stroke();
  }
  ctx.lineCap = 'butt';
}
