import {
  PROGRAMME_TAGS, distPointSeg, isSimplePolygon, overlapArea, pointInPolygon, polygonEdges, signedArea,
  type ProgrammeTag, type Obstacle, type Target,
} from '@behavior-sim/sim-core';
import type { OpenedPlan } from '../OpenPlan';
import { importPlanText } from '../importPlan';
import { containsPolygon } from './containsPolygon';
import {SERVICE_USES,type ServiceUse} from './serviceUses';

export type Point = [number, number];
export interface DraftRoom { id: string; name: string; tag: ProgrammeTag; points: Point[]; bedrooms?: number; serviceUse?:ServiceUse }
export interface DraftOpening { id: string; points: [Point, Point]; kind: 'door' | 'entrance' }
export interface DraftAccess { id: string; point: Point; kind: 'stair' | 'elevator'; width_m?: number; rise_m?: number; car_capacity?: number }
export interface DraftFurniture { id: string; name: string; category?: string; points: Point[]; height_m: number }
export interface PdfDraft {
  name: string; width: number; height: number; metresPerPixel: number;
  rooms: DraftRoom[]; openings: DraftOpening[]; access: DraftAccess[]; floor: 'ground' | 'upper';
  furniture?: DraftFurniture[];
}
export type PdfPlanResult = { ok: true; opened: OpenedPlan } | { ok: false; errors: string[] };

// Match the existing plan loader's boundary tolerance; this adapter never snaps or moves an annotation.
const EPSILON_M = 0.01;
const NUMERIC_EPSILON = 1e-9;
const positive = (value: number | undefined): value is number => Number.isFinite(value) && value! > 0;
const finitePoint = (point: Point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);

/** The core simplicity test catches crossings; also reject self-touching and backtracking edges. */
function simpleOutline(polygon: Point[]): boolean {
  if (!isSimplePolygon(polygon)) return false;
  const edges = polygonEdges(polygon), n = edges.length;
  for (let i = 0; i < n; i++) {
    const [a, b] = edges[i], c = polygon[(i + 2) % n];
    if (distPointSeg(c, [a, b]) < NUMERIC_EPSILON || distPointSeg(a, [b, c]) < NUMERIC_EPSILON) return false;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [c, d] = edges[j];
      if ([distPointSeg(a, [c, d]), distPointSeg(b, [c, d]), distPointSeg(c, [a, b]), distPointSeg(d, [a, b])]
        .some(distance => distance < NUMERIC_EPSILON)) return false;
    }
  }
  return true;
}

/** A partly shared entrance must not be interpreted as an outside opening by the loader. */
function sharesBoundary(segment: [Point, Point], polygon: Point[]): boolean {
  const [a, b] = segment, length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / length, uy = (b[1] - a[1]) / length;
  const along = (p: Point) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
  const off = (p: Point) => Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux);
  return polygonEdges(polygon).some(([c, d]) => off(c) <= EPSILON_M && off(d) <= EPSILON_M &&
    Math.min(length, Math.max(along(c), along(d))) - Math.max(0, Math.min(along(c), along(d))) > EPSILON_M);
}

