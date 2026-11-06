// Floors of a plan (owner 2026-11-05, "Yes, combine L1" and "Yes, all tabs"): split levels that share a name before
// " - " ("L1 - Block 35", "L1 - Block 37", "L1 - Block 43") are shown as one floor in every view; the simulation keeps
// them as separate levels. Drawing only: context sections of rooms based on another level (ids `<room>@<level>`, bridge
// `building.py`) are kept once per room and only when no member is the room's own level, so every room is drawn once.
//
// Two forms of a floor's drawing plan:
//  - `floorPlan(plan, members)` keeps every level id (the views that draw data layers keyed by level id — replay,
//    flow, heat, gaze — loop over the members on one view);
//  - `floorsOf(plan)[i].plan` additionally relabels the members to the first member's level (the quiet Plan tab draws
//    the floor as one level).
// A floor with one member, or a plan with no split levels, draws the source plan object itself (no copy).
import type { Plan } from '@behavior-sim/sim-core';

export interface FloorGroup {
  /** "L1"; "L2" (the Revit phase after " · " is not shown). */
  name: string;
  /** Level ids of the members, in plan order. */
  members: string[];
  /** Level indices of the members in `plan.levels`, in plan order. */
  indices: number[];
}

export interface Floor {
  /** "L1"; "L2" (the Revit phase after " · " is not shown). */
  name: string;
  /** Level id the view draws: the first member's. */
  level: string;
  /** The plan the view draws (the source plan when the floor has one level). */
  plan: Plan;
  members: string[];
}

/** Short level name: the name before " · " (no Revit phase), else the id. */
export const levelShort = (name: string | undefined, id: string) => (name ?? id).split(' · ')[0].replaceAll('::', ' · ');

const groupsCache = new WeakMap<Plan, FloorGroup[]>();

/** Floors of the plan in plan order (cheap, cached per plan object). */
export function floorGroups(plan: Plan): FloorGroup[] {
  const hit = groupsCache.get(plan);
  if (hit) return hit;
  const groups = new Map<string, { members: string[]; indices: number[]; single: string }>();
  plan.levels.forEach((l, i) => {
    const n = levelShort(l.name, l.id), key = / - /.test(n) ? n.split(' - ')[0] : n;
    const g = groups.get(key) ?? { members: [], indices: [], single: n };
    g.members.push(l.id); g.indices.push(i); groups.set(key, g);
  });
  const out = [...groups].map(([key, g]) => ({ name: g.members.length === 1 ? g.single : key, members: g.members, indices: g.indices }));
  groupsCache.set(plan, out);
  return out;
}

/** Index in `floorGroups(plan)` of the floor holding this level (id or index); -1 = none. */
export function floorIndexOf(plan: Plan, level: string | number): number {
  const id = typeof level === 'number' ? plan.levels[level]?.id : level;
  return floorGroups(plan).findIndex((f) => f.members.includes(id ?? ''));
}

/** Short floor name of a level (id or index): "L1" for "L1 - Block 35 · New Construction". */
export function floorNameOf(plan: Plan, level: string | number): string {
  const f = floorGroups(plan)[floorIndexOf(plan, level)];
  const id = typeof level === 'number' ? plan.levels[level]?.id ?? '' : level;
  return f?.name ?? id;
}

const planCache = new WeakMap<Plan, Map<string, Plan>>();

/** Level of the context sections a floor does not draw: no view draws it, and every room id still resolves (the flow,
 *  trails and question layers look rooms up by id; live check 2026-11-05: a removed section threw in the flow routes). */
export const HIDDEN_LEVEL = '(not drawn: section shown on another level of the floor)';

/** Drawing plan of a floor with these member level ids, level ids kept: context sections drawn once per room. The
 *  sections not drawn stay in the plan on HIDDEN_LEVEL (with their lift-shaft voids); doors and targets are kept as
 *  they are, so every record of the run still finds its room and door. */
