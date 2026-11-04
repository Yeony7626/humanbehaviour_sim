// plan.json loader (spec §1.2 schema, §1.3 rules 1–13; thresholds, grade levels, exits and count lines: owner 2026-10-22,
// D1–D10, step 1 — kept as stated, rule 13, read through plan/thresholds.ts).
import { area, centroid, distPointSeg, edges, pointInPolygon, segLength, segOnSeg, type Pt, type Seg } from '../geom';
import {
  ACCESS_CLASSES, ACCESS_GROUPS, AUTO_TARGET_TAGS, FIXTURE_KINDS, PROGRAMME_TAGS, WC_USES, ZONE_TAGS,
  type Door, type ElevatorSpec, type StatedGroups, type Entrance, type LoaderError, type Plan, type ProgrammeTag, type Room,
  type Target, type VerticalLink,
} from './schema';
import { resolveRooms, hasActiveMatch } from '../programmes/labels';
import { tagDefaults } from '../programmes/views';
import { LIBRARY } from '../programmes/library';
import type { ProgrammeLibrary } from '../programmes/types';
import { checkElements } from './elements';
import { checkThreshold, isGrade, isPassable, statedThresholdFields } from './thresholds';
import { hexLattice } from './targets';
import { splitPromotedShares, STAIR_SHARE_PLUS_ONE } from '../population/presets';

const ARRAYS = ['levels', 'rooms', 'zones', 'targets', 'obstacles', 'doors', 'entrances', 'service_points', 'vertical_links'] as const;

const isPt = (p: any): p is Pt => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const isPoly = (p: any): p is Pt[] => Array.isArray(p) && p.length >= 3 && p.every(isPt);

export interface LoadOptions { /** Rule 4 stair share for promoted typical-floor entrances (preset +1-floor share, §2.1). */ stair_share?: number }

const isLibrary = (x: unknown): x is ProgrammeLibrary => !!x && typeof x === 'object' && Array.isArray((x as any).entries);
const defaultsCache = new WeakMap<object, ReturnType<typeof tagDefaults>>();
const defaultsOf = (lib: ProgrammeLibrary) => { let d = defaultsCache.get(lib); if (!d) { d = tagDefaults(lib); defaultsCache.set(lib, d); } return d; };

/**
 * Load a stated plan (spec §1, §6). The optional last argument is the programme library (owner 2026-10-22, D1–D10,
 * step 2; default the built-in `LIBRARY`): tag defaults come from its space records and labels resolve through it
 * (§1.3 rules 9 and 14, §11.5). A `LoadOptions` object is still accepted in that place (rule 4 stair share).
 */
