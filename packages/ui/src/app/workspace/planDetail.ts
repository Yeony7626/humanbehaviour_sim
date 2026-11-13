import { centroid, isPassable, pointInPolygon, type Plan, type Pt } from '@behavior-sim/sim-core';
import type { OpenedPlan } from '../../import/OpenPlan';
import { nativeFurnitureSources, type NativeDraft } from '../../import/native/review';

export type PlanDetail = 'low' | 'mid' | 'high';
export interface PlanDetailSuggestion {
  stage: PlanDetail;
  reasons: string[];
  limitations: string[];
  topologyIncomplete: boolean;
  readinessIssues: string[];
  counts: { rooms: number; doors: number; furniture: number; drawnPlaces: number; generatedPlaces: number; generatedFurniture: number; furnishedRooms: number; mixedRooms: number };
}
type Row = Record<string, unknown>;
const record = (value: unknown): Row => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.filter(v => v !== null && typeof v === 'object' && !Array.isArray(v)) : [];
const point = (value: unknown): value is Pt => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const polygon = (value: unknown): value is Pt[] => Array.isArray(value) && value.length >= 3 && value.every(point);
const generated = (item: Row) => item.auto_generated === true || item.generated === true || /^(?:lay-|(?:native|pdf)-estimated-|auto-)/.test(String(item.id ?? ''));
const estimated = (item: Row) => generated(item) || /^revit-approach-/.test(String(item.id ?? ''));
const furnitureWord = /\b(?:furniture|furnishing|desk|workstation|table|chair|seat|seating|sofa|couch|bench|cabinet|counter|bed)\b/i;
const structureWord = /\b(?:wall|partition|screen|column|glazing|curtain|door|stair|shaft|structure)\b/i;
const roomNeedsFurniture = new Set(['open-plan', 'cellular', 'meeting', 'cafe-kitchen', 'amenity', 'unit', 'retail']);

