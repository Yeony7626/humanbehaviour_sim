// What-if variants (spec §11.2; owner 2026-10-20, elements; plan edits owner 2026-10-22, tier 2): a variant is an
// ordered list of edits on a base plan. Element ops (no `kind`) edit `obstacles[]` of the loaded plan; a variant with any
// plan edit (`kind`: room, door, target, zone, service_point) is applied to the **stated** file (§1.3 rule 12,
// `planEdits.ts`) and the result loaded. `applyVariant` gives the applied plan (a plan like any other: its own
// plan.hash), `walkHash` the projection of a plan the sim reads from its elements, `classifyVariant` the what-if tier.
// Vertical links, levels and entrances are not editable (a new plan option instead).
import { canonicalJson, hashOf, sha256Hex } from '../hash';
import { checkElements, isBlocking, resolveElement } from './elements';
import { applyElementEdit, type ElementEdit } from './elementEdits';
import { loadPlan } from './loader';
import { applyPlanEdits, isPlanEdit, type Dropped, type PlanEdit } from './planEdits';
import type { LoaderError, Obstacle, Plan } from './schema';

export type VariantEdit = ElementEdit | PlanEdit;

/** A `*.variant.json` file (§11.2). */
export interface Variant {
  /** "1.0" (checked by applyVariant). */ variant_version: string; id: string; name?: string;
  base: { plan_id: string; plan_hash: string };
  edits: VariantEdit[];
}

/** `variant_hash` = SHA-256 of the canonical JSON of { base_plan_hash, edits } (renaming does not rehash, §11.2). */
export const variantHash = (v: Pick<Variant, 'base' | 'edits'>) => sha256Hex(canonicalJson({ base_plan_hash: v.base.plan_hash, edits: v.edits }));

/**
 * The dropped target / zone ids (§11.2 derived rules 3–4) of an applied plan returned by `applyVariant`, kept beside the
 * plan (never in `plan.warnings`): `classifyVariant` lists them as W_VARIANT_TARGET_DROPPED / W_VARIANT_ZONE_DROPPED.
 */
const DROPPED = new WeakMap<Plan, Dropped>();
export const droppedOf = (applied: Plan): Dropped => DROPPED.get(applied) ?? { targets: [], zones: [] };

/**
 * Apply a variant's edits, in order (the base is never modified). Refuses a base whose plan.hash ≠
 * `variant.base.plan_hash` (`E_VARIANT_BASE`), an unknown or duplicate id (`E_VARIANT_ID`), a malformed edit
 * (`E_VARIANT_EDIT`), and returns the loader's errors on the result.
 * - Element-only variant: edits the loaded plan's elements (`stated` ignored). Element warnings are re-derived and, as in
 *   the loader, close `plan.warnings`, so the applied plan equals a reload of its exported file.
 * - Any plan edit: needs `stated` with hashOf(loadPlan(stated)) = base.plan_hash (`E_VARIANT_STATED`); the applied plan
 *   is `loadPlan` of `applyEditsStated(stated, edits)`.
 */
export function applyVariant(base: Plan, variant: Variant, stated?: unknown): Plan | LoaderError[] {
  const v = variant as Partial<Variant> | null;
  if (!v || v.variant_version !== '1.0' || !Array.isArray(v.edits) || !v.base) return [{ code: 'E_VARIANT_EDIT', message: 'not a variant file (variant_version "1.0", base, edits[] required)' }];
  if (v.base.plan_hash !== hashOf(base)) return [{ code: 'E_VARIANT_BASE', message: `variant ${v.id}: base plan_hash ${v.base.plan_hash} ≠ the open plan's ${hashOf(base)}` }];
  if (v.edits.some(isPlanEdit)) {
    const sp = stated === undefined || stated === null || typeof stated !== 'object' ? null : loadPlan(structuredClone(stated));
    if (!sp || Array.isArray(sp) || hashOf(sp) !== v.base.plan_hash)
      return [{ code: 'E_VARIANT_STATED', message: `variant ${v.id}: a plan edit needs the stated file of the base plan (${stated === undefined ? 'none given' : 'the given file loads to another plan'})` }];
    const r = applyPlanEdits(stated, v.edits);
    if (Array.isArray(r)) return r;
    const p = loadPlan(structuredClone(r.stated));
    if (Array.isArray(p)) return p;
    DROPPED.set(p, r.dropped);
    return p;
  }
  const errs: LoaderError[] = [];
  const obs: Obstacle[] = structuredClone(base.obstacles);
  const levels = new Set(base.levels.map((l) => l.id));
  v.edits.forEach((e, n) => { const x = applyElementEdit(obs, levels, e as ElementEdit, `edits[${n}]`); if (x) errs.push(x); });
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
  // count_lines left out (owner 2026-10-22, D1–D10, step 1): the model never reads them, so a count-line edit is sim_tier 1.
  const { warnings: _w, obstacles, count_lines: _c, ...rest } = plan;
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
  reasons.push(...planReasons(base, applied));
  const dr = DROPPED.get(applied);
  if (dr?.targets.length) reasons.push(`W_VARIANT_TARGET_DROPPED: ${dr.targets.length} stated target${dr.targets.length === 1 ? '' : 's'} dropped (room gone or its tag changed): ${dr.targets.join(', ')}`);
  if (dr?.zones.length) reasons.push(`W_VARIANT_ZONE_DROPPED: ${dr.zones.length} zone${dr.zones.length === 1 ? '' : 's'} dropped (centroid changed room): ${dr.zones.join(', ')}`);
  return { tier: t3 ? 3 : sim_tier, sim_tier, reasons };
}

/**
 * Plan-edit reasons (§11.2 tier 2): `<array>/<id>.<field>` per changed field of a loaded room, door, zone or service
 * point; `<array>/<id>: added` / `removed`; targets as counts (`targets/*: …`).
 */
function planReasons(base: Plan, applied: Plan): string[] {
  const out: string[] = [];
  for (const arr of ['rooms', 'doors', 'zones', 'service_points'] as const) {
    const A = new Map<string, Record<string, unknown>>((base[arr] as unknown as Record<string, unknown>[]).map((x) => [x.id as string, x]));
    const B = new Map<string, Record<string, unknown>>((applied[arr] as unknown as Record<string, unknown>[]).map((x) => [x.id as string, x]));
    for (const id of [...A.keys(), ...[...B.keys()].filter((k) => !A.has(k))]) {
      const a = A.get(id), b = B.get(id);
      if (!a) { out.push(`${arr}/${id}: added`); continue; }
      if (!b) { out.push(`${arr}/${id}: removed`); continue; }
      for (const f of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort())
        if (canonicalJson(a[f] ?? null) !== canonicalJson(b[f] ?? null))
          out.push(f === 'polygon' || f === 'segment' ? `${arr}/${id}.${f} changed` : `${arr}/${id}.${f}: ${show(a[f])} → ${show(b[f])}`);
    }
  }
  const TA = new Map(base.targets.map((t) => [t.id, t])), TB = new Map(applied.targets.map((t) => [t.id, t]));
  let added = 0, removed = 0, moved = 0;
  for (const [id, t] of TA) { const u = TB.get(id); if (!u) removed++; else if (canonicalJson(t) !== canonicalJson(u)) moved++; }
  for (const id of TB.keys()) if (!TA.has(id)) added++;
  if (added || removed || moved) out.push(`targets/*: ${[added && `${added} added`, removed && `${removed} removed`, moved && `${moved} changed`].filter(Boolean).join(', ')} (${base.targets.length} → ${applied.targets.length})`);
  return out;
}
