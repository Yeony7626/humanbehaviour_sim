// The tool's own pixel people (packages/ui/src/app/landing/pixelPeople.ts), types stripped.
/** Presentation traits identify people; none imply a measured body or behaviour attribute. */
export const SHIRT_COLOURS = ['#48684c', '#bf6542', '#5b6f88', '#8a706e', '#b09345', '#59695b', '#6b6086', '#467e80'];
export const SKIN_COLOURS = ['#d7ac83', '#a87050', '#edc8a3', '#83513b', '#5d3e30', '#c78d65'];
const HAIR_COLOURS = ['#34312d', '#674632', '#b08a50', '#a4a29a', '#493830', '#945a3b'];
const TROUSER_COLOURS = ['#39413c', '#414c61', '#6a5848', '#3c363f'];
const HAIR = ['cropped', 'curly', 'long', 'bun', 'close']         ;
const CLOTHING = ['shirt', 'jacket', 'coat']         ;
const BUILD = ['narrow', 'regular', 'broad']         ;
const ACCESSORY = ['none', 'glasses', 'scarf', 'bag']         ;

/** Independent integer mixing, local to illustration: no random source or simulation state. */
export function trait(id        , channel        ) {
  let n = (id >>> 0) ^ Math.imul(channel, 0x9e3779b9);
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return (n ^ (n >>> 16)) >>> 0;
}
export function appearanceFor(id        ) {
  return {
    skin: SKIN_COLOURS[trait(id, 1) % SKIN_COLOURS.length],
    shirt: id === 12 ? '#467e80' : SHIRT_COLOURS[trait(id, 2) % SHIRT_COLOURS.length],
    hair: HAIR_COLOURS[trait(id, 3) % HAIR_COLOURS.length],
    trousers: TROUSER_COLOURS[trait(id, 4) % TROUSER_COLOURS.length],
    hairStyle: id === 12 ? 'long' : HAIR[trait(id, 5) % HAIR.length],
    clothing: CLOTHING[trait(id, 6) % CLOTHING.length],
    build: BUILD[trait(id, 7) % BUILD.length],
    accessory: ACCESSORY[trait(id, 8) % ACCESSORY.length],
    height: trait(id, 9) % 3,
  }         ;
}

// Use a shared shade for each palette entry so the tiny sprites keep their contrast on a light plan.
const shades = new Map                ();
function shade(hex        , amount        ) {
  const key = hex + amount;
  let colour = shades.get(key);
  if (!colour) {
    const rgb = [1, 3, 5].map(i => {
      const value = parseInt(hex.slice(i, i + 2), 16);
      return Math.round(value + (amount > 0 ? 255 - value : value) * amount);
    });
    colour = 'rgb(' + rgb.join(',') + ')';
    shades.set(key, colour);
  }
  return colour;
}

