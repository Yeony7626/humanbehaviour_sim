// What-if model (spec §11.2; owner 2026-10-20, elements): a variant is an ordered edit list on the open plan's elements.
// Pure helpers (Node-testable): place an element from a preset, append an edit, evaluate (apply + classify), hit-test,
// the variant file and the applied plan.json, and a small IndexedDB store keyed by variant_hash. No DOM except the
// IndexedDB wrapper, which turns into "no saved variants" where IndexedDB is missing.
import {
  applyPlanEdits, applyVariant, centroid, classifyVariant, droppedOf, hashOf, isPlanEdit, variantHash, type Dropped,
  type LoaderError, type Obstacle, type Plan, type Variant, type VariantClass, type VariantEdit,
} from '@behavior-sim/sim-core';
import type { ElementPreset } from './presets';
import type { SuggestOrigin } from './suggest/record';

type Pt = [number, number];

/** A fresh variant of the open plan. */
export function emptyVariant(base: Plan, id = 'variant-1', name = 'Variant 1'): Variant {
  return { variant_version: '1.0', id, name, base: { plan_id: base.id, plan_hash: hashOf(base) }, edits: [] };
}

/** Append an edit; consecutive moves of one element merge into one (a drag is one edit). */
export function withEdit(v: Variant, e: VariantEdit): Variant {
  const last = v.edits[v.edits.length - 1];
  if (e.op === 'move' && last?.op === 'move' && last.id === e.id && !last.rotate_deg && !e.rotate_deg && !last.about && !e.about)
    return { ...v, edits: [...v.edits.slice(0, -1), { ...last, translate: [last.translate[0] + e.translate[0], last.translate[1] + e.translate[1]] }] };
  if (e.op === 'modify' && last?.op === 'modify' && last.id === e.id && (last as { kind?: string }).kind === (e as { kind?: string }).kind && !last.unset?.length && !e.unset?.length)
    return { ...v, edits: [...v.edits.slice(0, -1), { ...last, set: { ...last.set, ...e.set } } as VariantEdit] };
  return { ...v, edits: [...v.edits, e] };
}
export const undoEdit = (v: Variant): Variant => ({ ...v, edits: v.edits.slice(0, -1) });

export interface Evaluated { applied: Plan | null; errors: LoaderError[]; cls: VariantClass | null; hash: string; /** Targets / zones dropped by a plan edit (§11.2 rules 3–4), beside the plan. */ dropped: Dropped }
/** Apply the variant to the base (plan edits on the stated file, §1.3 rule 12) and classify it (tier, sim_tier, reasons). */
export function evaluate(base: Plan, v: Variant, stated?: unknown): Evaluated {
  const r = applyVariant(base, v, stated);
  if (Array.isArray(r)) return { applied: null, errors: r, cls: null, hash: variantHash(v), dropped: { targets: [], zones: [] } };
  return { applied: r, errors: [], cls: classifyVariant(base, r), hash: variantHash(v), dropped: droppedOf(r) };
}
/** The variant has plan edits (rooms, doors, targets, zones, service points): it is applied to the stated file. */
export const hasPlanEdits = (v: Pick<Variant, 'edits'>) => v.edits.some(isPlanEdit);

