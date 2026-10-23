// Element ops of a variant (spec §11.2, owner 2026-10-20, elements): add / remove / modify / move on `obstacles[]`.
// Shared by the element-only path of `applyVariant` and by `applyPlanEdits` (an edit without `kind` is an element op).
import { centroid, type Pt } from '../geom';
import type { LoaderError, Obstacle } from './schema';

export type ElementEdit =
  | { op: 'add'; element: Obstacle }
  | { op: 'remove'; id: string }
  | { op: 'modify'; id: string; set: Partial<Omit<Obstacle, 'id' | 'level' | 'polygon' | 'segment'>>; unset?: string[] }
  | { op: 'move'; id: string; translate: [number, number]; rotate_deg?: number; about?: [number, number] };

/** Fields a `modify` edit may not set or unset (identity and geometry: use `move`, or remove + add). */
const FIXED = ['id', 'level', 'polygon', 'segment'];

/** Rotate p about c by a (rad), then translate by d. */
function place(p: Pt, c: Pt, cos: number, sin: number, d: [number, number]): Pt {
  if (cos === 1 && sin === 0) return [p[0] + d[0], p[1] + d[1]];
  const x = p[0] - c[0], y = p[1] - c[1];
  return [c[0] + x * cos - y * sin + d[0], c[1] + x * sin + y * cos + d[1]];
}

/** Apply one element op to `obs` in place; returns its error (nothing is changed then) or null. */
export function applyElementEdit(obs: Obstacle[], levels: ReadonlySet<string>, e: ElementEdit, where: string): LoaderError | null {
  const at = (id: unknown) => obs.findIndex((o) => o.id === id);
  switch (e?.op) {
    case 'add': {
      const el = e.element;
      if (!el || typeof el.id !== 'string') return { code: 'E_VARIANT_EDIT', message: `${where}: add needs an element with an id` };
      if (at(el.id) >= 0) return { code: 'E_VARIANT_ID', message: `${where}: id ${el.id} already in obstacles[]` };
      if (!levels.has(el.level)) return { code: 'E_LEVEL', message: `${where}: obstacles/${el.id}: level "${el.level}" not in levels[]` };
      obs.push(structuredClone(el));
      return null;
    }
    case 'remove': {
      const i = at(e.id);
      if (i < 0) return { code: 'E_VARIANT_ID', message: `${where}: no element ${e.id}` };
      obs.splice(i, 1);
      return null;
    }
    case 'modify': {
      const i = at(e.id);
      if (i < 0) return { code: 'E_VARIANT_ID', message: `${where}: no element ${e.id}` };
      const keys = [...Object.keys(e.set ?? {}), ...(e.unset ?? [])];
      const bad = keys.filter((k) => FIXED.includes(k));
      if (bad.length) return { code: 'E_VARIANT_EDIT', message: `${where}: modify cannot change ${bad.join(', ')} (use move, or remove + add)` };
      const o = obs[i] as unknown as Record<string, unknown>;
      for (const [k, val] of Object.entries(e.set ?? {})) o[k] = structuredClone(val);
      for (const k of e.unset ?? []) delete o[k];
      return null;
    }
    case 'move': {
      const i = at(e.id);
      if (i < 0) return { code: 'E_VARIANT_ID', message: `${where}: no element ${e.id}` };
      const d = e.translate, rot = e.rotate_deg ?? 0;
      if (!Array.isArray(d) || d.length !== 2 || !d.every(Number.isFinite) || !Number.isFinite(rot)) return { code: 'E_VARIANT_EDIT', message: `${where}: move needs translate [dx, dy] (and a finite rotate_deg)` };
      const o = obs[i], a = (rot * Math.PI) / 180, cos = rot === 0 ? 1 : Math.cos(a), sin = rot === 0 ? 0 : Math.sin(a);
      if (o.polygon) {
        const c = e.about ?? centroid(o.polygon);
        o.polygon = o.polygon.map((p) => place(p, c, cos, sin, d));
      } else if (o.segment) {
        const [p, q] = o.segment, c: Pt = e.about ?? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        o.segment = [place(p, c, cos, sin, d), place(q, c, cos, sin, d)];
      }
      return null;
    }
    default:
      return { code: 'E_VARIANT_EDIT', message: `${where}: unknown op ${(e as { op?: unknown })?.op}` };
  }
}
