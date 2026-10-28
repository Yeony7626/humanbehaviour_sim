// Coding-agent unit tests for the layout generator (not a gate file): rotated frame, reception kit, overflow note,
// layoutNotDrawn. The gate lines are p6-layout.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyEditsStated, canonicalJson, generateLayouts, layoutKits, layoutNotDrawn, loadPlan, type Plan } from '../src/index';

const ROOMS = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', import.meta.url), 'utf8'));
const rot = (p: [number, number], deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};
function rotated(deg: number): any {
  const j = structuredClone(ROOMS);
  delete j.meta;
  for (const r of j.rooms) r.polygon = r.polygon.map((p: any) => rot(p, deg));
  for (const d of j.doors) d.segment = d.segment.map((p: any) => rot(p, deg));
  for (const t of j.targets) t.point = rot(t.point, deg);
  for (const o of j.obstacles) o.polygon = o.polygon.map((p: any) => rot(p, deg));
  return j;
}
const load = (j: unknown) => { const p = loadPlan(structuredClone(j)); if (Array.isArray(p)) throw new Error(JSON.stringify(p)); return p as Plan; };

describe('layout generator (unit)', () => {
  it('S2: the library kits hold the S1 values (generator bytes unchanged)', () => {
    expect(layoutKits).toEqual([
      { tag: 'open-plan', kit: 'bench-double', options: [1.6, 1.4], parts: [0.7, 0.8, 0.8, 0.7], dims: { desk_h: 0.75 } },
      { tag: 'open-plan', kit: 'bench-single', options: [1.6], parts: [0.7, 0.8], dims: { desk_h: 0.75 } },
      { tag: 'cellular', kit: 'desk-room', options: [1.6], parts: [0.8, 0.7], dims: { desk_h: 0.75 } },
      { tag: 'meeting', kit: 'table', options: [0.7], parts: [0.7, 1.0, 0.7], dims: { table_h: 0.75, table_end: 0.3 } },
      { tag: 'cafe-kitchen', kit: 'counter-tables', options: [1.6], parts: [0.7, 0.8, 0.7], dims: { counter_len: 3.0, counter_depth: 0.6, counter_h: 1.05, table_w: 0.8, table_h: 0.75 } },
      { tag: 'reception', kit: 'reception-counter', options: [2.0], parts: [], dims: { counter_len: 2.0, counter_depth: 0.8, counter_h: 1.05 } },
      // Step 3 (§11.4 S3): the residential kits; the lounge kit moved from the office entry, values unchanged.
      { tag: 'parcel-room', kit: 'parcel-shelves', options: [1.2], parts: [0.45], dims: { h: 1.8, front: 1.0, target: 0.8 } },
      { tag: 'laundry', kit: 'laundry-bank', options: [0.7, 1.4], parts: [0.7], dims: { h: 1.8, h_pair: 0.9, front: 1.0, target: 0.8 } },
      { tag: 'garbage-room', kit: 'bins', options: [0.8], parts: [1.0], dims: { h: 1.2, front: 1.5, target: 0.75 } },
      { tag: 'bike-room', kit: 'bike-racks', options: [2.4], parts: [1.2], dims: { pitch: 0.6, h: 1.8, front: 1.5, target: 0.75 } },
      { tag: 'amenity', kit: 'gym-floor', options: [0.9], parts: [2.0], dims: { h: 1.5, front: 1.0, target: 0.5 }, unless_label: '^lounge$' },
      { tag: 'amenity', kit: 'sofa-group', options: [2.0], parts: [0.7, 0.9], dims: { sofa_len: 2.0, armchair: 0.8, seat_h: 0.8 } },
    ]);
  });

  it('a rotated plan gets candidates with the same place count', () => {
    const j = rotated(30);
    const res = generateLayouts(j, { kind: 'room', id: 'op' });
    expect(res.candidates.length).toBeGreaterThan(0);
    for (const c of res.candidates) {
      const st = applyEditsStated(structuredClone(j), c.edits);
      const p = load(st);
      const ts = c.edits.filter((e: any) => e.kind === 'target' && e.op === 'add').map((e: any) => e.entity.id);
      expect(ts.length).toBe(12);
      for (const id of ts) expect(p.targets.find((t) => t.id === id)!.room).toBe('op');
    }
  });

  it('deterministic on a rotated plan', () => {
    const j = rotated(17);
    expect(canonicalJson(generateLayouts(j, { kind: 'room', id: 'mtg' }))).toBe(canonicalJson(generateLayouts(structuredClone(j), { kind: 'room', id: 'mtg' })));
  });

  it('reception: a counter, its front, the counter target moved; no places', () => {
    const j = structuredClone(ROOMS);
    delete j.meta;
    const r = j.rooms.find((x: any) => x.id === 'lng');
    r.tag = 'reception'; r.label = 'Reception';
    j.targets.push({ id: 'rc', level: 'L00', point: [19.5, 5], type: 'counter', assignment: 'shared', heading_deg: 90 });
    const res = generateLayouts(j, { kind: 'room', id: 'lng' }, { replace_drawn: true });
    expect(res.candidates.length).toBeGreaterThan(0);
    const c = res.candidates[0];
    expect(c.places).toEqual({ desk: 0, seat: 0, counter: 1 });
    expect(c.edits.some((e: any) => e.kind === 'target' && e.op === 'modify' && e.id === 'rc')).toBe(true);
    expect(c.keep_clear.some((k) => k.reason === 'counter')).toBe(true);
  });

  it('reports "fits n of n_req places" when the room is too small', () => {
    const j = structuredClone(ROOMS);
    delete j.meta;
    j.rooms.find((x: any) => x.id === 'cel').capacity = 6;
    const res = generateLayouts(j, { kind: 'room', id: 'cel' }, { replace_drawn: true });
    expect(res.places_required).toBe(6);
    expect(res.notes.some((n) => /^fits \d+ of 6 places$/.test(n))).toBe(true);
    for (const c of res.candidates) expect(c.places.desk).toBe(res.places_fit);
  });

  it('layoutNotDrawn keys on auto_generated targets and use only', () => {
    const p = load(ROOMS);
    expect(layoutNotDrawn(p, 'op')).toBe(true);
    expect(layoutNotDrawn(p, 'cel')).toBe(false);
    expect(layoutNotDrawn(p, 'cafe')).toBe(false);
    expect(layoutNotDrawn(p, 'corr')).toBe(false);
  });
});