export function drawPixelPerson(ctx                          , x        , y        , id        , phase = 0, moving = false, scale = 1, posture                                = 'upright') {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(scale, scale); ctx.imageSmoothingEnabled = false;
  const p = appearanceFor(id), half = p.build === 'broad' ? 4 : p.build === 'narrow' ? 2 : 3;
  const top = -9 - p.height, head = -15 - p.height;
  const step = moving ? (Math.floor(phase * 4 + id) % 2 ? 1 : -1) : 0;
  const block = (colour        , bx        , by        , w        , h        ) => { ctx.fillStyle = colour; ctx.fillRect(bx, by, w, h); };
  const seam = shade(p.shirt, -.32), light = shade(p.shirt, .28), lock = shade(p.hair, .30);
  block('rgba(40,49,44,.16)', -5, 1, 10, 1);
  block('rgba(40,49,44,.09)', -4, 2, 8, .5);
  if (posture !== 'upright') {
    // Side-on chair, angled thighs and a forward foot distinguish sitting even at a distance.
    block('#536362', -5, -10, 2, 8); block('#435350', -5, -3, 9, 2);
    block('#657470', -4, -1, 1, 3); block('#657470', 2, -1, 1, 3);
    block(p.trousers, -2, -5, 8, 2); block(p.trousers, 4, -4, 2, 5);
    block('#252b28', 4, 1, 4, 1);
  } else {
  block(p.trousers, -3, -4, 2, 5 + step); block(p.trousers, 1, -4, 2, 5 - step);
  block('#252b28', -4, 1 + step, 3, 1); block('#252b28', 1, 1 - step, 3, 1);
  block(shade(p.trousers, .25), -3, -3, 1, 3 + step);
  block(shade(p.trousers, -.32), 2, -4, 1, 4 - step);
  }
  block(p.shirt, -half, top, half * 2 + 1, -3 - top);
  block(seam, half, top + 1, 1, -4 - top);
  block(light, -half, top + 1, 1, 3);
  block(seam, -half, -4, half * 2 + 1, 1);
  if (p.clothing === 'coat') { block(p.shirt, -half - 1, -6, half * 2 + 3, 4); block('#e4dbcb', 0, top + 1, 1, -3 - top); }
  if (p.clothing === 'jacket') { block('#e4dbcb', -1, top, 3, -3 - top); block(p.shirt, -half, top, 2, 4); block(p.shirt, half - 1, top, 2, 4); }
  block(p.shirt, -half - 2, top + 1 + step, 2, 3); block(p.skin, -half - 2, top + 4 + step, 2, 2);
  block(p.shirt, half + 1, top + 1 - step, 2, 3); block(p.skin, half + 1, top + 4 - step, 2, 2);
  if (p.clothing === 'shirt') {
    block(light, -2, top, 2, 1); block(light, 1, top, 2, 1);
    block(seam, 0, top + 2, .5, 4); block(light, 1, top + 3, 2, .75);
  } else if (p.clothing === 'jacket') {
    block(light, -2, top, 1, 2); block(light, -1, top + 2, 1, 2);
    block(seam, 2, top, 1, 2); block(seam, 1, top + 2, 1, 2);
  } else {
    block(seam, -half, -6, half * 2 + 1, 1);
    block('#c2a36a', 0, -6, 1, 1);
  }
  block(shade(p.skin, -.2), -1, top - 1, 3, 2); block(p.skin, -2, head + 1, 5, 5);
  if (p.hairStyle === 'close') { block(p.hair, -3, head + 2, 1, 2); block(p.hair, 3, head + 2, 1, 2); }
  else {
    block(p.hair, -3, head, 7, 2);
    if (p.hairStyle === 'curly') { block(p.hair, -4, head + 1, 2, 3); block(p.hair, 3, head + 1, 2, 3); block(p.hair, -1, head - 1, 3, 1); }
    if (p.hairStyle === 'long') { block(p.hair, -3, head + 2, 1, 6); block(p.hair, 3, head + 2, 2, 6); }
    if (p.hairStyle === 'bun') { block(p.hair, 3, head - 1, 3, 3); block(p.hair, -3, head + 1, 1, 3); }
  }
  block(shade(p.skin, -.19), 2, head + 4, 1, 1.5);
  block(shade(p.skin, .29), -2, head + 3.75, 1, .75);
  block(shade(p.skin, -.34), 0, head + 5, 1.5, .5);
  if (p.hairStyle === 'long') {
    block(p.hair, -4, head + 3, 2, 5); block(p.hair, -3, head + 7, 2, 2);
    block(p.hair, 3, head + 7, 2, 2); block(lock, -3.5, head + 3, .75, 4);
    block(p.hair, -2, head + 1, 3, 1.5);
  }
  if (p.hairStyle === 'close') {
    block(p.hair, -2, head + .5, 5, 1.5); block(lock, -2, head + .5, 2, .5);
  } else {
    block(lock, -2, head + .5, 2.5, .5);
    if (p.hairStyle === 'curly') block(lock, -3.5, head + 1.5, 1, 1);
    if (p.hairStyle === 'bun') block(lock, 4, head - .5, 1, 1);
  }
  block('#34312d', -1, head + 3, 1, 1); block('#34312d', 2, head + 3, 1, 1);
  if (p.accessory === 'glasses') { block('#34312d', -2, head + 2, 6, 1); block('#34312d', -2, head + 3, 1, 1); block('#34312d', 3, head + 3, 1, 1); }
  if (p.accessory === 'scarf') { block('#d6b46f', -2, top, 5, 2); block('#d6b46f', 2, top + 2, 1, 4); }
  if (p.accessory === 'bag') { block('#705d42', -half - 2, -5, 3, 4); block('#705d42', -half - 1, top + 1, 1, -5 - top); block('#c8a16e', -half - 2, -4.5, 3, .75); }
  if (posture === 'desk') {
    block('#756b5d', 0, -5, 8.5, 1); block('#938579', 7.5, -4, 1, 6);
    block('#374846', 6, -11, 2, 5); block('#8eb3ad', 6, -10.5, 1, 3);
    block('#53625e', 5, -6, 3, 1);
    block(p.shirt, -2, -8, 2, 3); block(p.shirt, -1, -7, 3, 1.5);
    block(p.skin, 2, -6.5 - (Math.floor(phase * 2) % 2) * .5, 2, 1);
  }
  ctx.restore();
}

export function drawPlanPerson(ctx                          , x        , y        , id        , heading        , moving         , phase        , scale = 1) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(-heading); ctx.scale(scale, scale); ctx.imageSmoothingEnabled = false;
  const p = appearanceFor(id), half = p.build === 'broad' ? 5 : p.build === 'narrow' ? 3 : 4;
  const block = (colour        , bx        , by        , w        , h        ) => { ctx.fillStyle = colour; ctx.fillRect(bx, by, w, h); };
  const step = moving ? (Math.floor(phase * 4 + id) % 2 ? 1 : -1) : 0;
  block(p.trousers, -4, -2 + step, 3, 2); block(p.trousers, -4, 1 - step, 3, 2);
  block(p.shirt, -2, -half, 4, half * 2);
  if (p.clothing === 'coat') block(p.shirt, -4, -half, 2, half * 2);
  if (p.clothing === 'jacket') block('#e4dbcb', 1, -half + 1, 1, half * 2 - 2);
  block(p.skin, 0, -half - 1, 2, 2); block(p.skin, 0, half - 1, 2, 2);
  block(shade(p.shirt, .28), -1, -half, 2, 1);
  block(shade(p.shirt, -.32), -2, half - 1, 3, 1);
  block(p.hair, 0, -2, 4, 4); block(p.skin, 3, -1, 2, 2);
  if (p.hairStyle === 'curly') { block(p.hair, -1, -3, 3, 6); block(p.hair, 1, -3, 2, 1); }
  if (p.hairStyle === 'long') block(p.hair, -2, -2, 3, 4);
  if (p.hairStyle === 'bun') block(p.hair, -2, -1, 3, 3);
  if (p.hairStyle === 'close') block(p.skin, 1, -1, 3, 2);
  block(shade(p.hair, .3), 0, -1.5, 2, .75);
  if (p.accessory === 'glasses') block('#34312d', 3, -2, 1, 4);
  if (p.accessory === 'scarf') block('#d6b46f', -1, -half, 1, half * 2);
  if (p.accessory === 'bag') block('#705d42', -3, -half - 1, 4, 2);
  ctx.restore();
}
