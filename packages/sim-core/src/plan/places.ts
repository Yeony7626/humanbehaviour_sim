// Places of a destination space (spec §1.2 "Places of a destination space"; owner 2026-10-22, D1–D10, step 3). A derived
// view: it writes nothing into the loaded plan, so the §1.2 auto-generation list, `plan.hash` and `walkHash` are unchanged.
// The places are the stated or auto-generated targets inside the room or zone. With none, a programme zone or a room tagged
// parcel-room / laundry / garbage-room / bike-room / storage gets n = max(1, ⌊area ÷ place_m2⌋) points on the §1.2 lattice
// (inset 0.6 m), type equipment, except in zones whose programme's target type is seat. They are not `targets[]`.
import { area, centroid, pointInPolygon, type Pt } from '../geom';
import type { Plan, ProgrammeTag, TargetType } from './schema';
import { hexLattice } from './targets';
import { LIBRARY } from '../programmes/library';
import { ceilings, placeM2, tagDefaults } from '../programmes/views';

/** WC lattice place area (§1.2, A): the library's WC ceiling, "one fixture per 5–10 m²". */
export const WC_PLACE_M2: number = ceilings(LIBRARY).wc ?? 5;

export type SpaceRef = { kind: 'room' | 'zone'; id: string };
/** One place: its point, its target id when it is a target, its type. */
export interface PlaceOf { point: Pt; target?: string; type: TargetType }

/** Room tags that get lattice places when they have no targets (§1.2). */
export const LATTICE_TAGS: ReadonlySet<ProgrammeTag> = new Set(['parcel-room', 'laundry', 'garbage-room', 'bike-room', 'storage']);
const DEFAULTS = tagDefaults(LIBRARY);

const cache = new WeakMap<object, Map<string, PlaceOf[]>>();

/** `placesOf(plan, space)` (§1.2). Unknown space → []. Cached per loaded plan (the plan is never mutated). */
export function placesOf(plan: Plan, space: SpaceRef): PlaceOf[] {
  let m = cache.get(plan);
  if (!m) { m = new Map(); cache.set(plan, m); }
  const key = `${space.kind}:${space.id}`;
  let out = m.get(key);
  if (!out) { out = compute(plan, space); m.set(key, out); }
  return out;
}

function compute(plan: Plan, space: SpaceRef): PlaceOf[] {
  if (space.kind === 'room') {
    const r = plan.rooms.find((x) => x.id === space.id);
    if (!r) return [];
    // §1.2 (owner 2026-11-03, model fixes C5): a wc room with no stated wc / urinal fixture gets max(1, ⌊area ÷ 5⌋)
    // lattice places (WC_PLACE_M2, A), type equipment, standing; derived only.
    if (r.tag === 'wc' && !plan.targets.some((t) => t.room === r.id && (t.fixture === 'wc' || t.fixture === 'urinal'))) return lattice(r.polygon, WC_PLACE_M2, 'equipment');
    const ts = plan.targets.filter((t) => t.room === r.id).map((t): PlaceOf => ({ point: t.point, target: t.id, type: t.type }));
    if (ts.length || !LATTICE_TAGS.has(r.tag)) return ts;
    return lattice(r.polygon, placeM2(LIBRARY, r.tag), 'equipment');
  }
  const z = plan.zones.find((x) => x.id === space.id);
  if (!z) return [];
  const ts = plan.targets.filter((t) => t.room === z.room && t.level === z.level && pointInPolygon(t.point, z.polygon)).map((t): PlaceOf => ({ point: t.point, target: t.id, type: t.type }));
  if (ts.length || !z.programme) return ts;
  return lattice(z.polygon, placeM2(LIBRARY, z.programme), DEFAULTS[z.programme]?.target === 'seat' ? 'seat' : 'equipment');
}

function lattice(poly: Pt[], m2: number, type: TargetType): PlaceOf[] {
  const n = Math.max(1, Math.floor(area(poly) / m2 + 1e-9));
  const pts = hexLattice(poly, n);
  // A space too narrow for the 0.6 m inset keeps one place at its centroid (A).
  return (pts.length ? pts : [centroid(poly)]).map((p) => ({ point: [p[0], p[1]] as Pt, type }));
}
