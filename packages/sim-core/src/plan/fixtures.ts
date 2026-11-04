// Washroom use and fixtures (spec §1.2 "Washroom use and fixtures", §9.1 C5, §11.7 "Code minimum"; owner 2026-11-03,
// model fixes). Derived views only: nothing here writes into the loaded plan, so `plan.hash` and `walkHash` hold.
import { area, pointInPolygon } from '../geom';
import { isOfficeAnchor } from '../population/occupancy';
import type { FixtureKind, Plan, Room, WcUse } from './schema';

/** Fixture kinds that form a group (one server per fixture, §9.1 C5), in group order; lavatories are counted, not simulated. */
export const GROUP_KINDS: readonly FixtureKind[] = ['wc', 'urinal', 'drink', 'microwave'];
/** Kinds legal in a `wc` room / a `cafe-kitchen` room (§1.2, `E_FIXTURE`). */
export const WC_FIXTURES: readonly FixtureKind[] = ['wc', 'urinal', 'lavatory'];
export const CAFE_FIXTURES: readonly FixtureKind[] = ['drink', 'microwave'];

/**
 * `wcUse(room)` (§1.2): the stated `wc_use`; else from the label, case-insensitive: women|woman|ladies|female → women,
 * else \bmen\b|\bman\b|gents|\bmale\b → men, else all (A).
 */
export function wcUse(room: Room): WcUse {
  if (room.wc_use !== undefined) return room.wc_use;
  const l = (room.label ?? '').toLowerCase();
  if (/women|woman|ladies|female/.test(l)) return 'women';
  if (/\bmen\b|\bman\b|gents|\bmale\b/.test(l)) return 'men';
  return 'all';
}

/** One fixture group (§9.1 C5): "<room id>/<kind>", its room index and its fixture target indices in plan order. */
export interface FixtureGroup { id: string; room: number; kind: FixtureKind; fixtures: number[] }

const groupCache = new WeakMap<object, FixtureGroup[]>();
/**
 * `fixtureGroups(plan)` (§9.1 C5, §5): per `wc` room its `wc` stalls and its `urinal`s, per café its `drink` and its
 * `microwave` fixtures; in level, room and kind order (wc, urinal, drink, microwave). Never written into service_points.
 */
export function fixtureGroups(plan: Plan): FixtureGroup[] {
  let out = groupCache.get(plan);
  if (out) return out;
  out = [];
  for (const l of plan.levels) plan.rooms.forEach((r, ri) => {
    if (r.level !== l.id || (r.tag !== 'wc' && r.tag !== 'cafe-kitchen')) return;
    for (const kind of GROUP_KINDS) {
      const fixtures = plan.targets.map((t, i) => (t.room === r.id && t.fixture === kind ? i : -1)).filter((i) => i >= 0);
      if (fixtures.length) out!.push({ id: `${r.id}/${kind}`, room: ri, kind, fixtures });
    }
  });
  groupCache.set(plan, out);
  return out;
}

/** A `wc` room with a stated `wc` or `urinal` fixture (else its visitors use `placesOf` lattice places, §1.2). */
export const hasWcFixtures = (plan: Plan, room: Room) => plan.targets.some((t) => t.room === room.id && (t.fixture === 'wc' || t.fixture === 'urinal'));

export { WC_PLACE_M2 } from './places'; // WC lattice place area (§1.2, A): the library's WC ceiling (5 m²)

// ---- Code minimum (§11.7, static, A inputs; owner Q9) ----
/** VBBL Table 3.1.17.1 office occupant load (WK4 [s] → A); this check only, never expected occupancy (§2b). */
export const CODE_OFFICE_M2_PER_PERSON = 9.3;

/** WCs per sex, VBBL 2019 / NBC Table 3.7.2.2.-B (WK1 WK2): 1–25 → 1 · 26–50 → 2 · 51–100 → 3 · + 1 per further 50 (A). */
export function wcsPerSex(persons: number): number {
  if (!(persons > 0)) return 0;
  if (persons <= 25) return 1;
  if (persons <= 50) return 2;
  if (persons <= 100) return 3;
  return 3 + Math.ceil((persons - 100) / 50);
}

