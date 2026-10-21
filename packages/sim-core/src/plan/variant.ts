// What-if variants (spec §11.2; owner 2026-10-20, elements): a variant is an ordered list of element edits on a base
// plan. `applyVariant` gives the applied plan (a plan like any other: its own plan.hash), `walkHash` the projection of a
// plan the sim reads from its elements, `classifyVariant` the what-if tier. Rooms, doors, targets, zones, entrances and
// links are not editable in a variant (a new plan instead).
import { centroid, type Pt } from '../geom';
import { canonicalJson, hashOf, sha256Hex } from '../hash';
import { checkElements, isBlocking, resolveElement } from './elements';
import type { LoaderError, Obstacle, Plan } from './schema';

export type VariantEdit =
  | { op: 'add'; element: Obstacle }
  | { op: 'remove'; id: string }
  | { op: 'modify'; id: string; set: Partial<Omit<Obstacle, 'id' | 'level' | 'polygon' | 'segment'>>; unset?: string[] }
  | { op: 'move'; id: string; translate: [number, number]; rotate_deg?: number; about?: [number, number] };

/** A `*.variant.json` file (§11.2). */
export interface Variant {
  /** "1.0" (checked by applyVariant). */ variant_version: string; id: string; name?: string;
  base: { plan_id: string; plan_hash: string };
  edits: VariantEdit[];
}

/** Fields a `modify` edit may not set or unset (identity and geometry: use `move`, or remove + add). */
const FIXED = ['id', 'level', 'polygon', 'segment'];

/** `variant_hash` = SHA-256 of the canonical JSON of { base_plan_hash, edits } (renaming does not rehash, §11.2). */
export const variantHash = (v: Pick<Variant, 'base' | 'edits'>) => sha256Hex(canonicalJson({ base_plan_hash: v.base.plan_hash, edits: v.edits }));

/** Rotate p about c by a (rad), then translate by d. */
function place(p: Pt, c: Pt, cos: number, sin: number, d: [number, number]): Pt {
  if (cos === 1 && sin === 0) return [p[0] + d[0], p[1] + d[1]];
  const x = p[0] - c[0], y = p[1] - c[1];
  return [c[0] + x * cos - y * sin + d[0], c[1] + x * sin + y * cos + d[1]];
}

/**
 * Apply a variant's edits, in order, to a copy of the base's elements (the base is never modified). Refuses a base whose
 * plan.hash ≠ `variant.base.plan_hash` (`E_VARIANT_BASE`), an unknown or duplicate id (`E_VARIANT_ID`), a malformed edit
 * (`E_VARIANT_EDIT`), and returns the loader's element errors (§1.3 rules 1, 11) on the result. Element warnings are
 * re-derived and, as in the loader, close `plan.warnings`, so the applied plan equals a reload of its exported file.
 */
export function applyVariant(base: Plan, variant: Variant): Plan | LoaderError[] {
  const v = variant as Partial<Variant> | null;
  if (!v || v.variant_version !== '1.0' || !Array.isArray(v.edits) || !v.base) return [{ code: 'E_VARIANT_EDIT', message: 'not a variant file (variant_version "1.0", base, edits[] required)' }];
  if (v.base.plan_hash !== hashOf(base)) return [{ code: 'E_VARIANT_BASE', message: `variant ${v.id}: base plan_hash ${v.base.plan_hash} ≠ the open plan's ${hashOf(base)}` }];
  const errs: LoaderError[] = [];
  const obs: Obstacle[] = structuredClone(base.obstacles);
  const levels = new Set(base.levels.map((l) => l.id));
  const at = (id: unknown) => obs.findIndex((o) => o.id === id);
  v.edits.forEach((e, n) => {
    const where = `edits[${n}]`;
    switch (e?.op) {
      case 'add': {
        const el = e.element;
        if (!el || typeof el.id !== 'string') { errs.push({ code: 'E_VARIANT_EDIT', message: `${where}: add needs an element with an id` }); return; }
        if (at(el.id) >= 0) { errs.push({ code: 'E_VARIANT_ID', message: `${where}: id ${el.id} already in obstacles[]` }); return; }
        if (!levels.has(el.level)) { errs.push({ code: 'E_LEVEL', message: `${where}: obstacles/${el.id}: level "${el.level}" not in levels[]` }); return; }
        obs.push(structuredClone(el));
        return;
      }
      case 'remove': {
        const i = at(e.id);
        if (i < 0) { errs.push({ code: 'E_VARIANT_ID', message: `${where}: no element ${e.id}` }); return; }
        obs.splice(i, 1);
        return;
      }
      case 'modify': {
        const i = at(e.id);
        if (i < 0) { errs.push({ code: 'E_VARIANT_ID', message: `${where}: no element ${e.id}` }); return; }
        const keys = [...Object.keys(e.set ?? {}), ...(e.unset ?? [])];
        const bad = keys.filter((k) => FIXED.includes(k));
        if (bad.length) { errs.push({ code: 'E_VARIANT_EDIT', message: `${where}: modify cannot change ${bad.join(', ')} (use move, or remove + add)` }); return; }
        const o = obs[i] as unknown as Record<string, unknown>;
        for (const [k, val] of Object.entries(e.set ?? {})) o[k] = structuredClone(val);
        for (const k of e.unset ?? []) delete o[k];
        return;
      }
      case 'move': {
        const i = at(e.id);
        if (i < 0) { errs.push({ code: 'E_VARIANT_ID', message: `${where}: no element ${e.id}` }); return; }
        const d = e.translate, rot = e.rotate_deg ?? 0;
        if (!Array.isArray(d) || d.length !== 2 || !d.every(Number.isFinite) || !Number.isFinite(rot)) { errs.push({ code: 'E_VARIANT_EDIT', message: `${where}: move needs translate [dx, dy] (and a finite rotate_deg)` }); return; }
        const o = obs[i], a = (rot * Math.PI) / 180, cos = rot === 0 ? 1 : Math.cos(a), sin = rot === 0 ? 0 : Math.sin(a);
        if (o.polygon) {
          const c = e.about ?? centroid(o.polygon);
          o.polygon = o.polygon.map((p) => place(p, c, cos, sin, d));
        } else if (o.segment) {
          const [p, q] = o.segment, c: Pt = e.about ?? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          o.segment = [place(p, c, cos, sin, d), place(q, c, cos, sin, d)];
        }
        return;
      }
      default:
        errs.push({ code: 'E_VARIANT_EDIT', message: `${where}: unknown op ${(e as { op?: unknown })?.op}` });
    }
  });
  if (errs.length) return errs;
  const ids = new Set<string>();
  for (const o of obs) { if (ids.has(o.id)) errs.push({ code: 'E_DUPLICATE_ID', message: `obstacles: duplicate id ${o.id}` }); ids.add(o.id); }
  const el = checkElements(obs, base.rooms, base.epsilon_m);
  errs.push(...el.errors);
  if (errs.length) return errs;
  return { ...base, obstacles: obs, warnings: [...base.warnings.filter((w) => !w.startsWith('W_PASSABLE_LOW')), ...el.warnings] };
}

