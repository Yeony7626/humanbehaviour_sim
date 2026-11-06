// The floor every place opens on (owner 2026-11-06, "Yes, fix them"): the street floor, not the lowest level (a whole
// building's Parking). One rule for What the plan does, the Maps previews, Try a change and the review drawing; a floor
// the user picks is kept by each view.
import type { Plan } from '@behavior-sim/sim-core';
import { floorGroups } from './floors';
import { isContextLevel } from './residentialContext';

/** Index in `floorGroups(plan)` (= `floorsOf(plan)`) of the street floor: the first floor holding a grade level
 *  (kind 'ground' or grade: true), else the first simulated floor with rooms, else 0. Context floors (residential, not
 *  simulated) are skipped. */
export function streetFloorIndex(plan: Plan): number {
  const floors = floorGroups(plan);
  const simulated = (members: readonly string[]) => !members.every((m) => isContextLevel(plan, m));
  const grade = floors.findIndex((f) => simulated(f.members) && f.indices.some((i) => plan.levels[i].kind === 'ground' || plan.levels[i].grade === true));
  if (grade >= 0) return grade;
  const rooms = floors.findIndex((f) => simulated(f.members) && plan.rooms.some((r) => f.members.includes(r.level)));
  return Math.max(0, rooms);
}