/** Convert confirmed page-pixel annotations into the existing, unchanged plan.json contract. */
export function buildPdfPlan(draft: PdfDraft): PdfPlanResult {
  const errors: string[] = [];
  if (!positive(draft.width) || !positive(draft.height)) errors.push('The PDF page width and height must be finite and greater than zero.');
  if (!positive(draft.metresPerPixel)) errors.push('Calibrate the drawing with a known distance: metres per pixel must be finite and greater than zero.');
  if (draft.floor !== 'ground' && draft.floor !== 'upper') errors.push('Choose whether this drawing is a ground floor or an upper floor.');
  if (!draft.rooms.length) errors.push('Trace at least one room outline before opening the plan.');
  if (errors.length) return { ok: false, errors };
  // An intake resource limit: avoid an accidental scale creating an enormous automatic-target lattice in the loader.
  if ([draft.width * draft.metresPerPixel, draft.height * draft.metresPerPixel].some(length => !Number.isFinite(length) || length > 2_000))
    return { ok: false, errors: ['The calibrated PDF page exceeds 2,000 metres in width or height. Check the scale distance and units.'] };

  const inPage = (point: Point) => finitePoint(point) && point[0] >= 0 && point[0] <= draft.width && point[1] >= 0 && point[1] <= draft.height;
  const toMetres = ([x, y]: Point): Point => [x * draft.metresPerPixel, (draft.height - y) * draft.metresPerPixel];
  const level = draft.floor === 'ground' ? 'L00' : 'L01';
  const checkIds = (items: { id: string }[], noun: string) => {
    const ids = new Set<string>();
    for (const item of items) {
      if (typeof item.id !== 'string' || !item.id.trim()) errors.push(`Each ${noun} needs a non-empty identifier.`);
      else if (ids.has(item.id)) errors.push(`The ${noun} identifier "${item.id}" is duplicated; identifiers must be unique.`);
      ids.add(item.id);
    }
  };
  checkIds(draft.rooms, 'room'); checkIds(draft.openings, 'opening'); checkIds(draft.access, 'access point'); checkIds(draft.furniture ?? [], 'furniture');

  const rooms: { id: string; level: string; label: string; tag: ProgrammeTag; polygon: Point[]; unit?: { bedrooms: number }; service_use?:ServiceUse; access?:'staff'; bookable?:boolean; is_circulation?:boolean }[] = [];
  for (const room of draft.rooms) {
    const name = room.name.trim() || room.id;
    if(room.serviceUse && (!(room.serviceUse in SERVICE_USES)||room.tag!=='other'))errors.push(`Room "${name}" needs a valid service use with the service-space programme.`);
    if (room.id === 'outside') errors.push(`Room "${name}" needs a different identifier; "outside" is reserved for exterior space.`);
    if (!PROGRAMME_TAGS.includes(room.tag)) errors.push(`Room "${name}" needs a valid programme type.`);
    if (room.tag === 'unit' && (!Number.isInteger(room.bedrooms) || room.bedrooms! < 0))
      errors.push(`Room "${name}" needs its bedroom count (a whole number, with 0 for a studio).`);
    if (!Array.isArray(room.points) || room.points.length < 3) {
      errors.push(`Room "${name}" needs an outline with at least three points.`); continue;
    }
    if (!room.points.every(inPage)) { errors.push(`Room "${name}" has an invalid point or a point outside the PDF page.`); continue; }
    const polygon = room.points.map(toMetres);
    if (polygon.length > 1 && polygon[0][0] === polygon.at(-1)![0] && polygon[0][1] === polygon.at(-1)![1]) polygon.pop();
    const area = signedArea(polygon);
    if (!Number.isFinite(area) || !simpleOutline(polygon)) {
      errors.push(`Room "${name}" needs a non-zero-area outline without crossed, touching or doubled-back edges.`); continue;
    }
    if (area < 0) polygon.reverse();
    rooms.push({ id: room.id, level, label: name, tag: room.tag, polygon,
      // Keep the intake classification in the stated export; the core uses its existing staff-only "other" programme.
      ...(room.serviceUse?{service_use:room.serviceUse,access:'staff' as const,bookable:false,is_circulation:false}:{}),
      ...(room.tag === 'unit' ? { unit: { bedrooms: room.bedrooms! } } : {}) });
  }
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++)
    if (overlapArea(rooms[i].polygon, rooms[j].polygon) > EPSILON_M ** 2)
      errors.push(`Rooms "${rooms[i].label}" and "${rooms[j].label}" overlap. Trace separate areas; shared boundary edges are allowed.`);
  if (errors.length) return { ok: false, errors };

  const obstacles: Obstacle[] = [];
  if ((draft.furniture?.length ?? 0) > 600) errors.push('Review at most 600 furniture footprints on one floor.');
  for (const item of draft.furniture ?? []) {
    const name = typeof item.name === 'string' ? item.name.trim() || item.id : item.id;
    if (!positive(item.height_m)) errors.push(`Furniture "${name}" needs a finite height greater than zero metres.`);
    if (item.category !== undefined && typeof item.category !== 'string') errors.push(`Furniture "${name}" needs a text category.`);
    if (!Array.isArray(item.points) || item.points.length < 3 || item.points.length > 128 || !item.points.every(inPage)) {
      errors.push(`Furniture "${name}" needs 3–128 finite outline points inside the PDF page.`); continue;
    }
    const polygon = item.points.map(toMetres);
    if (polygon.length > 1 && polygon[0][0] === polygon.at(-1)![0] && polygon[0][1] === polygon.at(-1)![1]) polygon.pop();
    const area = signedArea(polygon);
    if (!Number.isFinite(area) || !simpleOutline(polygon)) { errors.push(`Furniture "${name}" needs a simple, non-zero-area outline.`); continue; }
    if (area < 0) polygon.reverse();
    // All of the footprint must fit: vertices alone can bridge a concave room's recess.
    const containing = rooms.filter(room => containsPolygon(room.polygon, polygon));
    if (containing.length !== 1) errors.push(`Furniture "${name}" must fit inside one confirmed room. Correct its outline or the room boundary.`);
    obstacles.push({ id: item.id, level, name, ...(item.category ? { category: item.category } : {}), polygon, height_m: item.height_m,
      walk: 'blocks', see_through: 'solid' });
  }
  if (errors.length) return { ok: false, errors };

  const entrances = draft.openings.filter(opening => opening.kind === 'entrance');
  if (draft.floor === 'ground') {
    if (!entrances.length) errors.push('Mark at least one confirmed exterior entrance for a ground-floor plan.');
    if (draft.access.length) errors.push('Stair and lift access points are for an upper-floor drawing; a ground-floor plan needs an exterior entrance.');
  } else {
    if (!draft.access.length) errors.push('Mark at least one stair or lift access point for an upper-floor plan.');
    if (entrances.length) errors.push('An upper-floor plan cannot use street entrances. Mark its stair or lift access instead.');
  }

  const neighbours = new Map(rooms.map(room => [room.id, new Set<string>()]));
  const entryRooms = new Set<string>();
  const doors: { id: string; level: string; segment: [Point, Point] }[] = [];
  for (const opening of draft.openings) {
    if (opening.kind !== 'door' && opening.kind !== 'entrance') { errors.push(`Opening "${opening.id}" needs a door or entrance type.`); continue; }
    if (!Array.isArray(opening.points) || opening.points.length !== 2 || !opening.points.every(inPage)) {
      errors.push(`Opening "${opening.id}" needs two finite points within the PDF page.`); continue;
    }
    const segment: [Point, Point] = [toMetres(opening.points[0]), toMetres(opening.points[1])];
    if (Math.hypot(segment[1][0] - segment[0][0], segment[1][1] - segment[0][1]) <= NUMERIC_EPSILON) {
      errors.push(`Opening "${opening.id}" needs a non-zero width; mark two different endpoints.`); continue;
    }
    // Identical to loader §1.3 rule 6: both endpoints must match the SAME edge of each room.
    const on = rooms.filter(room => polygonEdges(room.polygon).some(edge =>
      distPointSeg(segment[0], edge) <= EPSILON_M && distPointSeg(segment[1], edge) <= EPSILON_M));
    if (opening.kind === 'door' && on.length !== 2)
      errors.push(`Door "${opening.id}" must lie along the shared boundary of exactly two rooms. It currently matches ${on.length}.`);
    if (opening.kind === 'entrance' && on.length !== 1)
      errors.push(`Entrance "${opening.id}" must lie on exactly one room's exterior boundary. It currently matches ${on.length}.`);
    if (rooms.some(room => !on.includes(room) && sharesBoundary(segment, room.polygon)))
      errors.push(`Opening "${opening.id}" is partly shared with another room; split it at the boundary change so an exterior entrance stays entirely outside.`);
    if (opening.kind === 'door' && on.length === 2) {
      neighbours.get(on[0].id)!.add(on[1].id);
      neighbours.get(on[1].id)!.add(on[0].id);
    }
    if (opening.kind === 'entrance' && on.length === 1 && draft.floor === 'ground') entryRooms.add(on[0].id);
    doors.push({ id: opening.id, level, segment });
  }

  const vertical_links: { id: string; level: string; type: 'stair' | 'elevator'; stops: { level: string; point: Point }[];
    stair?: { width_m: number; rise_m: number }; elevator?: { car_capacity: number }; exit?: boolean }[] = [];
  for (const access of draft.access) {
    if (access.kind !== 'stair' && access.kind !== 'elevator') { errors.push(`Access point "${access.id}" needs a stair or lift type.`); continue; }
    if (!inPage(access.point)) { errors.push(`Access point "${access.id}" must be a finite point within the PDF page.`); continue; }
    const point = toMetres(access.point);
    const containing = rooms.filter(room => pointInPolygon(point, room.polygon));
    if (containing.length !== 1 || rooms.some(room => polygonEdges(room.polygon).some(edge => distPointSeg(point, edge) <= EPSILON_M)))
      errors.push(`Access point "${access.id}" must be inside one room, clear of its boundary.`);
    if (containing.length === 1 && draft.floor === 'upper') entryRooms.add(containing[0].id);
    if (access.kind === 'stair') {
      if (!positive(access.width_m)) errors.push(`Stair "${access.id}" needs a finite width greater than zero metres.`);
      if (!positive(access.rise_m)) errors.push(`Stair "${access.id}" needs a finite rise greater than zero metres.`);
      vertical_links.push({ id: access.id, level, type: 'stair', stops: [{ level, point }],
        stair: { width_m: access.width_m!, rise_m: access.rise_m! }, exit: true });
    } else {
      if (!Number.isInteger(access.car_capacity) || access.car_capacity! < 1)
        errors.push(`Lift "${access.id}" needs a car capacity of at least one person, entered as a whole number.`);
      vertical_links.push({ id: access.id, level, type: 'elevator', stops: [{ level, point }], elevator: { car_capacity: access.car_capacity! } });
    }
  }
  if (errors.length) return { ok: false, errors };

  const reached = new Set(entryRooms), pending = [...entryRooms];
  for (const id of pending) for (const next of neighbours.get(id)!) {
    if (reached.has(next)) continue;
    reached.add(next); pending.push(next);
  }
  const unreachable = rooms.filter(room => !reached.has(room.id));
  if (unreachable.length) {
    const names = unreachable.map(room => `"${room.label}"`).join(', ');
    return { ok: false, errors: [`${unreachable.length === 1 ? 'Room' : 'Rooms'} ${names} cannot be reached from a confirmed entrance. Add doors or access points, or remove spaces that should not be simulated.`] };
  }

  const name = draft.name.trim() || 'PDF plan';
  const rawPlan = {
    schema_version: '1.0', id: `pdf-${name.replace(/\.pdf$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan'}`,
    name, units: 'm', frame: 'rhino-world-xy-zup', epsilon_m: EPSILON_M,
    // The isolated page has its own zero datum. kind/grade carry its ground/upper meaning without inventing a building height.
    levels: [{ id: level, name: draft.floor === 'ground' ? 'Ground floor' : 'Upper floor', elevation_m: 0,
      kind: draft.floor === 'ground' ? 'ground' : 'typical', grade: draft.floor === 'ground' }],
    rooms, doors, vertical_links,
    entrances: entrances.map(entrance => ({ id: `entry-${entrance.id}`, level, door: entrance.id, kind: 'street', arrival_share: 1 / entrances.length })),
    zones: [], targets: [] as Target[], obstacles, service_points: [],
  };
  let loaded = importPlanText(JSON.stringify(rawPlan));
  if (!loaded.ok) return { ok: false, errors: loaded.errors.map(error => `Plan validation: ${error.message}`) };
  const warnings = [...loaded.warnings];
  if (obstacles.length) {
    // The core's standard lattice does not use obstacle geometry. Materialize its
    // remaining estimates so a reload cannot regenerate destinations inside furniture.
    const kept = loaded.plan.targets.filter(target => !obstacles.some(item => pointInPolygon(target.point, item.polygon!) ||
      polygonEdges(item.polygon!).some(edge => distPointSeg(target.point, edge) <= EPSILON_M)));
    const lostRooms = loaded.plan.rooms.filter(room => loaded.ok && loaded.plan.targets.some(target => target.room === room.id) && !kept.some(target => target.room === room.id));
    if (lostRooms.length) return { ok: false, errors: [`Furniture blocks every estimated destination in ${lostRooms.map(room => `"${room.label}"`).join(', ')}. Correct the furniture or room outlines before running.`] };
    // Distinguish programme estimates from measured furniture. Renderers must not
    // turn these targets into additional invented desks/chairs beside the PDF shapes.
    rawPlan.targets = kept.map(({ id, level, point, room, type, assignment, heading_deg }) => ({ id: `pdf-estimated-${id}`, level, point, room, type, assignment, heading_deg }));
    const removed = loaded.plan.targets.length - kept.length;
    loaded = importPlanText(JSON.stringify(rawPlan));
    if (!loaded.ok) return { ok: false, errors: loaded.errors.map(error => `Plan validation: ${error.message}`) };
    warnings.push('Furniture footprints were reviewed, but destinations remain estimates from room programmes; actual seats and desk positions were not read from the PDF.');
    if (removed) warnings.push(`${removed} estimated destinations inside furniture were removed. Review the remaining occupancy assumptions.`);
  }
  return { ok: true, opened: { plan: loaded.plan, rawPlan: loaded.rawPlan, hash: loaded.hash, file: name, warnings } };
}
