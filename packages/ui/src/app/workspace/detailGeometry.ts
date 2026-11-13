import { canonicalJson, polygonArea, resolveConfig, type Plan, type ProgrammeTag } from '@behavior-sim/sim-core';
import type { SeedSet } from '../design/seedSet';
import type { WhatIfCtl } from '../../whatif/run';

const GROUPS = [
  ['work', 'Work areas', ['open-plan', 'cellular']],
  ['meeting', 'Meeting', ['meeting']],
  ['wc', 'Washrooms', ['wc']],
  ['core', 'Core / stairs', ['stair', 'elevator-lobby', 'parkade-lobby']],
  ['social', 'Social / reception', ['lobby', 'reception', 'cafe-kitchen', 'amenity']],
  ['circulation', 'Circulation', ['corridor']],
  ['homes', 'Homes', ['unit']],
  ['retail', 'Retail', ['retail']],
  ['support', 'Support', ['print-aux', 'parcel-room', 'loading', 'other', 'laundry', 'garbage-room', 'bike-room', 'storage']],
] as const;

export function programmeGroup(tag: ProgrammeTag): string {
  return GROUPS.find(([, , tags]) => (tags as readonly string[]).includes(tag))?.[0] ?? 'support';
}

/** Areas are measured from the actual polygons; grouping never changes a plan. */
export function programmeAreas(plan: Plan, levels: readonly string[]) {
  return GROUPS.map(([id, label]) => {
    const rooms = plan.rooms.filter(r => levels.includes(r.level) && programmeGroup(r.tag) === id);
    return { id, label, area: rooms.reduce((sum, r) => sum + Math.abs(polygonArea(r.polygon)), 0), rooms: rooms.map(r => r.id) };
  });
}

/** A drawing projection only. Never pass this to a worker or use it as evidence identity. */
export function roomDrawing(plan: Plan): Plan {
  return { ...plan, obstacles: [], targets: [] };
}

export function matchingBaseSet(ctl: WhatIfCtl, set: SeedSet | null): boolean {
  if (!set?.seeds.length || canonicalJson(set.rawPlan) !== canonicalJson(ctl.baseRaw)) return false;
  const normal = (config: WhatIfCtl['config']) => resolveConfig({ ...config, run: { ...config.run, seed: 0 } });
  return canonicalJson(normal(set.config)) === canonicalJson(normal(ctl.config));
}

/** Exact edge endpoints are kept in the control label, including on irregular rooms. */
export function roomEdges(room: Plan['rooms'][number]) {
  return room.polygon.map((a, index, points) => {
    const b = points[(index + 1) % points.length];
    return { index, a, b, length: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
}