export function loadPlan(json: unknown, libOrOptions: ProgrammeLibrary | LoadOptions = {}): Plan | LoaderError[] {
  const lib = isLibrary(libOrOptions) ? libOrOptions : LIBRARY;
  const options: LoadOptions = isLibrary(libOrOptions) ? {} : libOrOptions;
  const TAG_DEFAULTS = defaultsOf(lib);
  const errs: LoaderError[] = [];
  const err = (code: string, message: string) => errs.push({ code, message });
  const j = json as any;
  if (!j || typeof j !== 'object') return [{ code: 'E_SCHEMA', message: 'plan is not an object' }];
  if (j.schema_version !== '1.0') err('E_SCHEMA', `schema_version must be "1.0"`);
  if (typeof j.id !== 'string') err('E_SCHEMA', 'id required');
  if (j.units !== 'm') err('E_SCHEMA', 'units must be "m"');
  if (j.frame !== 'rhino-world-xy-zup') err('E_SCHEMA', 'frame must be "rhino-world-xy-zup"');
  for (const k of ARRAYS) if (!Array.isArray(j[k])) err('E_SCHEMA', `${k}[] required`);
  if (errs.length) return errs;

  const eps: number = j.epsilon_m ?? 0.01;
  const warnings: string[] = [];

  // Rule 1: every entity's level exists; ids unique per array.
  const levelIds = new Set<string>(j.levels.map((l: any) => l.id));
  for (const k of ARRAYS) {
    const seen = new Set<string>();
    for (const e of j[k]) {
      if (typeof e?.id !== 'string') err('E_SCHEMA', `${k}: entity without id`);
      else if (seen.has(e.id)) err('E_DUPLICATE_ID', `${k}: duplicate id ${e.id}`);
      seen.add(e?.id);
      if (k !== 'levels' && !levelIds.has(e?.level)) err('E_LEVEL', `${k}/${e?.id}: level "${e?.level}" not in levels[]`);
    }
  }
  for (const vl of j.vertical_links) {
    if (vl.type === 'ramp' && (!Array.isArray(vl.stops) || vl.stops.some((s: any) => !s || typeof s !== 'object'))) {
      err('E_LINK', `vertical_links/${vl.id}: ramp stops must be an array of stop objects`); continue;
    }
    for (const s of vl.stops ?? []) if (!levelIds.has(s.level)) err('E_LEVEL', `vertical_links/${vl.id}: stop level "${s.level}" not in levels[]`);
  }
  if (j.levels.filter((l: any) => l.kind === 'ground').length > 1) err('E_SCHEMA', 'at most one level may be "ground"');
  for (const l of j.levels) {
    if (l.grade !== undefined && typeof l.grade !== 'boolean') err('E_GRADE', `levels/${l.id}.grade: must be true or false`);
    else if (l.kind === 'ground' && l.grade === false) err('E_GRADE', `levels/${l.id}.grade: a "ground" level is a grade level; grade false contradicts it`);
  }
  // Rule 3: entrance or vertical link.
  if (j.entrances.length === 0 && j.vertical_links.length === 0)
    err('E_NO_ENTRANCE', 'plan has no entrance and no vertical link');
  if (errs.length) return errs;

  const levels = [...j.levels].sort((a, b) => a.elevation_m - b.elevation_m);
  // Grade levels (§1.2; owner 2026-10-22, D1–D10, step 1): with no `grade` stated, exactly the "ground" level, as before.
  const gradeIds = new Set<string>(levels.filter((l) => isGrade(l)).map((l) => l.id));
  const anyGrade = gradeIds.size > 0;

  // Rooms: tag from label (rule 9 via the §11.5 resolver; a collision is reported beside the plan by labelReport, never
  // here — rule 14), defaults by tag, area check, capacity.
  const resolved = resolveRooms(j, lib);
  const rooms: Room[] = [];
  for (const r of j.rooms) {
    if (!isPoly(r.polygon)) { err('E_SCHEMA', `rooms/${r.id}: polygon needs ≥ 3 [x,y]`); continue; }
    let tag: ProgrammeTag | undefined = r.tag;
    if (tag === undefined) {
      if (typeof r.label !== 'string') { err('E_SCHEMA', `rooms/${r.id}: tag or label required`); continue; }
      if (!hasActiveMatch(r.label, j.synonyms ?? {}, lib)) { tag = 'other'; warnings.push(`W_UNKNOWN_LABEL rooms/${r.id}: label "${r.label}" matched no synonym → other`); }
      else tag = resolved.get(r.id)!.tag;
    }
    if (!PROGRAMME_TAGS.includes(tag)) { err('E_SCHEMA', `rooms/${r.id}: unknown tag "${tag}"`); continue; }
    const d = TAG_DEFAULTS[tag];
    const a = area(r.polygon);
    if (r.area_m2 !== undefined && Math.abs(r.area_m2 - a) > 0.02 * a) err('E_AREA', `rooms/${r.id}: area_m2 ${r.area_m2} ≠ polygon ${a.toFixed(2)} (> 2 %)`);
    // Rule 15 (owner 2026-10-22, D1–D10, step 3, D3): a stated group array is kept as stated; an unknown group → E_ACCESS_GROUP.
    if (Array.isArray(r.access)) {
      const bad = r.access.filter((g: unknown) => !(ACCESS_GROUPS as readonly unknown[]).includes(g));
      if (bad.length || !r.access.length) err('E_ACCESS_GROUP', `rooms/${r.id}.access: ${bad.length ? `unknown group ${bad.map(String).join(', ')}` : 'empty group array'} (groups: ${ACCESS_GROUPS.join(', ')})`);
    } else if (r.access !== undefined && !ACCESS_CLASSES.includes(r.access)) err('E_SCHEMA', `rooms/${r.id}: unknown access "${r.access}"`);
    let capacity: number = r.capacity ?? Math.floor(a / (r.density_m2_per_person ?? d.density));
    if (tag === 'unit') {
      // Rule 8: CoV EMG — 2 for the first bedroom + 1 per additional; studio 1 (T10).
      const b = r.unit?.bedrooms;
      if (!Number.isInteger(b) || b < 0) { err('E_UNIT', `rooms/${r.id}: unit.bedrooms (integer ≥ 0) required`); continue; }
      capacity = b === 0 ? 1 : 2 + (b - 1);
    }
    // §1.2 (owner 2026-11-03, model fixes C5): `wc_use` only on a wc room; kept only when stated.
    if (r.wc_use !== undefined && (tag !== 'wc' || !WC_USES.includes(r.wc_use))) { err('E_WC_USE', `rooms/${r.id}.wc_use: ${tag !== 'wc' ? `only on a wc room (this room is ${tag})` : `must be one of ${WC_USES.join(', ')}`}`); continue; }
    rooms.push({
      id: r.id, level: r.level, polygon: r.polygon, label: r.label, tag, area_m2: a, capacity,
      access: Array.isArray(r.access) ? [...r.access] as StatedGroups : r.access ?? d.access, is_circulation: r.is_circulation ?? d.circ, bookable: r.bookable ?? d.bookable,
      unit: r.unit, density_m2_per_person: r.density_m2_per_person, ceiling_m2_per_person: r.ceiling_m2_per_person,
      ...(r.wc_use !== undefined ? { wc_use: r.wc_use } : {}),
    });
  }
  const roomAt = (level: string, p: Pt) => rooms.find((r) => r.level === level && pointInPolygon(p, r.polygon))?.id;

  // Doors (rule 6): rooms by containment of the segment in room boundaries.
  const doors: Door[] = [];
  for (const d of j.doors) {
    if (!Array.isArray(d.segment) || d.segment.length !== 2 || !d.segment.every(isPt)) { err('E_SCHEMA', `doors/${d.id}: segment [[x1,y1],[x2,y2]] required`); continue; }
    const bad = checkThreshold(d);
    if (bad) { err(bad.code, `doors/${d.id}.${bad.field}: ${bad.message}`); continue; }
    const seg = d.segment as Seg;
    const L = segLength(seg);
    if (d.width_m !== undefined && Math.abs(d.width_m - L) > eps) err('E_DOOR_WIDTH', `doors/${d.id}: width_m ${d.width_m} ≠ segment length ${L.toFixed(3)}`);
    let pair: [string, string] | undefined = d.rooms;
    if (pair) {
      const known = (id: string) => id === 'outside' || rooms.some((r) => r.id === id && r.level === d.level);
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(known)) { err('E_REF', `doors/${d.id}: rooms must name two rooms on ${d.level} (or "outside")`); continue; }
    } else {
      const on = rooms.filter((r) => r.level === d.level && edges(r.polygon).some((e) => segOnSeg(seg, e, eps))).map((r) => r.id);
      if (on.length === 2) pair = [on[0], on[1]];
      // Rule 6 as generalised: a passable threshold touching one room opens to outside on any grade level; a glazed or
      // half threshold touching one room is a facade piece on any level.
      else if (on.length === 1 && (gradeIds.has(d.level) || !isPassable(d))) pair = [on[0], 'outside'];
      else if (on.length === 1) { err('E_DANGLING_DOOR', `doors/${d.id}: touches one room on non-grade level ${d.level}`); continue; }
      else { err('E_DOOR_OFF_BOUNDARY', `doors/${d.id}: segment lies on ${on.length} room boundaries (need 1 or 2)`); continue; }
    }
    doors.push({
      id: d.id, level: d.level, segment: seg, rooms: pair, width_m: d.width_m ?? L, swing: d.swing ?? 'none',
      leaf_into_path: d.leaf_into_path ?? false, access_controlled: d.access_controlled ?? false, ...statedThresholdFields(d),
    });
  }

  // Vertical links: located stops, stair geometry defaults, elevator timing defaults.
  const elev = new Map<string, number>(levels.map((l) => [l.id, l.elevation_m]));
  const links: VerticalLink[] = [];
  for (const v of j.vertical_links) {
    if (v.type !== 'stair' && v.type !== 'elevator' && v.type !== 'ramp') { err('E_SCHEMA', `vertical_links/${v.id}: type must be stair|elevator|ramp`); continue; }
    if (v.type === 'ramp') {
      const ss = v.stops, r = v.ramp;
      const positive = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x > 0;
      const pathOK = r && Array.isArray(r.path) && r.path.length >= 2 && r.path.every((p: any) => Array.isArray(p) && p.length === 3 && p.every((x: any) => typeof x === 'number' && Number.isFinite(x)));
      if (!Array.isArray(ss) || ss.length !== 2 || ss[0].level === ss[1].level || v.level !== ss[0].level || v.exit === true || v.stair !== undefined || v.elevator !== undefined
        || !r || !['rise_m', 'length_m', 'width_m', 'speed_factor'].every(k => positive(r[k])) || r.speed_factor > 1 || !pathOK) {
        err('E_LINK', 'vertical_links/'+v.id+': invalid ramp geometry, stops or payload'); continue;
      }
      const dz = Math.abs(elev.get(ss[0].level)! - elev.get(ss[1].level)!);
      const lengths = r.path.slice(1).map((p: number[], i: number) => Math.hypot(...p.map((x, axis) => x - r.path[i][axis])));
      const endpoint = (i: number, p: number[]) => isPt(ss[i].point) && Math.hypot(p[0]-ss[i].point[0], p[1]-ss[i].point[1], p[2]-elev.get(ss[i].level)!) <= eps;
      if (!(dz > 0) || Math.abs(r.rise_m-dz) > eps || lengths.some((x: number) => !(x > 0)) || Math.abs(lengths.reduce((a: number,b: number)=>a+b,0)-r.length_m) > eps
        || !endpoint(0,r.path[0]) || !endpoint(1,r.path.at(-1))) {
        err('E_LINK', 'vertical_links/'+v.id+': ramp measurements disagree with native path'); continue;
      }
      if (ss.some((s: any) => !isPt(s.point) || !roomAt(s.level,s.point))) {
        err('E_LINK_STOP', 'vertical_links/'+v.id+': ramp landing is not inside a room'); continue;
      }
      if (ss.some((s: any) => s.room !== undefined && s.room !== roomAt(s.level,s.point))) {
        err('E_LINK', 'vertical_links/'+v.id+': stated ramp room disagrees with landing'); continue;
      }
    }
    const stops = (v.stops ?? []).map((s: any) => ({ level: s.level, point: s.point, zone: s.zone, room: isPt(s.point) ? roomAt(s.level, s.point) : undefined }));
    // A single-floor typical plan (no ground level) may give a core link one stop: it continues to floors outside the plan
    // (owner, 2026-10-17: one upper-floor plan must run on its own). Otherwise stair = 2 stops, elevator ≥ 2 (§1.2).
    const open = v.type !== 'ramp' && stops.length === 1 && !anyGrade;
    if (!open && (v.type !== 'elevator' ? stops.length !== 2 : stops.length < 2)) { err('E_LINK', `vertical_links/${v.id}: ${v.type} has ${stops.length} stops`); continue; }
    const bad = stops.filter((s: any) => !s.room);
    if (bad.length) { err('E_LINK_STOP', `vertical_links/${v.id}: stop on ${bad.map((s: any) => s.level).join(',')} is not inside a room`); continue; }
    const link: VerticalLink = { id: v.id, level: v.level, type: v.type, stops, exit: v.type === 'stair' ? v.exit ?? true : false };
    if (v.type === 'stair') {
      if (!(v.stair?.width_m > 0)) { err('E_LINK', `vertical_links/${v.id}: stair.width_m required`); continue; }
      const rise = v.stair.rise_m ?? (open ? levels.find((l) => l.id === stops[0].level)?.floor_to_floor_m : Math.abs(elev.get(stops[0].level)! - elev.get(stops[1].level)!));
      if (!(rise > 0)) { err('E_LINK', `vertical_links/${v.id}: one-stop stair needs stair.rise_m or the level's floor_to_floor_m`); continue; }
      link.stair = { rise_m: rise, length_m: v.stair.length_m ?? 1.6 * rise, width_m: v.stair.width_m };
    } else if (v.type === 'ramp') {
      link.ramp = structuredClone(v.ramp);
    } else {
      if (!Number.isInteger(v.elevator?.car_capacity)) { err('E_LINK', `vertical_links/${v.id}: elevator.car_capacity required`); continue; }
      link.elevator = { ...v.elevator } as ElevatorSpec; // omitted timings resolve from the run config (preset interval, boarding)
    }
    links.push(link);
  }
  // Dispatch groups (§7.1, owner 2026-10-24, lift bank): stated whole-bank intervals should agree; the group uses the smallest (A).
  const banks = new Map<string, { links: string[]; values: number[] }>();
  for (const l of links) if (l.type === 'elevator' && l.elevator!.interval_s !== undefined)
    for (const s of l.stops) {
      const key = `${s.level}|${s.room}|${l.stops.map((x) => x.level).sort().join(',')}`;
      const b = banks.get(key) ?? banks.set(key, { links: [], values: [] }).get(key)!;
      b.links.push(l.id); b.values.push(l.elevator!.interval_s);
    }
  for (const [key, b] of banks) if (new Set(b.values).size > 1)
    warnings.push(`W_BANK_INTERVAL: lift bank ${b.links.join(', ')} on ${key.split('|')[0]} states interval_s ${b.values.join(', ')}; using ${Math.min(...b.values)} s`);

  // Entrances (rules 4, 5): validate, or promote links on a typical-floor plan.
  const entrances: Entrance[] = [];
  for (const e of j.entrances) {
    if ((e.door === undefined) === (e.vertical_link === undefined)) { err('E_SCHEMA', `entrances/${e.id}: exactly one of door | vertical_link`); continue; }
    const door = e.door !== undefined ? doors.find((d) => d.id === e.door) : undefined;
    if (e.door !== undefined && !door) err('E_REF', `entrances/${e.id}: door ${e.door} not found`);
    else if (door && !isPassable(door)) err('E_REF', `entrances/${e.id}.door: ${e.door} is a ${door.kind} threshold, not passable`);
    if (e.exit !== undefined && (typeof e.exit !== 'boolean' || !door || !isPassable(door) || door.rooms[1] !== 'outside' || !gradeIds.has(door.level)))
      err('E_EXIT', `entrances/${e.id}.exit: only legal on an entrance whose door is a passable threshold to outside on a grade level`);
    if (e.vertical_link !== undefined && !links.some((l) => l.id === e.vertical_link && l.stops.some((s) => s.level === e.level)))
      err('E_REF', `entrances/${e.id}: vertical_link ${e.vertical_link} not found or has no stop on ${e.level}`);
    if (e.vertical_link !== undefined && links.some(l => l.id === e.vertical_link && l.type === 'ramp')) err('E_ENTRANCE_KIND', 'entrances/'+e.id+': an internal ramp cannot be an entrance');
    if ((e.kind === 'elevator' || e.kind === 'stair') && anyGrade) err('E_ENTRANCE_KIND', `entrances/${e.id}: kind ${e.kind} only legal on a plan with no grade level`);
    if (typeof e.arrival_share !== 'number') err('E_SCHEMA', `entrances/${e.id}: arrival_share required`);
    entrances.push({ id: e.id, level: e.level, door: e.door, vertical_link: e.vertical_link, kind: e.kind, arrival_share: e.arrival_share, ...(e.exit !== undefined ? { exit: e.exit } : {}) });
  }
  if (entrances.length) {
    const sum = entrances.reduce((s, e) => s + e.arrival_share, 0);
    if (Math.abs(sum - 1) > 1e-6) err('E_SHARE', `entrance arrival_share sums to ${sum}, not 1`);
  } else if (!anyGrade) {
    // Rule 4: one entrance per elevator and per exit stair; shares = preset stair-vs-lift split (§2.3); the run config re-splits (scenario.ts).
    const promoted = links.filter((l) => l.type === 'elevator' || l.exit);
    if (!promoted.length && links.some(l => l.type === 'ramp')) err('E_NO_ENTRANCE', 'internal ramps cannot supply an arrival entrance');
    const shares = splitPromotedShares(promoted.map((l) => l.type as 'stair' | 'elevator'), options.stair_share ?? STAIR_SHARE_PLUS_ONE);
    promoted.forEach((l, i) =>
      entrances.push({ id: `auto-${l.id}`, level: l.level, vertical_link: l.id, kind: l.type as 'stair' | 'elevator', arrival_share: shares[i], auto_generated: true }));
    warnings.push('W_TYPICAL_FLOOR: no ground level — elevators and exit stairs promoted to entrances; lobby scenes skipped');
  } else {
    // Rule 3 with a ground level: links are only promoted on a typical floor (rule 4), so the plan needs an entrance.
    err('E_NO_ENTRANCE', `plan has grade level ${[...gradeIds].join(', ')} but no entrance`);
  }

  // Targets (rule 7): derive room; auto-generate where absent.
  const targets: Target[] = [];
  const heading = (p: Pt, room: Room) => { const c = centroid(room.polygon); return p[0] === c[0] && p[1] === c[1] ? 0 : (Math.atan2(c[1] - p[1], c[0] - p[0]) * 180) / Math.PI; };
  for (const t of j.targets) {
    const room = rooms.find((r) => r.id === (t.room ?? roomAt(t.level, t.point)));
    if (!isPt(t.point) || !room) { err('E_TARGET_OUTSIDE', `targets/${t.id}: point is in no room`); continue; }
    // §1.2 (owner 2026-11-03, model fixes C5): a fixture is an equipment target; wc / urinal / lavatory in a wc room,
    // drink / microwave in a cafe-kitchen room; kept only when stated.
    if (t.fixture !== undefined) {
      const okKind = FIXTURE_KINDS.includes(t.fixture);
      const okRoom = okKind && (['wc', 'urinal', 'lavatory'].includes(t.fixture) ? room.tag === 'wc' : room.tag === 'cafe-kitchen');
      if (!okKind || t.type !== 'equipment' || !okRoom) { err('E_FIXTURE', `targets/${t.id}.fixture: ${!okKind ? `unknown fixture "${t.fixture}"` : t.type !== 'equipment' ? `only on an equipment target (this one is ${t.type})` : `a ${t.fixture} fixture cannot be in a ${room.tag} room`}`); continue; }
    }
    targets.push({ id: t.id, level: t.level, point: t.point, room: room.id, type: t.type, assignment: t.assignment, heading_deg: t.heading_deg ?? heading(t.point, room), ...(t.fixture !== undefined ? { fixture: t.fixture } : {}) });
  }
  for (const r of rooms) {
    if (!AUTO_TARGET_TAGS.includes(r.tag) || targets.some((t) => t.room === r.id)) continue;
    const pts = hexLattice(r.polygon, r.capacity);
    if (pts.length < r.capacity) warnings.push(`W_TARGETS rooms/${r.id}: only ${pts.length} of ${r.capacity} targets fit`);
    pts.forEach((p, i) => targets.push({
      id: `${r.id}-t${i}`, level: r.level, point: p, room: r.id, type: TAG_DEFAULTS[r.tag].target!,
      assignment: r.tag === 'open-plan' || r.tag === 'cellular' || r.tag === 'unit' ? 'assigned' : 'shared',
      heading_deg: heading(p, r), auto_generated: true,
    }));
  }

  const zones = [];
  for (const z of j.zones) {
    if (!isPoly(z.polygon) || !ZONE_TAGS.includes(z.tag)) { err('E_SCHEMA', `zones/${z.id}: polygon and tag required`); continue; }
    const room = z.room ?? roomAt(z.level, centroid(z.polygon));
    if (!room) { err('E_ZONE_OUTSIDE', `zones/${z.id}: centroid is in no room`); continue; }
    // Rule 15 (step 3, D2): a programme is a transient, non-circulation tag; a programme zone lies inside its room within ε.
    if (z.programme !== undefined) {
      const pd = (PROGRAMME_TAGS as readonly unknown[]).includes(z.programme) ? TAG_DEFAULTS[z.programme as ProgrammeTag] : undefined;
      if (!pd || pd.role !== 'transient' || pd.circ) { err('E_ZONE_PROGRAMME', `zones/${z.id}.programme: "${z.programme}" is not a transient programme tag (not unit, open-plan, cellular or circulation)`); continue; }
      const rp = rooms.find((x) => x.id === room)!.polygon;
      const near = (p: Pt) => pointInPolygon(p, rp) || edges(rp).some((e) => distPointSeg(p, e) <= eps);
      const mids = edges(z.polygon).map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Pt);
      if (![...z.polygon, ...mids].every(near)) { err('E_ZONE_OUTSIDE', `zones/${z.id}: polygon is not inside room ${room} within epsilon_m`); continue; }
    }
    zones.push({ id: z.id, level: z.level, polygon: z.polygon, room, tag: z.tag, capacity: z.capacity, ...(z.programme !== undefined ? { programme: z.programme } : {}) });
  }
  for (const s of j.service_points) {
    const t = targets.find((x) => x.id === s.target);
    if (!t || t.type !== 'counter') err('E_REF', `service_points/${s.id}: target ${s.target} must be a counter`);
  }

  // count_lines[] (opt; §1.2): ids unique across doors[] ∪ count_lines[], the level exists, length > ε.
  if (j.count_lines !== undefined) {
    const eps0: number = j.epsilon_m ?? 0.01;
    if (!Array.isArray(j.count_lines)) err('E_SCHEMA', 'count_lines must be an array');
    else {
      const doorIds = new Set<string>(j.doors.map((d: any) => d?.id));
      const seen = new Set<string>();
      for (const c of j.count_lines) {
        if (typeof c?.id !== 'string') { err('E_SCHEMA', 'count_lines: entry without id'); continue; }
        if (seen.has(c.id)) err('E_DUPLICATE_ID', `count_lines/${c.id}: duplicate id`);
        else if (doorIds.has(c.id)) err('E_DUPLICATE_ID', `count_lines/${c.id}: id also names a threshold (every passable threshold is a counting line under its own id)`);
        seen.add(c.id);
        if (!levelIds.has(c.level)) err('E_LEVEL', `count_lines/${c.id}: level "${c.level}" not in levels[]`);
        const sg = c.segment;
        if (!(Array.isArray(sg) && sg.length === 2 && sg.every(isPt))) err('E_COUNT_LINE', `count_lines/${c.id}.segment: [[x1,y1],[x2,y2]] required`);
        else if (!(segLength(sg as Seg) > eps0)) err('E_COUNT_LINE', `count_lines/${c.id}.segment: length ${segLength(sg as Seg).toFixed(4)} m is not longer than epsilon_m ${eps0} m`);
        if (c.name !== undefined && typeof c.name !== 'string') err('E_SCHEMA', `count_lines/${c.id}.name: must be a string`);
      }
    }
  }
  // Rules 10–11 (owner 2026-10-20, elements): obstacles[] kept exactly as stated; element checks last, so the element
  // warnings close plan.warnings (applyVariant re-derives them in the same place).
  const el = checkElements(j.obstacles, rooms, eps);
  errs.push(...el.errors);
  warnings.push(...el.warnings);

  if (errs.length) return errs;
  return {
    schema_version: '1.0', id: j.id, name: j.name, source: j.source, units: 'm', frame: 'rhino-world-xy-zup', epsilon_m: eps,
    synonyms: j.synonyms ?? {}, levels, rooms, zones, targets, obstacles: j.obstacles, doors, entrances,
    service_points: j.service_points, vertical_links: links, ...(j.count_lines !== undefined ? { count_lines: j.count_lines } : {}), warnings,
  };
}

export const isLoaderError = (x: Plan | LoaderError[]): x is LoaderError[] => Array.isArray(x);
