// P6 housing gate (R14 step 3), access groups (owner 2026-10-22, D1–D10, step 3, D3; spec §13 P6 "Housing (R14 step 3)",
// §1.2 room `access` / zones, §1.3 rule 15, §1.4 "Access groups"; tolerance §12 "Access admission vs the legacy ladder:
// exact"). Line here: access.groups_reproduce_legacy_ladder.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/housing/*`.
//
// API assumed (spec §1.4 names `admits(space, actor, invitations)`, `sim-core/src/plan/access.ts`; the call shape is the gate
// author's reading, recorded in the gate-author report):
//   admits(space, actor, invitations, plan): boolean — exported from src/index.ts.
//     space: a loaded Room, or a loaded Zone (a zone uses its room's groups, so `plan` is passed as the fourth argument for
//       the zone's room; a builder that does not need it may ignore it).
//     actor: { access: AccessClass, groups?: AccessGroup[] } — groups absent = exactly {access} (a legacy actor, §1.4).
//     invitations: room ids the actor holds an invitation for (a visitor via reception; a residential visitor's host unit).
//   loadPlan(json): a room keeps a stated group array as stated (rule 15); a class `access` is written as today.
// Room groups (computed here from the stated file, §1.4): a stated array as stated; else, for the new residential tags with
// no stated access, [resident, staff]; else the classes >= L (L = the loaded class) plus extra_groups[tag] (step 3: only
// parcel-room + courier).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as core from '../src/index';
import { loadPlan, type LoaderError, type Plan } from '../src/index';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const codesOf = (r: unknown) => (isErrors(r) ? [...new Set(r.map((e) => e.code))].sort() : []);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
const admits = (...a: unknown[]): boolean => {
  const f = (core as any).admits;
  if (typeof f !== 'function') throw new Error('admits is not exported from sim-core src/index.ts (spec §1.4)');
  return f(...a);
};

const CLASSES = ['public', 'occupant', 'invited', 'staff'] as const;
const rank = (c: string) => CLASSES.indexOf(c as any);
const NEW_TAGS = new Set(['laundry', 'garbage-room', 'bike-room', 'storage']);
const EXTRA: Record<string, string[]> = { 'parcel-room': ['courier'] };

/** The groups of a room (§1.4), from the stated file and the loaded class. */
function roomGroups(stated: any, loaded: any): string[] {
  if (Array.isArray(stated.access)) return [...stated.access];
  if (stated.access === undefined && NEW_TAGS.has(stated.tag)) return ['resident', 'staff'];
  const L = typeof stated.access === 'string' ? stated.access : loaded.access;
  return [...CLASSES.filter((c) => rank(c) >= rank(L)), ...(EXTRA[stated.tag] ?? [])];
}

/** Whole-file plans under fixtures/plans and fixtures/housing that load. */
function loadable(): { rel: string; raw: any; plan: Plan }[] {
  const out: { rel: string; raw: any; plan: Plan }[] = [];
  for (const dir of ['plans/', 'housing/']) for (const f of readdirSync(new URL(dir, FX)).filter((x) => x.endsWith('.json')).sort()) {
    const raw = fx(dir + f);
    if (!raw.schema_version || !Array.isArray(raw.rooms)) continue;
    const r = loadPlan(structuredClone(raw));
    if (!isErrors(r)) out.push({ rel: dir + f, raw, plan: r });
    else if (dir === 'housing/') throw new Error(`${dir + f} must load: ${errText(r)}`);
  }
  return out;
}

