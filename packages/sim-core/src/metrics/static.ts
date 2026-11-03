// Static plan metrics (spec §11, desc rows computable from the plan alone).
import { centroid, type Pt } from '../geom';
import type { Plan, ProgrammeTag } from '../plan/schema';
import { findPath, polylineLength, type WalkGrid } from '../spatial/grid';

export interface ResidentialLevelMetrics {
  level: string; units: number; cores: number; units_per_core: number | null;
  /** Σ corridor length (longer side of each corridor room's bounding box, A) ÷ units. */
  corridor_length_per_unit_m: number;
  /** Per unit room: shortest path from its door midpoint to the nearest elevator stop on the level. */
  unit_door_to_lift_m: Record<string, number | null>;
}

export interface StaticMetrics {
  area_schedule: Record<string, Partial<Record<ProgrammeTag, number>>>;
  circulation_ratio: number;
  /** Room centroid → nearest stair / elevator stop on the same level; null if none reachable. */
  room_to_core_m: Record<string, number | null>;
  /** Pairwise same-level desk path lengths (S43 thresholds 18 m daily, 34 m weekly). */
  desk_to_desk: { pairs: number; mean_m: number; share_le_18: number; share_le_34: number };
  residential: ResidentialLevelMetrics[];
}

export function staticMetrics(plan: Plan, spatial: { grids: WalkGrid[] }): StaticMetrics {
  const grid = (level: string) => spatial.grids.find((g) => g.level === level)!;
  const pathLen = (level: string, a: Pt, b: Pt) => { const p = findPath(grid(level), a, b); return p ? polylineLength(p) : null; };
  const nearest = (level: string, from: Pt, to: Pt[]) => {
    const ds = to.map((p) => pathLen(level, from, p)).filter((d): d is number => d !== null);
    return ds.length ? Math.min(...ds) : null;
  };
  const stops = (level: string, type?: 'stair' | 'elevator') =>
    plan.vertical_links.filter((v) => v.type !== 'ramp' && (!type || v.type === type)).flatMap((v) => v.stops.filter((s) => s.level === level));

  const area_schedule: StaticMetrics['area_schedule'] = {};
  for (const r of plan.rooms) {
    const lv = (area_schedule[r.level] ??= {});
    lv[r.tag] = (lv[r.tag] ?? 0) + r.area_m2;
  }
  const total = plan.rooms.reduce((s, r) => s + r.area_m2, 0);
  const circ = plan.rooms.filter((r) => r.is_circulation).reduce((s, r) => s + r.area_m2, 0);

  const room_to_core_m: Record<string, number | null> = {};
  for (const r of plan.rooms) room_to_core_m[r.id] = nearest(r.level, centroid(r.polygon), stops(r.level).map((s) => s.point));

  const dd: number[] = [];
  for (const lv of plan.levels) {
    const desks = plan.targets.filter((t) => t.level === lv.id && t.type === 'desk');
    for (let i = 0; i < desks.length; i++)
      for (let k = i + 1; k < desks.length; k++) {
        const d = pathLen(lv.id, desks[i].point, desks[k].point);
        if (d !== null) dd.push(d);
      }
  }
  const share = (m: number) => (dd.length ? dd.filter((d) => d <= m).length / dd.length : 0);

  const residential: ResidentialLevelMetrics[] = [];
  for (const lv of plan.levels) {
    const units = plan.rooms.filter((r) => r.level === lv.id && r.tag === 'unit');
    if (!units.length) continue;
    const lifts = stops(lv.id, 'elevator');
    const cores = new Set(lifts.map((s) => s.room)).size;
    const corridor = plan.rooms.filter((r) => r.level === lv.id && r.tag === 'corridor').reduce((s, r) => {
      const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
      return s + Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    }, 0);
    const unit_door_to_lift_m: Record<string, number | null> = {};
    for (const u of units) {
      const ds = plan.doors.filter((d) => d.rooms.includes(u.id))
        .map((d) => nearest(lv.id, [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2], lifts.map((s) => s.point)))
        .filter((d): d is number => d !== null);
      unit_door_to_lift_m[u.id] = ds.length ? Math.min(...ds) : null;
    }
    residential.push({ level: lv.id, units: units.length, cores, units_per_core: cores ? units.length / cores : null, corridor_length_per_unit_m: corridor / units.length, unit_door_to_lift_m });
  }

  return {
    area_schedule,
    circulation_ratio: total ? circ / total : 0,
    room_to_core_m,
    desk_to_desk: { pairs: dd.length, mean_m: dd.length ? dd.reduce((s, d) => s + d, 0) / dd.length : 0, share_le_18: share(18), share_le_34: share(34) },
    residential,
  };
}