/**
 * The walk projection (§11.2): SHA-256 of the canonical JSON of the loaded plan with `obstacles[]` replaced by the
 * blocking entries only, in file order, each reduced to {level, polygon | segment}, and `warnings` left out. Everything
 * the sim reads from elements (§7 walk grid and VGA, §8 perch lattice) is in it.
 */
export function walkHash(plan: Plan): string {
  const { warnings: _w, obstacles, ...rest } = plan;
  const blocking = obstacles.filter(isBlocking).map((o) => (o.polygon ? { level: o.level, polygon: o.polygon } : { level: o.level, segment: o.segment }));
  return hashOf({ ...rest, obstacles: blocking });
}

export interface VariantClass { tier: 0 | 1 | 2 | 3; sim_tier: 0 | 1 | 2; reasons: string[] }
/** What a tier means to the user (§11.2 "UI contract"). */
export const TIER_TEXT = { 0: 'same as base', 1: 'sight only — instant re-gaze', 2: 're-run needed', 3: 'use not simulated yet' } as const;

const show = (v: unknown) => (v === undefined ? '—' : typeof v === 'string' ? v : canonicalJson(v));

/**
 * The what-if tier of an applied plan against its base (§11.2), computed on the applied plan: sim_tier 0 when plan.hash
 * is equal, 1 ("sight only") when walkHash is equal, else 2 ("movement"); tier 3 when an entry's resolved use / capacity
 * differs or an entry with use ≠ "none" is added, removed or moved, else sim_tier. `reasons` names each changed element
 * id and field.
 */
export function classifyVariant(base: Plan, applied: Plan): VariantClass {
  const sim_tier: 0 | 1 | 2 = hashOf(base) === hashOf(applied) ? 0 : walkHash(base) === walkHash(applied) ? 1 : 2;
  const reasons: string[] = [];
  let t3 = false;
  const A = new Map(base.obstacles.map((o, i) => [o.id, { o, i }])), B = new Map(applied.obstacles.map((o, i) => [o.id, { o, i }]));
  const ids = [...A.keys(), ...[...B.keys()].filter((id) => !A.has(id))];
  // File position counts (walkHash keeps file order): compare positions among the ids both plans hold.
  const common = ids.filter((id) => A.has(id) && B.has(id));
  const rankA = new Map([...common].sort((x, y) => A.get(x)!.i - A.get(y)!.i).map((id, k) => [id, k]));
  const rankB = new Map([...common].sort((x, y) => B.get(x)!.i - B.get(y)!.i).map((id, k) => [id, k]));
  for (const id of ids) {
    const a = A.get(id)?.o, b = B.get(id)?.o;
    if (!a) { reasons.push(`${id}: added`); if (resolveElement(b!).use !== 'none') t3 = true; continue; }
    if (!b) { reasons.push(`${id}: removed`); if (resolveElement(a).use !== 'none') t3 = true; continue; }
    const ra = a as unknown as Record<string, unknown>, rb = b as unknown as Record<string, unknown>;
    const fields = [...new Set([...Object.keys(ra), ...Object.keys(rb)])].sort().filter((k) => canonicalJson(ra[k] ?? null) !== canonicalJson(rb[k] ?? null));
    for (const f of fields)
      reasons.push(f === 'polygon' || f === 'segment' ? `${id}: ${f} moved` : `${id}: ${f} ${show(ra[f])} → ${show(rb[f])}`);
    if (rankA.get(id) !== rankB.get(id)) reasons.push(`${id}: position in obstacles[] changed`);
    const ea = resolveElement(a), eb = resolveElement(b);
    if (ea.use !== eb.use || (ea.capacity ?? null) !== (eb.capacity ?? null)) t3 = true;
    if ((fields.includes('polygon') || fields.includes('segment')) && (ea.use !== 'none' || eb.use !== 'none')) t3 = true;
  }
  return { tier: t3 ? 3 : sim_tier, sim_tier, reasons };
}
