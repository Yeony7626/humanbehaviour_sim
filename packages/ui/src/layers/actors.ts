// Actor layer (spec §3.1 frame layout; §12 / §13 P6 rendered position ≤ 0.5 px). Each active actor on the level is one
// opaque disc centred exactly on its frame position, coloured by state; point-symmetric so the drawn centre is the
// position (decisions.md 2026-10-17 actor-marks row). Heading lives in a separate layer (short tick outside the disc).
// P6 visual review round 2: people at 40 % alpha over a field layer (R2F5); on a design-question tab people are 5 px
// white discs with a black outline, so they differ from the desk dots (R2F7e). Neither style is reachable from the
// render-gate page (field none, no question tab).
import { PLAN, STATE_COLOUR, WHITE } from '../view/theme';
import { toScreen, type View } from '../view/transform';

/** Disc radius in CSS px: ≈ 0.25 m body radius at the view scale, clamped to 3–8 px (< 21 px, the gate's window). */
export const actorRadius = (v: View) => Math.max(3, Math.min(8, 0.25 * v.scale));

export interface ActorStyle { /** Opacity of the discs (1 = opaque, the gate's style). */ alpha?: number; /** 5 px white discs, black outline. */ plain?: boolean; /** Small dark ticks offset from the desk dots (question tabs, R4-FIX1d). */ ticks?: boolean; /** Top-down pixel bodies for the production view; never enabled by the render harness. */ pixel?: boolean }

const SKIN = ['#d7ac83', '#a87050', '#edc8a3', '#83513b'];

/** The shirt retains the state key. The small face points along the recorded heading; feet move only while walking. */
function drawPixelActors(ctx: CanvasRenderingContext2D, v: View, frame: ArrayLike<number>, levelIndex: number, highlight: number, alpha: number) {
  const n = Math.floor((frame.length - 2) / 6), size = Math.max(0.65, Math.min(1.5, v.scale / 18));
  ctx.save(); ctx.globalAlpha = alpha;
  for (let id = 0; id < n; id++) {
    const o = 2 + 6 * id, state = frame[o + 5];
    if (!(state > 0) || frame[o + 2] !== levelIndex) continue;
    const [x, y] = toScreen(v, frame[o], frame[o + 1]);
    const moving = frame[o + 3] > 0.05 && (state === 1 || state === 2 || state === 5 || state === 8);
    const step = moving ? (Math.floor(frame[0] * 4 + id) % 2 ? 1 : -1) : 0;
    if (id === highlight) {
      ctx.beginPath(); ctx.arc(x, y, 7 * size + 3, 0, Math.PI * 2);
      ctx.strokeStyle = PLAN.outline; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.save(); ctx.translate(x, y); ctx.rotate(-frame[o + 4]); ctx.scale(size, size);
    ctx.fillStyle = PLAN.outline;
    ctx.fillRect(-4, -2 + step, 3, 2); ctx.fillRect(-4, 1 - step, 3, 2);
    ctx.fillStyle = STATE_COLOUR[state] ?? PLAN.outline;
    ctx.fillRect(-2, -4, 4, 8);
    ctx.fillStyle = SKIN[id % SKIN.length];
    ctx.fillRect(0, -5, 2, 2); ctx.fillRect(0, 3, 2, 2);
    ctx.fillStyle = PLAN.outline; ctx.fillRect(0, -2, 4, 4);
    ctx.fillStyle = SKIN[id % SKIN.length]; ctx.fillRect(3, -1, 2, 2);
    ctx.restore();
  }
  ctx.restore();
}

export function drawActors(ctx: CanvasRenderingContext2D, v: View, frame: ArrayLike<number>, levelIndex: number, highlight = -1, style: ActorStyle = {}) {
  if (style.pixel) { drawPixelActors(ctx, v, frame, levelIndex, highlight, style.alpha ?? 1); return; }
  const r = style.plain ? 5 : actorRadius(v), n = (frame.length - 2) / 6;
  const alpha = style.alpha ?? 1;
  if (style.ticks) {
    // People on a question tab (R4-FIX1d): a 6 px dark tick offset 4 px up-right of the person, on a paper halo, so the
    // desk dot under a seated person stays readable.
    ctx.save(); ctx.lineCap = 'round';
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass ? PLAN.outline : WHITE; ctx.lineWidth = pass ? 2 : 4; ctx.beginPath();
      for (let id = 0; id < n; id++) {
        const o = 2 + 6 * id;
        if (!(frame[o + 5] > 0) || frame[o + 2] !== levelIndex) continue;
        const [x, y] = toScreen(v, frame[o], frame[o + 1]);
        ctx.moveTo(x + 4, y - 4); ctx.lineTo(x + 8, y - 8);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  if (alpha !== 1) { ctx.save(); ctx.globalAlpha = alpha; }
  for (let id = 0; id < n; id++) {
    const o = 2 + 6 * id, state = frame[o + 5];
    if (!(state > 0) || frame[o + 2] !== levelIndex) continue;
    const [x, y] = toScreen(v, frame[o], frame[o + 1]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = style.plain ? WHITE : STATE_COLOUR[state] ?? PLAN.outline; ctx.fill();
    ctx.lineWidth = style.plain ? 1.5 : 1.25; ctx.strokeStyle = PLAN.outline; ctx.stroke();
    if (id === highlight) { ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.stroke(); }
  }
  if (alpha !== 1) ctx.restore();
}

/** Heading ticks: from just outside the disc outward along the heading; moving people only (sitting and standing people
 *  get none, R3-FIX6d: a still person's heading is not a direction of travel). */
export function drawHeadings(ctx: CanvasRenderingContext2D, v: View, frame: ArrayLike<number>, levelIndex: number) {
  const r = actorRadius(v), n = (frame.length - 2) / 6;
  ctx.strokeStyle = PLAN.outline; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  for (let id = 0; id < n; id++) {
    const o = 2 + 6 * id;
    if (!(frame[o + 5] > 0) || frame[o + 2] !== levelIndex || frame[o + 5] === 6 || frame[o + 5] === 7) continue;
    const [x, y] = toScreen(v, frame[o], frame[o + 1]), h = frame[o + 4], c = Math.cos(h), s = -Math.sin(h); // screen y down
    ctx.beginPath(); ctx.moveTo(x + c * (r + 2), y + s * (r + 2)); ctx.lineTo(x + c * (r + 6), y + s * (r + 6)); ctx.stroke();
  }
  ctx.lineCap = 'butt';
}
