import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import { isOutdoorRoom, wallEdges } from '../src/layers/plan';

type R = { id: string; label: string; poly: [number, number][]; tag?: string };
const plan = (rooms: R[]): Plan => ({
  rooms: rooms.map(r => ({ id: r.id, level: 'L1', polygon: r.poly, label: r.label, tag: r.tag ?? 'other', is_circulation: false })),
  doors: [], vertical_links: [], targets: [],
} as unknown as Plan);
const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
// Snowdon-like: an indoor café, a 0.26 m wall, then the pocket park (rooms stop at wall faces, as Revit rooms do).
const cafe: R = { id: 'cafe', label: '101 · Café 101', poly: rect(0, 0, 6, 4), tag: 'cafe-kitchen' };
const park = (label: string): R => ({ id: 'park', label, poly: rect(0, -5.26, 6, -0.26) });
const at = (edges: ReturnType<typeof wallEdges>, y: number) => edges.filter(e => Math.abs(e.a[1] - y) < 1e-9 && Math.abs(e.b[1] - y) < 1e-9);

describe('outdoor rooms draw no walls of their own (owner 2026-11-05, Snowdon L1)', () => {
  it('names outdoor rooms by label, never "Parking"', () => {
    for (const l of ['104 · Pocket Park 104', '103 · Outdoor Covered Dining 103', '503 · Green Roof 503', '507A · Private Patio 507A', 'Plaza', 'Roof terrace', 'Courtyard', 'Hardscape'])
      expect(isOutdoorRoom({ label: l }), l).toBe(true);
    for (const l of ['P01 · Parking Garage P01', '101 · Café 101', 'Residential Lobby 106', undefined])
      expect(isOutdoorRoom({ label: l }), String(l)).toBe(false);
  });

  it('outdoor edges are open lines; the edge along the café wall is left to the café', () => {
    const edges = wallEdges(plan([cafe, park('104 · Pocket Park 104')]), 'L1');
    expect(at(edges, -0.26)).toEqual([]); // the park's edge on the far face of the café wall: dropped
    expect(at(edges, -5.26).map(e => e.k)).toEqual(['open']);
    expect(edges.filter(e => Math.abs(e.a[0] - e.b[0]) < 1e-9 && e.a[1] < 0).map(e => e.k)).toEqual(['open', 'open']);
    expect(at(edges, 0).map(e => e.k)).toEqual(['exterior']); // the café keeps its wall
    expect(edges.filter(e => e.k !== 'open')).toHaveLength(4);
  });

  it('the same geometry with an indoor room is drawn as before: every edge an exterior wall', () => {
    const edges = wallEdges(plan([cafe, park('105 · Commercial/Retail 105')]), 'L1');
    expect(edges).toHaveLength(8);
    expect(edges.every(e => e.k === 'exterior')).toBe(true);
  });

  it('two outdoor rooms sharing an edge get an open line, not a partition', () => {
    const a: R = { id: 'a', label: 'Pocket Park', poly: rect(0, 0, 4, 4) }, b: R = { id: 'b', label: 'Outdoor Covered Dining', poly: rect(4, 0, 8, 4) };
    const edges = wallEdges(plan([a, b]), 'L1');
    expect(edges.every(e => e.k === 'open')).toBe(true);
    expect(edges.filter(e => e.shared)).toHaveLength(2);
  });

  it('no plan fixture has an outdoor room, so their drawing is unchanged', () => {
    const dir = new URL('../../../fixtures/plans/', import.meta.url);
    const names = readdirSync(dir).filter(n => n.endsWith('.json'));
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) {
      const p = loadPlan(JSON.parse(readFileSync(new URL(n, dir), 'utf8')));
      if (Array.isArray(p)) continue;
      expect(p.rooms.filter(isOutdoorRoom).map(r => r.label), n).toEqual([]);
    }
  });
});
