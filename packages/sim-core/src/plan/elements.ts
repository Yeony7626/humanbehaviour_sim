// Elements (spec §1.2 `obstacles[]`, §1.3 rules 10–11; owner 2026-10-20, elements). The loader keeps every entry exactly
// as stated (rule 10); this module is the derived view every reader uses: defaults (`resolveElement`), sight transmission
// τ(z) (read only by the gaze pass, §11.1), "blocking" (read by the walk grid, the perch lattice and VGA, §7, §8) and the
// rule-11 checks. `name` / `category` are never read here or by any other model code.
import { distPointSeg, edges, pointInPolygon, type Pt, type Seg } from '../geom';
import {
  ELEMENT_USE, ELEMENT_WALK, SEE_THROUGH,
  type ElementUse, type ElementWalk, type LoaderError, type Obstacle, type SeeThrough,
} from './schema';

/** Default `height_m` when a file omits it: `gaze.furniture_top_m` (§2.7, 0.75 m). */
export const FURNITURE_TOP_M = 0.75;
/** Default drawing thickness of a segment element [m] (§1.2). */
export const SEGMENT_THICKNESS_M = 0.1;
/** Head clearance below which a passable element that blocks sight draws `W_PASSABLE_LOW` (§1.2, A). */
export const PASSABLE_CLEAR_M = 2.0;

/** An element with every default resolved (§1.2). Geometry is exactly one of `polygon` / `segment`. */
export interface ResolvedElement {
  id: string; level: string; polygon?: Pt[]; segment?: Seg;
  thickness_m: number; height_m: number; bottom_m: number;
  see_through: SeeThrough; band_m?: [number, number]; transmission?: number;
  walk: ElementWalk; use: ElementUse; capacity?: number;
  name?: string; category?: string;
}

/** The derived view of one `obstacles[]` entry (§1.3 rule 10): defaults filled, the entry itself untouched. */
export function resolveElement(o: Obstacle, furnitureTop = FURNITURE_TOP_M): ResolvedElement {
  const r: ResolvedElement = {
    id: o.id, level: o.level,
    thickness_m: o.thickness_m ?? SEGMENT_THICKNESS_M,
    height_m: typeof o.height_m === 'number' && o.height_m > 0 ? o.height_m : furnitureTop,
    bottom_m: o.bottom_m ?? 0,
    see_through: o.see_through ?? 'solid',
    walk: o.walk ?? 'blocks',
    use: o.use ?? 'none',
  };
  if (o.polygon) r.polygon = o.polygon;
  if (o.segment) r.segment = o.segment;
  if (o.band_m) r.band_m = o.band_m;
  if (o.transmission !== undefined) r.transmission = o.transmission;
  if (o.capacity !== undefined) r.capacity = o.capacity;
  if (o.name !== undefined) r.name = o.name;
  if (o.category !== undefined) r.category = o.category;
  return r;
}

/** Walk = "blocks" (the default): read by the walk grid, the perch lattice and VGA; a passable element is invisible to all three. */
export const isBlocking = (o: Pick<Obstacle, 'walk'>) => (o.walk ?? 'blocks') === 'blocks';

/**
 * Sight transmission τ(z) where a sightline crosses the element at height z (§1.2): 1 outside [bottom_m, height_m];
 * inside it solid 0 · glazed 1 · frosted 0 in [z0, z1] (inclusive), 1 elsewhere · perforated `transmission`.
 */
export function tauAt(e: ResolvedElement, z: number): number {
  if (z < e.bottom_m || z > e.height_m) return 1;
  switch (e.see_through) {
    case 'solid': return 0;
    case 'glazed': return 1;
    case 'frosted': return e.band_m && z >= e.band_m[0] && z <= e.band_m[1] ? 0 : 1;
    case 'perforated': return e.transmission ?? 1;
  }
}

/** τ ≡ 1 at every height: the element never changes a sightline (glazed, or perforated with t = 1). */
export const isTransparent = (e: ResolvedElement) => e.see_through === 'glazed' || (e.see_through === 'perforated' && (e.transmission ?? 1) >= 1);

/** Smallest τ over the heights [z0, z1] ∩ [bottom_m, height_m] (1 when they do not meet). */
export function minTau(e: ResolvedElement, z0: number, z1: number): number {
  const lo = Math.max(z0, e.bottom_m), hi = Math.min(z1, e.height_m);
  if (lo > hi) return 1;
  switch (e.see_through) {
    case 'solid': return 0;
    case 'glazed': return 1;
    case 'frosted': return e.band_m && e.band_m[0] <= hi && e.band_m[1] >= lo ? 0 : 1;
    case 'perforated': return e.transmission ?? 1;
  }
}

/** Heights where τ changes (bottom, top, band ends): the breakpoints of the gaze pass's elevation split. */
export function tauBreaks(e: ResolvedElement): number[] {
  return e.see_through === 'frosted' && e.band_m ? [e.bottom_m, e.height_m, e.band_m[0], e.band_m[1]] : [e.bottom_m, e.height_m];
}

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isPt = (p: unknown): p is Pt => Array.isArray(p) && p.length === 2 && p.every(num);

/**
 * §1.3 rule 11 on one `obstacles[]` array: `E_ELEMENT_GEOMETRY` (exactly one of polygon / segment; polygon ≥ 3 points;
 * segment of two points, length > ε), `E_ELEMENT_OUTSIDE` (both segment ends inside one room polygon of its level or on
 * its boundary within ε), `E_ELEMENT_FIELD` (a field out of range, or `band_m` / `transmission` / `capacity` stated
 * without the matching `see_through` / `use`, or missing where required), and the warning `W_PASSABLE_LOW`.
 * Rule 1 (level exists, ids unique) is the loader's.
 */
