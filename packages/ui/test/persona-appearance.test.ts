import { expect, it, vi } from 'vitest';
import { appearanceFor, drawPixelPerson, drawPlanPerson } from '../src/app/landing/pixelPeople';

function recordingContext() {
  const blocks: { colour: string; points: [number, number][] }[] = [];
  let x = 0, y = 0, sx = 1, sy = 1;
  const stack: number[][] = [];
  const ctx = { fillStyle: '', imageSmoothingEnabled: true,
    save() { stack.push([x, y, sx, sy]); }, restore() { [x, y, sx, sy] = stack.pop()!; },
    translate(dx: number, dy: number) { x += dx; y += dy; }, scale(a: number, b: number) { sx *= a; sy *= b; }, rotate() {},
    fillRect(this: { fillStyle: string }, a: number, b: number, w: number, h: number) { blocks.push({ colour: this.fillStyle, points: [[x + a * sx, y + b * sy], [x + (a + w) * sx, y + (b + h) * sy]] }); },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, blocks };
}

it('gives recorded ids stable, varied identities without using a random stream', () => {
  const random = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Presentation must not consume randomness'); });
  try {
    const people = Array.from({ length: 128 }, (_, id) => appearanceFor(id));
    expect(people.map((_, id) => appearanceFor(id))).toEqual(people);
    expect(new Set(people.map(p => JSON.stringify(p))).size).toBeGreaterThan(120);
    expect(new Set(people.map(p => p.hairStyle)).size).toBeGreaterThanOrEqual(5);
    expect(new Set(people.map(p => p.clothing)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(people.map(p => p.build)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(people.map(p => p.accessory)).size).toBeGreaterThanOrEqual(4);
    // Shirt colour no longer determines skin, hairstyle or silhouette, as the old modulo pairing did.
    const sameShirt = people.filter(p => p.shirt === people[0].shirt);
    expect(new Set(sameShirt.map(p => p.skin)).size).toBeGreaterThan(2);
    expect(new Set(sameShirt.map(p => p.hairStyle)).size).toBeGreaterThan(2);
    expect(new Set(sameShirt.map(p => p.build)).size).toBeGreaterThan(1);
  } finally { random.mockRestore(); }
});

it('keeps colour identity across portrait and plan views and every trait inside portrait/sprite bounds', () => {
  for (let id = 0; id < 128; id++) {
    const person = appearanceFor(id), portrait = recordingContext(), plan = recordingContext();
    drawPixelPerson(portrait.ctx, 36, 62, id, 3, true, 3.3);
    drawPlanPerson(plan.ctx, 36, 36, id, 0, true, 3, 2);
    for (const colour of [person.skin, person.shirt, person.hair]) {
      expect(portrait.blocks.some(block => block.colour === colour)).toBe(true);
      expect(plan.blocks.some(block => block.colour === colour)).toBe(true);
    }
    for (const [width, height, drawing] of [[72, 72, portrait], [32, 40, recordingContext()]] as const) {
      if (width === 32) drawPixelPerson(drawing.ctx, 16, 34, id, 0, true, 1.8);
      for (const block of drawing.blocks) for (const [x, y] of block.points) {
        expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(width);
        expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(height);
      }
    }
  }
});