/** A new element id, unique in the base and the applied plan: `v-{preset}-{n}`. */
export function nextElementId(plans: readonly Plan[], preset: string): string {
  const ids = new Set(plans.flatMap((p) => p.obstacles.map((o) => o.id)));
  for (let n = 1; ; n++) { const id = `v-${preset}-${n}`; if (!ids.has(id)) return id; }
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** A polygon preset's footprint centred at `at`, rotated by `rotDeg` (plan frame, +y north). */
export function placePolygon(p: ElementPreset, id: string, level: string, at: Pt, rotDeg = 0): Obstacle {
  const [w, d] = p.size ?? [1, 1], a = (rotDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const pts: Pt[] = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => [r3(at[0] + x * c - y * s), r3(at[1] + x * s + y * c)]);
  return { id, level, polygon: pts, ...structuredClone(p.fields), name: `${p.label[0].toUpperCase()}${p.label.slice(1)}` };
}
/** A segment preset from a to b. */
export function placeSegment(p: ElementPreset, id: string, level: string, a: Pt, b: Pt): Obstacle {
  return { id, level, segment: [[r3(a[0]), r3(a[1])], [r3(b[0]), r3(b[1])]], ...structuredClone(p.fields), name: `${p.label[0].toUpperCase()}${p.label.slice(1)}` };
}

/** Distance from p to segment ab. */
function dSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function inside(p: Pt, poly: readonly (readonly [number, number])[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** The element under p on a level (a segment within `tol` m, else the smallest polygon containing p), last drawn first. */
export function elementAt(plan: Plan, level: string, p: Pt, tol: number): string | null {
  const els = plan.obstacles.filter((o) => o.level === level);
  let best: { id: string; d: number } | null = null;
  for (const o of els) {
    if (o.segment) { const d = dSeg(p, o.segment[0], o.segment[1]); if (d <= tol && (!best || d < best.d)) best = { id: o.id, d }; }
  }
  if (best) return best.id;
  let area = Infinity, id: string | null = null;
  for (const o of els) {
    if (!o.polygon || !inside(p, o.polygon)) continue;
    const xs = o.polygon.map((q) => q[0]), ys = o.polygon.map((q) => q[1]), a = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    if (a < area) { area = a; id = o.id; }
  }
  return id;
}
/** Anchor of an element for a label / handle: footprint centroid or segment midpoint. */
export function anchorOf(o: Obstacle): Pt {
  if (o.polygon) { const c = centroid(o.polygon); return [c[0], c[1]]; }
  const [a, b] = o.segment!;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/**
 * The applied plan as a plan.json file: with plan edits, exactly the `applyEditsStated` file (§11.2: its canonical JSON
 * is what is exported); element-only, the base file with its obstacles[] replaced. Loads to the applied plan's hash.
 */
export function appliedFile(baseRaw: unknown, v: Variant, applied: Plan): Record<string, unknown> {
  if (!hasPlanEdits(v)) return appliedPlanJson(baseRaw, applied);
  const r = applyPlanEdits(baseRaw, v.edits);
  if (Array.isArray(r)) throw new Error(r.map((e) => `${e.code} ${e.message}`).join("; "));
  return r.stated;
}
/** The applied plan as a plan.json: the base file with its obstacles[] replaced (loads to the applied plan's hash). */
export function appliedPlanJson(baseRaw: unknown, applied: Plan): Record<string, unknown> {
  return { ...(structuredClone(baseRaw) as Record<string, unknown>), obstacles: structuredClone(applied.obstacles) };
}

/** `*.variant.json` text. */
export const variantFileText = (v: Variant) => JSON.stringify(v, null, 2);
/** Parse a variant file for the open plan: refuses another base plan id (its hash is checked by applyVariant). */
export function parseVariantFile(text: string, base: Plan): Variant | { error: string } {
  let j: unknown;
  try { j = JSON.parse(text); } catch (e) { return { error: `not JSON: ${e instanceof Error ? e.message : String(e)}` }; }
  const v = j as Partial<Variant>;
  if (!v || v.variant_version !== '1.0' || !Array.isArray(v.edits) || !v.base || typeof v.id !== 'string') return { error: 'not a variant file (variant_version "1.0", id, base, edits[])' };
  if (v.base.plan_id !== base.id) return { error: `this variant is for plan ${v.base.plan_id}, the open plan is ${base.id}` };
  if (v.base.plan_hash !== hashOf(base)) return { error: `this variant was made on another version of ${base.id} (plan hash differs)` };
  return v as Variant;
}

// ---------- saved variants (IndexedDB, keyed by variant_hash) ----------
const DB = 'behavior-sim-variants', STORE = 'variants', VERSION = 1;
/** `origin` (tier 2): the diagnosis move and template parameters it came from; stored unhashed (§11.2 "Cache keys"). */
export interface SavedVariant { hash: string; plan_id: string; plan_hash: string; name: string; saved_at: string; variant: Variant; origin?: { problem_id: string; template: string; params: Record<string, unknown> } | SuggestOrigin }

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => { try { r.result.createObjectStore(STORE, { keyPath: 'hash' }); } catch { /* exists */ } };
      r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(null); r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}
/** Save (or rename) a variant; resolves false when IndexedDB is unavailable. */
export async function saveVariant(v: Variant, saved_at: string, origin?: SavedVariant['origin'] | null): Promise<boolean> {
  const o = origin ? ('suggest' in origin ? { suggest: structuredClone(origin.suggest) } : { problem_id: origin.problem_id, template: origin.template, params: origin.params }) : null;
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ hash: variantHash(v), plan_id: v.base.plan_id, plan_hash: v.base.plan_hash, name: v.name ?? v.id, saved_at, variant: v, ...(o ? { origin: o } : {}) } satisfies SavedVariant);
    tx.oncomplete = () => { db.close(); resolve(true); }; tx.onerror = () => { db.close(); resolve(false); };
  });
}
/** Saved variants of one base plan (by plan hash), newest first. */
export async function listVariants(plan_hash: string): Promise<SavedVariant[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    const r = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    r.onsuccess = () => { db.close(); resolve((r.result as SavedVariant[]).filter((s) => s.plan_hash === plan_hash).sort((a, b) => (a.saved_at < b.saved_at ? 1 : -1))); };
    r.onerror = () => { db.close(); resolve([]); };
  });
}
export async function deleteVariant(hash: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(hash); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); resolve(); }; });
}
