// Floors of the quiet plan (owner 2026-11-05, "Yes, combine L1"): split levels that share a name before " - "
// ("L1 - Block 35", "L1 - Block 37", "L1 - Block 43") are drawn as one floor; the simulation keeps them as separate
// levels. A drawing-only view: rooms, doors, obstacles, targets and stops of the members are relabelled to the first
// member's level, and context sections of rooms based on another level (ids `<room>@<level>`, bridge `building.py`)
// are kept once per room and only when no member is the room's own level, so every room is drawn once.
import type { Plan } from '@behavior-sim/sim-core';

export interface Floor {
  /** "L1"; "L2" (the Revit phase after " · " is not shown). */
  name: string;
  /** Level id the view draws: the first member's. */
  level: string;
  /** The plan the view draws (the source plan when the floor has one level). */
  plan: Plan;
  members: string[];
}

const short = (name: string | undefined, id: string) => (name ?? id).split(' · ')[0].replaceAll('::', ' · ');

export function floorsOf(plan: Plan): Floor[] {
  const groups = new Map<string, string[]>();
  for (const l of plan.levels) {
    const n = short(l.name, l.id), key = / - /.test(n) ? n.split(' - ')[0] : n;
    groups.set(key, [...(groups.get(key) ?? []), l.id]);
  }
  return [...groups].map(([key, members]) => {
    if (members.length === 1) { const l = plan.levels.find((x) => x.id === members[0])!; return { name: short(l.name, l.id), level: l.id, plan, members }; }
    const into = members[0], m = new Set(members), on = (lv: string) => (m.has(lv) ? into : lv);
    const base = (id: string) => id.split('@')[0], ctx = (id: string) => id.includes('@');
    // One section per room: its own one when a member is its level, else the first context section (a lift shaft or
    // stair passing through, which keeps its core poché).
    const own = new Set(plan.rooms.filter((r) => m.has(r.level) && !ctx(r.id)).map((r) => r.id)), seen = new Set<string>();
    const rooms = plan.rooms.filter((r) => {
      if (!m.has(r.level) || !ctx(r.id)) return true;
      if (own.has(base(r.id)) || seen.has(base(r.id))) return false;
      seen.add(base(r.id)); return true;
    }).map((r) => ({ ...r, level: on(r.level) }));
    const ids = new Set(rooms.map((r) => r.id)), kept = rooms.filter((r) => ctx(r.id)).map((r) => r.id);
    const keepObstacle = (id: string) => !ctx(id) || kept.some((r) => id.includes(r));
    const merged: Plan = {
      ...plan,
      rooms,
      doors: plan.doors.filter((d) => !m.has(d.level) || d.rooms.every((r) => r === 'outside' || ids.has(r))).map((d) => ({ ...d, level: on(d.level) })),
      obstacles: plan.obstacles.filter((o) => !m.has(o.level) || keepObstacle(o.id)).map((o) => ({ ...o, level: on(o.level) })),
      targets: plan.targets.filter((t) => !t.room || ids.has(t.room)).map((t) => ({ ...t, level: on(t.level) })),
      vertical_links: plan.vertical_links.map((v) => ({ ...v, stops: v.stops.map((s) => ({ ...s, level: on(s.level) })) })),
    };
    return { name: key, level: into, plan: merged, members };
  });
}
