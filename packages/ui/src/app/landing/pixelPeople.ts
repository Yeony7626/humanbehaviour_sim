/** Presentation traits identify people; none imply a measured body or behaviour attribute. */
export const SHIRT_COLOURS = ['#48684c', '#bf6542', '#5b6f88', '#8a706e', '#b09345', '#59695b', '#6b6086', '#467e80'];
export const SKIN_COLOURS = ['#d7ac83', '#a87050', '#edc8a3', '#83513b', '#5d3e30', '#c78d65'];
const HAIR_COLOURS = ['#34312d', '#674632', '#b08a50', '#a4a29a', '#493830', '#945a3b'];
const TROUSER_COLOURS = ['#39413c', '#414c61', '#6a5848', '#3c363f'];
const HAIR = ['cropped', 'curly', 'long', 'bun', 'close'] as const;
const CLOTHING = ['shirt', 'jacket', 'coat'] as const;
const BUILD = ['narrow', 'regular', 'broad'] as const;
const ACCESSORY = ['none', 'glasses', 'scarf', 'bag'] as const;

/** Independent integer mixing, local to illustration: no random source or simulation state. */
function trait(id: number, channel: number) {
  let n = (id >>> 0) ^ Math.imul(channel, 0x9e3779b9);
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return (n ^ (n >>> 16)) >>> 0;
}
export function appearanceFor(id: number) {
  return {
    skin: SKIN_COLOURS[trait(id, 1) % SKIN_COLOURS.length],
    shirt: SHIRT_COLOURS[trait(id, 2) % SHIRT_COLOURS.length],
    hair: HAIR_COLOURS[trait(id, 3) % HAIR_COLOURS.length],
    trousers: TROUSER_COLOURS[trait(id, 4) % TROUSER_COLOURS.length],
    hairStyle: HAIR[trait(id, 5) % HAIR.length],
    clothing: CLOTHING[trait(id, 6) % CLOTHING.length],
    build: BUILD[trait(id, 7) % BUILD.length],
    accessory: ACCESSORY[trait(id, 8) % ACCESSORY.length],
    height: trait(id, 9) % 3,
  } as const;
}

export function drawPixelPerson(ctx: CanvasRenderingContext2D, x: number, y: number, id: number, phase = 0, moving = false, scale = 1) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(scale, scale); ctx.imageSmoothingEnabled = false;
  const p = appearanceFor(id), half = p.build === 'broad' ? 4 : p.build === 'narrow' ? 2 : 3;
  const top = -9 - p.height, head = -15 - p.height;
  const step = moving ? (Math.floor(phase * 4 + id) % 2 ? 1 : -1) : 0;
  const block = (colour: string, bx: number, by: number, w: number, h: number) => { ctx.fillStyle = colour; ctx.fillRect(bx, by, w, h); };
  block('#dedfd7', -5, 1, 10, 1);
  block(p.trousers, -3, -4, 2, 5 + step); block(p.trousers, 1, -4, 2, 5 - step);
  block('#252b28', -4, 1 + step, 3, 1); block('#252b28', 1, 1 - step, 3, 1);
  block(p.shirt, -half, top, half * 2 + 1, -3 - top);
  if (p.clothing === 'coat') { block(p.shirt, -half - 1, -6, half * 2 + 3, 4); block('#e4dbcb', 0, top + 1, 1, -3 - top); }
  if (p.clothing === 'jacket') { block('#e4dbcb', -1, top, 3, -3 - top); block(p.shirt, -half, top, 2, 4); block(p.shirt, half - 1, top, 2, 4); }
  block(p.shirt, -half - 2, top + 1 + step, 2, 3); block(p.skin, -half - 2, top + 4 + step, 2, 2);
  block(p.shirt, half + 1, top + 1 - step, 2, 3); block(p.skin, half + 1, top + 4 - step, 2, 2);
  block(p.skin, -1, top - 1, 3, 2); block(p.skin, -2, head + 1, 5, 5);
  if (p.hairStyle === 'close') { block(p.hair, -3, head + 2, 1, 2); block(p.hair, 3, head + 2, 1, 2); }
  else {
    block(p.hair, -3, head, 7, 2);
    if (p.hairStyle === 'curly') { block(p.hair, -4, head + 1, 2, 3); block(p.hair, 3, head + 1, 2, 3); block(p.hair, -1, head - 1, 3, 1); }
    if (p.hairStyle === 'long') { block(p.hair, -3, head + 2, 1, 6); block(p.hair, 3, head + 2, 2, 6); }
    if (p.hairStyle === 'bun') { block(p.hair, 3, head - 1, 3, 3); block(p.hair, -3, head + 1, 1, 3); }
  }
  block('#34312d', -1, head + 3, 1, 1); block('#34312d', 2, head + 3, 1, 1);
  if (p.accessory === 'glasses') { block('#34312d', -2, head + 2, 6, 1); block('#34312d', -2, head + 3, 1, 1); block('#34312d', 3, head + 3, 1, 1); }
  if (p.accessory === 'scarf') { block('#d6b46f', -2, top, 5, 2); block('#d6b46f', 2, top + 2, 1, 4); }
  if (p.accessory === 'bag') { block('#705d42', -half - 2, -5, 3, 4); block('#705d42', -half - 1, top + 1, 1, -5 - top); }
  ctx.restore();
}

export function drawPlanPerson(ctx: CanvasRenderingContext2D, x: number, y: number, id: number, heading: number, moving: boolean, phase: number, scale = 1) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(-heading); ctx.scale(scale, scale); ctx.imageSmoothingEnabled = false;
  const p = appearanceFor(id), half = p.build === 'broad' ? 5 : p.build === 'narrow' ? 3 : 4;
  const block = (colour: string, bx: number, by: number, w: number, h: number) => { ctx.fillStyle = colour; ctx.fillRect(bx, by, w, h); };
  const step = moving ? (Math.floor(phase * 4 + id) % 2 ? 1 : -1) : 0;
  block(p.trousers, -4, -2 + step, 3, 2); block(p.trousers, -4, 1 - step, 3, 2);
  block(p.shirt, -2, -half, 4, half * 2);
  if (p.clothing === 'coat') block(p.shirt, -4, -half, 2, half * 2);
  if (p.clothing === 'jacket') block('#e4dbcb', 1, -half + 1, 1, half * 2 - 2);
  block(p.skin, 0, -half - 1, 2, 2); block(p.skin, 0, half - 1, 2, 2);
  block(p.hair, 0, -2, 4, 4); block(p.skin, 3, -1, 2, 2);
  if (p.hairStyle === 'curly') { block(p.hair, -1, -3, 3, 6); block(p.hair, 1, -3, 2, 1); }
  if (p.hairStyle === 'long') block(p.hair, -2, -2, 3, 4);
  if (p.hairStyle === 'bun') block(p.hair, -2, -1, 3, 3);
  if (p.hairStyle === 'close') block(p.skin, 1, -1, 3, 2);
  if (p.accessory === 'glasses') block('#34312d', 3, -2, 1, 4);
  if (p.accessory === 'scarf') block('#d6b46f', -1, -half, 1, half * 2);
  if (p.accessory === 'bag') block('#705d42', -3, -half - 1, 4, 2);
  ctx.restore();
}
