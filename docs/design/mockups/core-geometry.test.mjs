import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { lifts, stairs, cutLiftOpenings } from './core-geometry.js';

const context = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('./seagram-a.js', import.meta.url), 'utf8'), context);
const plan = context.window.SEAGRAM;
const inside = (P, x, y) => {
  let hit = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) hit = !hit;
  }
  return hit;
};
test('seven traced lift shafts face their own recorded waiting points', () => {
  assert.equal(lifts.length, 7);
  for (const lift of lifts) {
    const stop = plan.links.find(l => l.id === lift.id).p;
    const [a, b] = lift.door;
    assert.ok(Math.abs((a[0] + b[0]) / 2 - stop[0]) < 0.06, lift.id);
    assert.ok(Math.abs((a[1] + b[1]) / 2 - stop[1]) < 0.65, lift.id);
    assert.ok(!plan.rooms.some(r => inside(r.poly, ...lift.center)), `${lift.id} belongs in a shaft, not a room`);
    assert.ok(lift.poly.every(p => !plan.rooms.some(r => inside(r.poly, ...p))), `${lift.id} footprint stays outside rooms`);
  }
  assert.equal(lifts.filter(l => l.room === 'L02-elev-lobby').length, 6);
  assert.equal(lifts.find(l => l.id === 'el-service').room, 'L02-copy-support');
});
test('traced stair treads stay within all four irregular enclosures', () => {
  assert.equal(stairs.length, 4);
  for (const stair of stairs) {
    const room = plan.rooms.find(r => r.id === stair.room);
    assert.ok(stair.flights.length >= 2);
    for (const flight of stair.flights) for (const p of flight.poly) assert.ok(inside(room.poly, ...p), `${stair.id} flight outside enclosure`);
    for (const landing of stair.landings) for (const p of landing) assert.ok(inside(room.poly, ...p), `${stair.id} landing outside enclosure`);
  }
  // The long flight beside reception is east of x=36 m, not at the west notch.
  for (const id of ['st-3', 'st-4']) assert.ok(stairs.find(s => s.id === id).flights.some(f => f.poly.every(p => p[0] > 36)));
});
test('lift doors cut the lobby wall while retaining both jambs', () => {
  for (const lift of lifts) {
    const [a, b] = lift.door;
    const parts = cutLiftOpenings([{ a: [a[0] - 1, a[1]], b: [b[0] + 1, b[1]], ext: false }]);
    const mid = (a[0] + b[0]) / 2;
    assert.ok(parts.every(w => !(w.a[0] < mid && w.b[0] > mid)), lift.id);
    assert.ok(parts.some(w => Math.abs(w.b[0] - a[0]) < 1e-6), `${lift.id} west jamb`);
    assert.ok(parts.some(w => Math.abs(w.a[0] - b[0]) < 1e-6), `${lift.id} east jamb`);
  }
});