/** Deterministic inspection of stated inputs, not image recognition or a simulation-confidence estimate. */
export function suggestPlanDetail(opened: OpenedPlan): PlanDetailSuggestion {
  const raw = record(opened.rawPlan), meta = record(raw.meta), plan = opened.plan;
  const sourceRooms = rows(raw.rooms), outlines = sourceRooms.filter(r => polygon(r.polygon));
  const programmeOnly = meta.programme_only === true || meta.plan_detail === 'low' || meta.detail === 'programme';
  const sourceObstacles = rows(raw.obstacles), sourceTargets = rows(raw.targets);
  // Native provenance is accepted only through the existing geometry-backed validation helper.
  const hasNativeArrays = ['levels', 'obstacles', 'targets'].every(key => Array.isArray(raw[key]));
  const nativeIds = new Set(hasNativeArrays ? nativeFurnitureSources(raw as unknown as NativeDraft).flatMap(r => r.obstacleIds) : []);
  const furniture = sourceObstacles.filter(item => {
    if (generated(item) || !polygon(item.polygon)) return false;
    const category = [item.category, item.type].filter(x => typeof x === 'string').join(' ');
    if (structureWord.test(category)) return false;
    if (nativeIds.has(String(item.id))) return true;
    const name = typeof item.name === 'string' ? item.name : '';
    if (structureWord.test(name) && !furnitureWord.test(name)) return false;
    return furnitureWord.test(category) || furnitureWord.test(name) || ['seat', 'counter', 'gathering'].includes(String(item.use));
  });
  const drawnPlaces = sourceTargets.filter(t => !estimated(t) && (t.type === 'desk' || t.type === 'seat') && t.fixture === undefined && point(t.point));
  const covered = new Set<string>();
  const coverPoint = (p: Pt, level: unknown) => {
    const room = plan.rooms.find(r => r.level === level && pointInPolygon(p, r.polygon));
    if (room) covered.add(room.id);
  };
  for (const item of furniture) coverPoint(centroid(item.polygon as Pt[]), item.level);
  for (const target of drawnPlaces) {
    const loaded = plan.targets.find(t => t.id === target.id);
    if (loaded) covered.add(loaded.room); else coverPoint(target.point as Pt, target.level);
  }
  const relevant = plan.rooms.filter(r => roomNeedsFurniture.has(r.tag));
  const mixedRooms = covered.size > 0 ? relevant.filter(r => !covered.has(r.id)).length : 0;
  const generatedPlaces = plan.targets.filter(t => t.auto_generated || estimated(t as unknown as Row)).length;
  const generatedFurniture = sourceObstacles.filter(generated).length;
  const doors = plan.doors.filter(isPassable).length;
  const readinessIssues: string[] = [];
  if (outlines.length === 0) readinessIssues.push('Add source room outlines with a measured scale.');
  else if (outlines.length < sourceRooms.length) readinessIssues.push(`${sourceRooms.length - outlines.length} source rooms have no complete outline.`);
  if (doors === 0 && plan.vertical_links.length === 0) readinessIssues.push('Add passable door connections or a supported stair / lift arrival.');
  if (plan.entrances.length === 0) readinessIssues.push('Confirm an exterior entrance or a supported vertical arrival.');
  const topologyIncomplete = readinessIssues.length > 0;
  const hasFurniture = furniture.length + drawnPlaces.length > 0;
  const stage: PlanDetail = programmeOnly || outlines.length === 0 ? 'low' : hasFurniture && !mixedRooms && !topologyIncomplete ? 'high' : 'mid';
  const reasons = [
    programmeOnly ? 'The source marks this as a programme-only study.' : `${outlines.length} source room outline${outlines.length === 1 ? '' : 's'} and ${doors} passable door${doors === 1 ? '' : 's'} are present.`,
    hasFurniture ? [furniture.length ? `${furniture.length} identified furniture footprint${furniture.length === 1 ? '' : 's'}` : '', drawnPlaces.length ? `${drawnPlaces.length} explicitly placed desk / seat destination${drawnPlaces.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ') + ' were found in the source.' : 'No clearly identified source furniture or explicitly placed desks / seats were found.',
  ];
  if (mixedRooms) reasons.push(`Furniture is documented in some rooms; ${mixedRooms} work, home or shared-use room${mixedRooms === 1 ? '' : 's'} still need a furniture check.`);
  else if (generatedPlaces || generatedFurniture) reasons.push(`${generatedPlaces} estimated destinations and ${generatedFurniture} generated layout elements do not count as source furniture.`);
  else if (topologyIncomplete) reasons.push('Room connections or arrivals are incomplete for movement analysis.');
  const limitations = ['Plan detail changes the view, not simulation fidelity or accuracy. Confirming a level does not add missing geometry or furniture.'];
  if (stage === 'high') limitations.push('Furniture is present in the source; completeness, usable clearances and occupancy assumptions still need review.');
  if (mixedRooms) limitations.push('Mid detail is suggested conservatively for this mixed drawing. Choose high if the furnished areas are sufficient for your study.');
  if (generatedPlaces || generatedFurniture) limitations.push('Estimated destinations and generated layouts remain model assumptions. They are excluded from this detail recommendation.');
  if (topologyIncomplete) limitations.push('A programme diagram alone cannot run the movement model. Resolve room geometry, connections and arrivals before starting analysis.');
  return { stage, reasons, limitations, topologyIncomplete, readinessIssues, counts: { rooms: outlines.length, doors, furniture: furniture.length, drawnPlaces: drawnPlaces.length, generatedPlaces, generatedFurniture, furnishedRooms: covered.size, mixedRooms } };
}

/** Preview source geometry without turning generated destinations into drawn furniture. */
export function intakeDrawing(opened: OpenedPlan): Plan {
  const raw = record(opened.rawPlan), statedTargets = new Set(rows(raw.targets).filter(t => !estimated(t)).map(t => t.id));
  const statedObstacles = new Set(rows(raw.obstacles).filter(o => !generated(o)).map(o => o.id));
  const statedRooms = new Set(rows(raw.rooms).filter(r => polygon(r.polygon)).map(r => r.id));
  return { ...opened.plan, rooms: opened.plan.rooms.filter(r => statedRooms.has(r.id)), targets: opened.plan.targets.filter(t => !t.auto_generated && statedTargets.has(t.id)), obstacles: opened.plan.obstacles.filter(o => statedObstacles.has(o.id)) };
}
