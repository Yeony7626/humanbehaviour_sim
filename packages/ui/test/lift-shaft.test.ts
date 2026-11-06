import { describe, expect, it } from 'vitest';
import type { Plan } from '@behavior-sim/sim-core';
import { liftShaft } from '../src/drawing/liftShaft';
import { coreBlocks } from '../src/view3d/model';

// Snowdon L3 E1 (owner 2026-11-05): the stop point is the landing 0.75 m outside the shaft; the lift must be drawn in the shaft.
const shaft: [number, number][] = [[-30.3657, 7.9375], [-27.8257, 7.9375], [-27.8257, 10.1981], [-30.3657, 10.1981]];
const plan = {
  rooms: [], obstacles: [{ id: 'web-review-lift-shaft-E1', level: 'L3', polygon: shaft, walk: 'blocks' }],
  vertical_links: [{ id: 'lift', level: 'L3', type: 'elevator', stops: [{ level: 'L3', room: 'office', point: [-29.0957, 7.1875] }], elevator: { car_capacity: 8 } }],
} as unknown as Plan;

describe('lift drawn in its source shaft', () => {
  it('finds the shaft nearest the landing on the same level only', () => {
    expect(liftShaft(plan, 'L3', [-29.0957, 7.1875])).toEqual(shaft);
    expect(liftShaft(plan, 'L4', [-29.0957, 7.1875])).toBeNull();
    expect(liftShaft(plan, 'L3', [-20, 7.1875])).toBeNull();
  });
  it('3D core block uses the shaft outline', () => {
    expect(coreBlocks(plan, 'L3', 3)[0].polygon).toEqual(shaft);
  });
});