export function checkElements(obstacles: readonly Obstacle[], rooms: readonly { level: string; polygon: Pt[] }[], eps: number): { errors: LoaderError[]; warnings: string[] } {
  const errors: LoaderError[] = [], warnings: string[] = [];
  for (const o of obstacles) {
    const at = `obstacles/${o.id}`;
    const field = (msg: string) => errors.push({ code: 'E_ELEMENT_FIELD', message: `${at}: ${msg}` });
    const hasP = o.polygon !== undefined, hasS = o.segment !== undefined;
    if (hasP === hasS) { errors.push({ code: 'E_ELEMENT_GEOMETRY', message: `${at}: exactly one of polygon or segment` }); continue; }
    if (hasP && !(Array.isArray(o.polygon) && o.polygon.length >= 3 && o.polygon.every(isPt))) {
      errors.push({ code: 'E_ELEMENT_GEOMETRY', message: `${at}: polygon needs ≥ 3 [x,y]` }); continue;
    }
    if (hasS) {
      const s = o.segment as unknown;
      if (!(Array.isArray(s) && s.length === 2 && s.every(isPt))) { errors.push({ code: 'E_ELEMENT_GEOMETRY', message: `${at}: segment needs [[x1,y1],[x2,y2]]` }); continue; }
      const [a, b] = o.segment!;
      if (!(Math.hypot(b[0] - a[0], b[1] - a[1]) > eps)) { errors.push({ code: 'E_ELEMENT_GEOMETRY', message: `${at}: segment length ≤ ε` }); continue; }
      const inOrOn = (p: Pt, poly: Pt[]) => pointInPolygon(p, poly) || edges(poly).some((e) => distPointSeg(p, e) <= eps);
      if (!rooms.some((r) => r.level === o.level && inOrOn(a, r.polygon) && inOrOn(b, r.polygon)))
        errors.push({ code: 'E_ELEMENT_OUTSIDE', message: `${at}: both segment ends must lie in one room of level ${o.level} (or on its boundary)` });
    }
    if (o.thickness_m !== undefined && !(num(o.thickness_m) && o.thickness_m > 0)) field('thickness_m must be > 0');
    if (o.height_m !== undefined && !(num(o.height_m) && o.height_m > 0)) field('height_m must be > 0');
    const e = resolveElement(o);
    if (o.bottom_m !== undefined && !(num(o.bottom_m) && o.bottom_m >= 0 && o.bottom_m < e.height_m)) field('bottom_m must be ≥ 0 and < height_m');
    if (o.see_through !== undefined && !SEE_THROUGH.includes(o.see_through)) field(`unknown see_through "${o.see_through}"`);
    if (o.walk !== undefined && !ELEMENT_WALK.includes(o.walk)) field(`unknown walk "${o.walk}"`);
    if (o.use !== undefined && !ELEMENT_USE.includes(o.use)) field(`unknown use "${o.use}"`);
    if (o.name !== undefined && typeof o.name !== 'string') field('name must be text');
    if (o.category !== undefined && typeof o.category !== 'string') field('category must be text');
    // req iff
    if (e.see_through === 'frosted') {
      const bm = o.band_m as unknown;
      if (bm === undefined) field('frosted needs band_m');
      else if (!(Array.isArray(bm) && bm.length === 2 && bm.every(num) && e.bottom_m <= bm[0] && bm[0] < bm[1] && bm[1] <= e.height_m)) field('band_m must be [z0, z1] with bottom_m ≤ z0 < z1 ≤ height_m');
    } else if (o.band_m !== undefined) field('band_m stated without see_through "frosted"');
    if (e.see_through === 'perforated') {
      if (o.transmission === undefined) field('perforated needs transmission');
      else if (!(num(o.transmission) && o.transmission >= 0 && o.transmission <= 1)) field('transmission must be in [0, 1]');
    } else if (o.transmission !== undefined) field('transmission stated without see_through "perforated"');
    if (e.use === 'seat' || e.use === 'gathering') {
      if (o.capacity === undefined) { if (e.use === 'seat') field('use "seat" needs capacity'); }
      else if (!(Number.isInteger(o.capacity) && o.capacity >= 1)) field('capacity must be an integer ≥ 1');
    } else if (o.capacity !== undefined) field('capacity stated without use "seat" or "gathering"');
    // W_PASSABLE_LOW: the user asserts people walk through it, yet it blocks some sight below head clearance.
    // "Below 2.0 m" is half-open: a frosted band starting exactly at 2.0 m does not count.
    const lowTau = e.see_through === 'frosted' ? (e.band_m && e.band_m[0] < PASSABLE_CLEAR_M ? 0 : 1) : minTau(e, e.bottom_m, Math.min(e.height_m, PASSABLE_CLEAR_M));
    if (e.walk === 'passable' && e.bottom_m < PASSABLE_CLEAR_M && lowTau < 1)
    {
      const lo = e.see_through === 'frosted' && e.band_m ? Math.max(e.bottom_m, e.band_m[0]) : e.bottom_m;
      const hi = Math.min(PASSABLE_CLEAR_M, e.height_m, e.see_through === 'frosted' && e.band_m ? e.band_m[1] : Infinity);
      warnings.push(`W_PASSABLE_LOW ${at}: walk-through, but ${e.see_through === 'perforated' ? 'screens' : 'blocks'} sight between ${lo} m and ${hi} m, below the ${PASSABLE_CLEAR_M} m head clearance`);
    }
  }
  return { errors, warnings };
}