describe('P6 housing: access groups (spec §13 P6 "Housing (R14 step 3)", §1.4)', () => {
  it('access.groups_reproduce_legacy_ladder', () => {
    // (1) Every loadable fixtures/plans/*.json and fixtures/housing/*.json: every room and zone x actor classes public /
    // occupant / invited / staff, with and without an invitation: admits = room.access <= actor.access or invited.
    const plans = loadable();
    for (const need of ['housing/residential-typical.json', 'housing/open-plan-no-doors.json', 'housing/access-matrix.json', 'housing/kit-rooms.json'])
      expect(plans.map((p) => p.rel), `${need} loads`).toContain(need);
    let legacyChecks = 0, groupChecks = 0;
    for (const { rel, raw, plan } of plans) {
      for (const r of plan.rooms) {
        const s = raw.rooms.find((x: any) => x.id === r.id);
        const G = roomGroups(s, r);
        const legacy = !Array.isArray(s.access) && !(s.access === undefined && NEW_TAGS.has(s.tag));
        if (legacy) expect(Array.isArray((r as any).access), `${rel} rooms/${r.id}: a class access stays a class`).toBe(false);
        else if (Array.isArray(s.access)) expect((r as any).access, `${rel} rooms/${r.id}: a stated group array is kept as stated`).toEqual(s.access);
        for (const C of CLASSES) for (const inv of [false, true]) {
          const got = admits(r, { access: C }, inv ? [r.id] : [], plan);
          // Legacy rooms: exactly the ladder (G ∩ classes = classes >= L; no legacy actor holds resident / courier).
          if (legacy) { expect(got, `${rel} rooms/${r.id} (${r.access}) x ${C}${inv ? ' + invitation' : ''}: ladder`).toBe(rank(r.access as string) <= rank(C) || inv); legacyChecks++; }
          else { expect(got, `${rel} rooms/${r.id} (groups ${G}) x ${C}${inv ? ' + invitation' : ''}`).toBe(G.includes(C) || inv); groupChecks++; }
        }
      }
      for (const z of plan.zones) {
        const room = plan.rooms.find((r) => r.id === z.room)!;
        for (const C of CLASSES) for (const inv of [false, true]) {
          const want = admits(room, { access: C }, inv ? [room.id] : [], plan);
          expect(admits(z, { access: C }, inv ? [room.id] : [], plan), `${rel} zones/${z.id} x ${C}${inv ? ' + invitation' : ''}: its room's groups`).toBe(want);
        }
      }
    }
    expect(legacyChecks, 'legacy room x class checks').toBeGreaterThan(0);
    expect(groupChecks, 'group room x class checks (housing fixtures)').toBeGreaterThan(0);

    // (2) access-matrix.json: courier, resident, residential visitor and the four classes admitted exactly to meta.admitted
    // (hand, from the §1.4 groups); with an invitation for a room every actor is admitted to it.
    const AM = fx('housing/access-matrix.json'), M = AM.meta;
    const plan = loadPlan(structuredClone(AM));
    expect(isErrors(plan), `access-matrix loads (${errText(plan)})`).toBe(false);
    const p = plan as Plan;
    expect(p.rooms.map((r) => r.id).sort(), 'access-matrix rooms').toEqual(Object.keys(M.groups).sort());
    for (const r of p.rooms) expect(roomGroups(AM.rooms.find((x: any) => x.id === r.id), r).sort(), `rooms/${r.id}: groups (hand)`).toEqual([...M.groups[r.id]].sort());
    for (const [name, actor] of Object.entries<any>(M.actors)) {
      const got = p.rooms.filter((r) => admits(r, structuredClone(actor), [], p)).map((r) => r.id).sort();
      expect(got, `${name} (${JSON.stringify(actor)}): admitted rooms`).toEqual([...M.admitted[name]].sort());
      for (const r of p.rooms) expect(admits(r, structuredClone(actor), [r.id], p), `${name} with an invitation for ${r.id}`).toBe(true);
      const z = p.zones.find((x) => x.id === 'z-lobby-lounge')!;
      expect(admits(z, structuredClone(actor), [], p), `${name}: zone z-lobby-lounge = lobby`).toBe(M.admitted[name].includes('lobby'));
    }
    // The three §13 statements, read from the matrix.
    const def = (id: string) => !Array.isArray(AM.rooms.find((x: any) => x.id === id).access);
    const pub = p.rooms.filter((r) => def(r.id) && r.access === 'public').map((r) => r.id);
    expect(p.rooms.filter((r) => def(r.id) && admits(r, M.actors.courier, [], p)).map((r) => r.id).sort(), 'a courier: public rooms and the parcel room only').toEqual([...pub, 'parcel'].sort());
    for (const id of ['laundry', 'garbage', 'bike', 'storage']) expect(admits(p.rooms.find((r) => r.id === id)!, M.actors.resident, [], p), `a resident is admitted to ${id}`).toBe(true);
    expect(admits(p.rooms.find((r) => r.id === 'staffroom')!, M.actors.resident, [], p), 'a resident is not admitted to a staff room').toBe(false);
    const concierge = p.rooms.find((r) => r.id === 'concierge')!;
    for (const [name, actor] of Object.entries<any>(M.actors))
      expect(admits(concierge, actor, [], p), `concierge [visitor, courier] x ${name}`).toBe((actor.groups ?? [actor.access]).some((g: string) => ['visitor', 'courier'].includes(g)));

    // (3) E_ACCESS_GROUP, E_ZONE_OUTSIDE and E_ZONE_PROGRAMME each return their code.
    const patched = (patch: any) => {
      const j = structuredClone(AM);
      const arr = patch.room ? j.rooms : j.zones, id = patch.room ?? patch.zone;
      Object.assign(arr.find((x: any) => x.id === id), structuredClone(patch.set));
      return j;
    };
    for (const [code, c] of Object.entries<any>(M.errors))
      for (const patch of [c.patch, c.patch2].filter(Boolean)) {
        const r = loadPlan(patched(patch));
        expect(codesOf(r), `${code}: ${c.why} (${JSON.stringify(patch)})`).toEqual([code]);
      }
  });
});