export interface DrawnFixtures { wc: number; urinal: number; lavatory: number }
export interface CodeMinimumRow {
  level: string; office_area_m2: number; L: number; persons_per_sex: number; wcs_per_sex: number; urinals_max: number; lavatories_per_sex: number;
  /** The drawn fixtures of the level's WC rooms by `wcUse` (an "all" room counts for both). */
  drawn: { women: DrawnFixtures; men: DrawnFixtures };
}

/**
 * `codeMinimum(plan)` (§11.7): per level with office-anchor rooms, L = ⌈Σ area ÷ 9.30⌉, persons per sex ⌈L / 2⌉
 * (3.7.2.2.(1)), WCs per sex (Table B), urinals may replace up to ⅔ of the men's WCs (3.7.2.2.(5)), lavatories 1 per room
 * with 1–2 WCs or urinals + 1 per further 2 (3.7.2.3.(1)); shown beside the drawn fixtures. VBBL 2025 = VBBL 2019 (A).
 */
export function codeMinimum(plan: Plan): CodeMinimumRow[] {
  const out: CodeMinimumRow[] = [];
  for (const l of plan.levels) {
    const offices = plan.rooms.filter((r) => r.level === l.id && isOfficeAnchor(r));
    if (!offices.length) continue;
    const office_area_m2 = offices.reduce((s, r) => s + area(r.polygon), 0);
    const L = Math.ceil(office_area_m2 / CODE_OFFICE_M2_PER_PERSON - 1e-9);
    const persons_per_sex = Math.ceil(L / 2);
    const wcs_per_sex = wcsPerSex(persons_per_sex);
    const urinals_max = Math.floor((2 * wcs_per_sex) / 3 + 1e-9);
    const lavatories_per_sex = wcs_per_sex > 0 ? 1 + Math.ceil(Math.max(0, wcs_per_sex - 2) / 2) : 0;
    const drawn = { women: { wc: 0, urinal: 0, lavatory: 0 }, men: { wc: 0, urinal: 0, lavatory: 0 } };
    for (const r of plan.rooms) {
      if (r.level !== l.id || r.tag !== 'wc') continue;
      const u = wcUse(r);
      for (const t of plan.targets) {
        if (t.room !== r.id || (t.fixture !== 'wc' && t.fixture !== 'urinal' && t.fixture !== 'lavatory')) continue;
        if (u !== 'men') drawn.women[t.fixture]++;
        if (u !== 'women') drawn.men[t.fixture]++;
      }
    }
    out.push({ level: l.id, office_area_m2, L, persons_per_sex, wcs_per_sex, urinals_max, lavatories_per_sex, drawn });
  }
  return out;
}

/**
 * §9.1 C5 privacy (owner 2026-11-03, A): "located in a wc room" = the float32 position (as recorded in a frame) lies in a
 * `wc` room polygon on the actor's level. Null on a plan without wc rooms (nothing is skipped; legacy runs unchanged).
 */
const locCache = new WeakMap<object, ((level: number, x: number, y: number) => boolean) | null>();
export function wcLocator(plan: Plan): ((level: number, x: number, y: number) => boolean) | null {
  if (locCache.has(plan)) return locCache.get(plan)!;
  const f = makeLocator(plan);
  locCache.set(plan, f);
  return f;
}
function makeLocator(plan: Plan): ((level: number, x: number, y: number) => boolean) | null {
  const byLevel = plan.levels.map((l) => plan.rooms.filter((r) => r.tag === 'wc' && r.level === l.id).map((r) => r.polygon));
  if (!byLevel.some((x) => x.length)) return null;
  return (level, x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const p: [number, number] = [Math.fround(x), Math.fround(y)];
    return (byLevel[level] ?? []).some((poly) => pointInPolygon(p, poly));
  };
}
