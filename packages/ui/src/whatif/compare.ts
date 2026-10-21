// What-if compare (spec §11.2 "Compare"; §11.1 "Normalisation and A/B"; owner 2026-10-20, elements): variant vs base in
// the A/B view (base = A), G and E on ONE shared numeric colour scale per channel. A side's domain comes from its values
// per 100 person-h of sampled presence; the shared domain is the union of the two sides' domains (lo = min, hi = max),
// never a per-side min–max. Tier 1 pairs the same walks, so B − A is the element's effect alone: a Δ map (diverging,
// symmetric) is offered for tier 1 only. Pure: no DOM.
import { gazeFaceArea, type GazeLevel, type Plan } from '@behavior-sim/sim-core';
import { exposureRows, floorPerM2, p98, perHundred, zoneRows } from '../gaze/derive';

/** One side of the comparison: its plan (base or applied variant) and one gaze level. */
export interface GazeSide { plan: Plan; level: GazeLevel }
export type Domain = [number, number];
/** The colour channels of each map (one domain each, used by both sides). */
export const G_CHANNELS = ['floor', 'wall'] as const;
export const E_CHANNELS = ['places', 'zones'] as const;
/** Domains per channel (keys: G_CHANNELS / E_CHANNELS). */
export interface VariantScale { G: Record<string, Domain>; E: Record<string, Domain> }

/** Wall and element faces per m² of their own area (an element face spans [bottom, min(top, ceiling)]) per 100 person-h. */
export function facesPerM2(s: GazeSide): Float64Array {
  const l = s.level, C = l.G.n_z * l.G.z_bin_m, k = perHundred(l);
  return Float64Array.from(l.G.faces, (f) => {
    let v = 0;
    for (let i = 0; i < f.z_bins.length; i++) v += f.z_bins[i];
    return (v / gazeFaceArea(s.plan, f, C)) * k;
  });
}

/**
 * One side's domain per channel, from its normalised values: G floor and walls 0 … their 98th percentile (one hot cell
 * does not wash out the map, as the Gaze tab), E desks / rooms and zone cells 0 … their maximum (passers' in-view time).
 * A heat ramp starts at zero, so lo = 0.
 */
export function sideDomain(s: GazeSide): VariantScale {
  const places = exposureRows(s.level, s.plan).map((r) => r.passersInView), zones = zoneRows(s.level).map((z) => z.inView);
  return {
    G: { floor: [0, p98(floorPerM2(s.level))], wall: [0, p98(facesPerM2(s))] },
    E: { places: [0, Math.max(0, ...places)], zones: [0, Math.max(0, ...zones)] },
  };
}

const union = (x: Domain, y: Domain): Domain => [Math.min(x[0], y[0]), Math.max(x[1], y[1])];

/** The shared colour domains of A (base) and B (variant): per channel, the union of the two sides' domains. */
export function variantScale(a: GazeSide, b: GazeSide): VariantScale {
  const da = sideDomain(a), db = sideDomain(b);
  return {
    G: { floor: union(da.G.floor, db.G.floor), wall: union(da.G.wall, db.G.wall) },
    E: { places: union(da.E.places, db.E.places), zones: union(da.E.zones, db.E.zones) },
  };
}

/** Tier-1 Δ (B − A) per floor cell, normalised; null when the two floors are not the same grid. */
export function floorDelta(a: GazeSide, b: GazeSide): Float64Array | null {
  const fa = a.level.G.floor, fb = b.level.G.floor;
  if (fa.cols !== fb.cols || fa.rows !== fb.rows || fa.x0 !== fb.x0 || fa.y0 !== fb.y0) return null;
  const A = floorPerM2(a.level), B = floorPerM2(b.level), out = new Float64Array(A.length);
  for (let i = 0; i < A.length; i++) out[i] = B[i] - A[i];
  return out;
}
/** Symmetric diverging domain [−m, m] of a Δ field (m = its 98th percentile of |Δ|). */
export function deltaDomain(d: ArrayLike<number>): Domain {
  const abs = Float64Array.from({ length: d.length }, (_, i) => Math.abs(d[i]));
  const m = Math.max(1e-12, p98(abs));
  return [-m, m];
}

/** Exposure of each desk / office / meeting room on both sides (per 100 person-h): the rows the E table lists. */
export function exposureChanges(a: GazeSide, b: GazeSide): { id: string; name: string; a: number; b: number; point: [number, number] }[] {
  const ra = new Map(exposureRows(a.level, a.plan).map((r) => [r.id, r])), rb = exposureRows(b.level, b.plan);
  return rb.map((r) => ({ id: r.id, name: r.name, a: ra.get(r.id)?.passersInView ?? 0, b: r.passersInView, point: r.point }))
    .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a) || (x.id < y.id ? -1 : 1));
}
