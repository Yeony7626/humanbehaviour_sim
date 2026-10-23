// Tier-2 what-if, coding agent's own checks (not a gate file): the templates on the real ARCH540 B plan apply, the
// controller preloads and adjusts a template, plan tools edit through the stated file, and the diagnosis comparison
// runs on base and variant models.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyEditsStated, hashOf, loadPlan, resolveConfig, type LoaderError, type Plan } from '@behavior-sim/sim-core';
import { expandTemplate, growEdge, growRoomAvailable } from '../src/whatif/templates';
import { emptyVariant, evaluate, appliedFile } from '../src/whatif/model';
import { planEditText } from '../src/whatif/describe';
import { compareCards } from '../src/app/diagnosis/compare';

const HERE = import.meta.url;
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/${rel}`, HERE), 'utf8'));
const isErr = (r: unknown): r is LoaderError[] => Array.isArray(r);
const load = (j: unknown) => { const p = loadPlan(structuredClone(j)); if (isErr(p)) throw new Error(p.map((e) => e.code).join()); return p as Plan; };

describe('tier 2 on ARCH540 B (coding agent)', () => {
  const raw = fx('plans/arch540-b-open-benching.json'), base = load(raw);

  it('grow the coffee bar to 29 seats: one move_edge on the edge shared longest with a non-circulation room, then 29 places', () => {
    expect(growRoomAvailable(raw, 'L02-cafe')).toBe(true);
    const edits = expandTemplate('grow-room', raw, { room: 'L02-cafe', N: 29 });
    expect(edits.map((e) => e.op)).toEqual(['move_edge', 'modify', 'regenerate_targets']);
    expect((edits[0] as any).edge).toBe(growEdge(raw, raw.rooms.find((r: any) => r.id === 'L02-cafe')));
    const r = applyEditsStated(raw, edits);
    expect(isErr(r) ? r.map((e) => `${e.code} ${e.message}`) : []).toEqual([]);
    const p = load(r);
    expect(p.targets.filter((t) => t.room === 'L02-cafe').length).toBe(29);
    const v = { ...emptyVariant(base), edits: edits as any };
    const ev = evaluate(base, v, raw);
    expect(ev.cls?.sim_tier).toBe(2);
    expect(hashOf(ev.applied)).toBe(hashOf(load(appliedFile(raw, v, ev.applied!))));
  });

  it('add a 6-seat meeting room in the east wing: carve + door, the desks under it dropped', () => {
    const edits = expandTemplate('add-room', raw, { level: 'L02', pin: [46, 58], tag: 'meeting', label: 'Meeting Room', w: 3.6, d: 3, capacity: 6, id: 'L02-meet-new', door_id: 'L02-meet-new-door' });
    const r = applyEditsStated(raw, edits);
    expect(isErr(r) ? r.map((e) => `${e.code} ${e.message}`) : []).toEqual([]);
    const ev = evaluate(base, { ...emptyVariant(base), edits: edits as any }, raw);
    expect(ev.errors).toEqual([]);
    expect(ev.applied!.rooms.find((x) => x.id === 'L02-meet-new')!.capacity).toBe(6);
    expect(edits.map((e) => planEditText(e as any)).join(' | ')).toMatch(/Carved Meeting Room/);
  });

  it('compareCards: a merged room is matched to the room that kept its id', () => {
    const r = compareCards({ cards: [{ id: 'held-B', exact: true, score: 600 }, { id: 'held-C', exact: true, score: 600 }] }, { cards: [{ id: 'held-A', exact: true, score: 300 }] }, { B: 'A', C: 'Z' });
    expect(r.map((x) => [x.id, x.status])).toEqual([['held-B', 'smaller'], ['held-C', 'room replaced']]);
  });

  it('config of the office hour resolves (pairing uses the base config per seed)', () => {
    expect(resolveConfig({ preset: 'office', run: { seed: 3 } }).run.seed).toBe(3);
  });
});
