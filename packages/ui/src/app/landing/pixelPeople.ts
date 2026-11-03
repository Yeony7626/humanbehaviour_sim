/** Presentation colours identify people, not a measured simulation variable. */
export const SHIRT_COLOURS = ['#48684c', '#bf6542', '#5b6f88', '#8a706e', '#b09345', '#59695b'];
export const SKIN_COLOURS = ['#d7ac83', '#a87050', '#edc8a3', '#83513b'];

export function drawPixelPerson(ctx: CanvasRenderingContext2D, x: number, y: number, id: number, phase = 0, moving = false, scale = 1) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(scale, scale); ctx.imageSmoothingEnabled = false;
  const skin = SKIN_COLOURS[id % SKIN_COLOURS.length], shirt = SHIRT_COLOURS[id % SHIRT_COLOURS.length];
  const step = moving ? (Math.floor(phase * 4 + id) % 2 ? 1 : -1) : 0;
  const block = (colour: string, bx: number, by: number, w: number, h: number) => { ctx.fillStyle = colour; ctx.fillRect(bx, by, w, h); };
  block('#dedfd7', -4, 0, 8, 2); block('#343a31', -3, -15, 6, 3); block(skin, -2, -12, 5, 4);
  block(shirt, -3, -8, 7, 5); block(skin, -5, -7 + step, 2, 4); block(skin, 4, -7 - step, 2, 4);
  block('#39413c', -2, -3, 2, 4 + step); block('#39413c', 1, -3, 2, 4 - step);
  block('#252b28', -3, 1 + step, 3, 1); block('#252b28', 1, 1 - step, 3, 1); ctx.restore();
}

export function drawPlanPerson(ctx: CanvasRenderingContext2D, x: number, y: number, id: number, heading: number, moving: boolean, phase: number, scale = 1) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(-heading); ctx.scale(scale, scale); ctx.imageSmoothingEnabled = false;
  const block = (colour: string, bx: number, by: number, w: number, h: number) => { ctx.fillStyle = colour; ctx.fillRect(bx, by, w, h); };
  const step = moving ? (Math.floor(phase * 4 + id) % 2 ? 1 : -1) : 0;
  block('#344038', -4, -2 + step, 3, 2); block('#344038', -4, 1 - step, 3, 2);
  block(SHIRT_COLOURS[id % SHIRT_COLOURS.length], -2, -4, 4, 8);
  block(SKIN_COLOURS[id % SKIN_COLOURS.length], 0, -5, 2, 2); block(SKIN_COLOURS[id % SKIN_COLOURS.length], 0, 3, 2, 2);
  block('#343a31', 0, -2, 4, 4); block(SKIN_COLOURS[id % SKIN_COLOURS.length], 3, -1, 2, 2); ctx.restore();
}