export function floorPlan(plan: Plan, members: readonly string[]): Plan {
  if (members.length < 2) return plan;
  const key = members.join('|');
  let byKey = planCache.get(plan);
  const hit = byKey?.get(key);
  if (hit) return hit;
  const m = new Set(members);
  const base = (id: string) => id.split('@')[0], ctx = (id: string) => id.includes('@');
  // One section per room: its own one when a member is its level, else the first context section (a lift shaft or
  // stair passing through, which keeps its core poché).
  const own = new Set(plan.rooms.filter((r) => m.has(r.level) && !ctx(r.id)).map((r) => r.id)), seen = new Set<string>();
  const hidden = new Set(plan.rooms.filter((r) => {
    if (!m.has(r.level) || !ctx(r.id)) return false;
    if (own.has(base(r.id)) || seen.has(base(r.id))) return true;
    seen.add(base(r.id)); return false;
  }).map((r) => r.id));
  let out = plan;
  if (hidden.size) {
    const kept = plan.rooms.filter((r) => m.has(r.level) && ctx(r.id) && !hidden.has(r.id)).map((r) => r.id);
    const hideObstacle = (id: string) => ctx(id) && !kept.some((r) => id.includes(r));
    out = {
      ...plan,
      rooms: plan.rooms.map((r) => (hidden.has(r.id) ? { ...r, level: HIDDEN_LEVEL } : r)),
      obstacles: plan.obstacles.map((o) => (m.has(o.level) && hideObstacle(o.id) ? { ...o, level: HIDDEN_LEVEL } : o)),
    };
  }
  if (!byKey) { byKey = new Map(); planCache.set(plan, byKey); }
  byKey.set(key, out);
  return out;
}

export interface PairedFloor {
  /** Pairing key: a split floor by its name ("L1"), any other level by its id (plans pair on it as before). */
  key: string;
  name: string;
  /** Member level ids over all the plans (a plan uses the ones it has). */
  members: string[];
}

/** Floors of several plans paired by key (Compare: plan A and plan B), in plan order. */
export function pairedFloors(plans: readonly Plan[]): PairedFloor[] {
  const out = new Map<string, PairedFloor>();
  for (const p of plans) for (const f of floorGroups(p)) {
    const key = f.members.length > 1 ? f.name : f.members[0];
    const o = out.get(key) ?? out.set(key, { key, name: f.name, members: [] }).get(key)!;
    for (const m of f.members) if (!o.members.includes(m)) o.members.push(m);
  }
  return [...out.values()];
}

const inside =(poly: readonly (readonly [number, number])[], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > y) !== (poly[j][1] > y) && x < ((poly[j][0] - poly[i][0]) * (y - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
  return c;
};

/** Member level under a plan point (an edit on a split floor goes to the level whose own room holds the point; a
 *  context section counts only when no own room does); the first member when none. */
export function levelAtPoint(plan: Plan, members: readonly string[], p: readonly [number, number]): string {
  if (members.length < 2) return members[0];
  const hit = (ctx: boolean) => plan.rooms.find((r) => members.includes(r.level) && r.id.includes('@') === ctx && inside(r.polygon, p[0], p[1]));
  return (hit(false) ?? hit(true))?.level ?? members[0];
}

/** Floors with a one-level drawing plan each (the quiet Plan tab): members relabelled to the first member's level. */
export function floorsOf(plan: Plan): Floor[] {
  return floorGroups(plan).map(({ name, members }) => {
    if (members.length === 1) return { name, level: members[0], plan, members };
    const into = members[0], m = new Set(members), on = (lv: string) => (m.has(lv) ? into : lv);
    const p = floorPlan(plan, members), shown = p.rooms.filter((r) => r.level !== HIDDEN_LEVEL), ids = new Set(shown.map((r) => r.id));
    const merged: Plan = {
      ...p,
      rooms: shown.map((r) => ({ ...r, level: on(r.level) })),
      doors: p.doors.filter((d) => !m.has(d.level) || d.rooms.every((r) => r === 'outside' || ids.has(r))).map((d) => ({ ...d, level: on(d.level) })),
      obstacles: p.obstacles.filter((o) => o.level !== HIDDEN_LEVEL).map((o) => ({ ...o, level: on(o.level) })),
      targets: p.targets.filter((t) => !t.room || ids.has(t.room)).map((t) => ({ ...t, level: on(t.level) })),
      vertical_links: plan.vertical_links.map((v) => ({ ...v, stops: v.stops.map((s) => ({ ...s, level: on(s.level) })) })),
    };
    return { name, level: into, plan: merged, members };
  });
}
