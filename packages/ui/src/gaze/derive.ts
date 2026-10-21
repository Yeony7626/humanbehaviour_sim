// Gaze maps for the designer (spec §11.1; owner 2026-10-20, gaze): pure derivations from GazeOutput — per-m² values per
// 100 person-h, wall names, the top-5 signage walls with their peak band, exposure rows, "Found → Change" findings, the
// displayed validation checks and the run-set average. No DOM; unit-tested in Node.
import { gazeFaceArea, gazeFaceElement, gazePeakBand, gazeSignage, type GazeFace, type GazeLevel, type GazeOutput, type Plan } from '@behavior-sim/sim-core';
import { displayName, planSide } from '../app/names';
import { fmt } from '../charts/core';

/** Reference lines of the wall elevations (§11.1). */
export const REF_LINES: readonly { z: number; label: string; short: string }[] = [
  { z: 1.5, label: 'wall-sign centre 1.5 m (CAN-ASC-2.4 draft)', short: 'wall sign 1.5' },
  { z: 2.1, label: 'above-door exit sign 2.1 m (assumption)', short: 'exit 2.1' },
  { z: 2.3, label: 'overhead / blade sign centre 2.3 m', short: 'overhead 2.3' },
];

/** Factor to "per 100 person-h of sampled presence on the level" (§11.1). */
export const perHundred = (l: GazeLevel) => l.per_100_person_h;
/** Sampled presence on the level [person-h]. */
export const personHours = (l: GazeLevel) => Object.values(l.person_s).reduce((a, b) => a + b, 0) / 3600;

/** Floor look-s per m² per 100 person-h, per cell (row-major as G.floor). */
export function floorPerM2(l: GazeLevel): Float64Array {
  const f = l.G.floor, a = f.cell_m * f.cell_m, k = perHundred(l), out = new Float64Array(f.look_s.length);
  for (let i = 0; i < out.length; i++) out[i] = (f.look_s[i] / a) * k;
  return out;
}

/** Ceiling of the bins [m] (n_z × z_bin_m). */
export const ceilingOf = (l: GazeLevel) => l.G.n_z * l.G.z_bin_m;
const sum = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };

/**
 * Wall look-s per m² of the face area per 100 person-h; `movers` = walkers, visitors and non-staff standers in public rooms
 * (no staff; core GAZE_MOVERS). The area is length × ceiling for a wall; with the plan, an element face (a partition,
 * half wall or screen: id `el:…`) uses its own height span [bottom, min(top, ceiling)] (owner 2026-10-20, elements).
 */
export function facePerM2(l: GazeLevel, f: GazeFace, which: 'all' | 'movers' = 'all', plan?: Plan): number {
  const area = plan ? gazeFaceArea(plan, f, ceilingOf(l)) : f.len * ceilingOf(l);
  return (sum(which === 'movers' ? f.z_bins_movers : f.z_bins) / area) * perHundred(l);
}

/** "Glazed partition · side a" for an element face (§11.1 id `el:{id}:{a|b}:{chunk}`), else null. */
export function elementFaceName(plan: Plan, id: string): string | null {
  const el = gazeFaceElement(id);
  if (el === null) return null;
  const o = plan.obstacles.find((x) => x.id === el), side = /:([ab]):d+$/.exec(id)?.[1] ?? 'a';
  return `${o?.name ?? o?.category ?? el} · side ${side}`;
}

/** Which wall of its room a face is ("south wall"): the side opposite its inward normal, plan frame (+y = north). */
export function faceSide(f: Pick<GazeFace, 'a' | 'b'>, plan: Plan, roomId: string): string {
  const r = plan.rooms.find((x) => x.id === roomId);
  const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1];
  // Inward normal by polygon orientation (the core faces use the same rule).
  let area = 0;
  const p = r?.polygon ?? [];
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; area += x1 * y2 - x2 * y1; }
  const L = Math.hypot(dx, dy) || 1, nx = (area > 0 ? -dy : dy) / L, ny = (area > 0 ? dx : -dx) / L;
  const ox = -nx, oy = -ny; // outward = the wall's side of the room
  return Math.abs(ox) >= Math.abs(oy) ? (ox > 0 ? 'east wall' : 'west wall') : oy > 0 ? 'north wall' : 'south wall';
}

/** The wall run of a face: the faces of the same room edge segment (id `room:e{edge}.{segment}:{chunk}`), in order. */
export function wallRun(l: GazeLevel, f: Pick<GazeFace, 'id'>): GazeFace[] {
  const pre = f.id.slice(0, f.id.lastIndexOf(':') + 1);
  return l.G.faces.filter((x) => x.id.startsWith(pre)).sort((a, b) => Number(a.id.slice(pre.length)) - Number(b.id.slice(pre.length)));
}

/** "Reception · east wall" for a face; "(part 2 of 3)" when its wall run is cut into chunks. */
export function faceName(plan: Plan, f: Pick<GazeFace, 'a' | 'b' | 'room'> & { id?: string }, l?: GazeLevel): string {
  const el = f.id ? elementFaceName(plan, f.id) : null;
  if (el) return el;
  const r = plan.rooms.find((x) => x.id === f.room);
  const base = `${displayName(r, f.room)} · ${faceSide(f, plan, f.room)}`;
  if (!l || !f.id) return base;
  const run = wallRun(l, { id: f.id });
  return run.length > 1 ? `${base} (part ${run.findIndex((x) => x.id === f.id) + 1} of ${run.length})` : base;
}

/** Below this sampled presence a level's per-100-person-h values rest on few people (A): findings say so. */
export const LITTLE_DATA_PERSON_H = 10;

export interface SignWall { rank: number; face: GazeFace; name: string; perM2: number; band: [number, number] | null; mid: [number, number] }

/** §11.1 signage ranking (top 5 non-facade faces ≥ 0.5 m by mover look-s per m²), with names and per-100-person-h values. */
export function signWalls(l: GazeLevel, plan: Plan): SignWall[] {
  const byId = new Map(l.G.faces.map((f) => [f.id, f]));
  return l.G.signage.map((s, i) => {
    const f = byId.get(s.face)!;
    return { rank: i + 1, face: f, name: faceName(plan, f, l), perM2: s.look_s_per_m2 * perHundred(l), band: s.peak_band, mid: [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2] };
  });
}

export const bandText = (b: [number, number] | null) => (b ? `${fmt(b[0], 1)}–${fmt(b[1], 1)} m` : '—');
/** Where a reference sign height sits against a band. */
export function refAgainst(b: [number, number] | null, z: number): 'in' | 'above' | 'below' | 'none' {
  if (!b) return 'none';
  return z < b[0] ? 'below' : z > b[1] ? 'above' : 'in';
}

/** One E row: a desk, a cellular office or a meeting room, per 100 person-h. */
export interface ExposureRow {
  id: string; kind: 'desk' | 'cellular' | 'meeting'; name: string; room: string; point: [number, number];
  passersInView: number; passersLooked: number; seatedInView: number; seatedLooked: number;
}
/** Desks (open-plan and other rooms) plus cellular / meeting rooms (means), passer exposure first. */
export function exposureRows(l: GazeLevel, plan: Plan): ExposureRow[] {
  const k = perHundred(l), out: ExposureRow[] = [];
  const room = (id: string) => plan.rooms.find((r) => r.id === id);
  for (const t of plan.targets) {
    const e = l.E.desks[t.id];
    if (!e) continue;
    const r = room(t.room);
    if (r && (r.tag === 'cellular' || r.tag === 'meeting')) continue; // shown as the room mean
    out.push({ id: t.id, kind: 'desk', name: `desk ${t.id.replace(/^.*?-desk-/, '')} · ${displayName(r, t.room)}`, room: t.room, point: t.point,
      passersInView: e.passers.in_view * k, passersLooked: e.passers.looked_toward * k, seatedInView: e.seated.in_view * k, seatedLooked: e.seated.looked_toward * k });
  }
  for (const [id, e] of Object.entries(l.E.rooms)) {
    const r = room(id);
    if (!r) continue;
    const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
    out.push({ id, kind: e.tag, name: `${displayName(r, id)}${e.tag === 'meeting' ? ' (meeting)' : ' (office)'}`, room: id, point: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2],
      passersInView: e.passers.in_view * k, passersLooked: e.passers.looked_toward * k, seatedInView: e.seated.in_view * k, seatedLooked: e.seated.looked_toward * k });
  }
  return out.sort((a, b) => b.passersInView - a.passersInView || (a.id < b.id ? -1 : 1));
}

/** Zone-cell size [m] of the E café / lounge cells: the smallest spacing of their centres (the §2.7 zone_cell_m). */
export function zoneCell(l: GazeLevel): number {
  const xs = [...new Set(l.E.zones.map((z) => z.x))].sort((a, b) => a - b);
  let m = Infinity;
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > 1e-6) m = Math.min(m, xs[i] - xs[i - 1]);
  return Number.isFinite(m) ? m : 0.5;
}

/** Café / lounge cells seen from routes, per 100 person-h. */
export const zoneRows = (l: GazeLevel) => l.E.zones.map((z) => ({ ...z, inView: z.in_view * perHundred(l), looked: z.looked_toward * perHundred(l) }));

export interface GazeFinding { id: string; map: 'G' | 'E'; found: string; change: string; rank?: number; point?: [number, number]; level: string }

/** "Found → Change" lines a designer can act on (memory: outputs must help decide plan / floor-plate form). */
export function gazeFindings(l: GazeLevel, plan: Plan): GazeFinding[] {
  const out: GazeFinding[] = [];
  const ph = personHours(l);
  if (ph > 0 && ph < LITTLE_DATA_PERSON_H) out.push({ id: 'gaze-little-data', map: 'G', level: l.id, found: `little data on ${l.id}: only ${fmt(ph, 1)} person-h sampled, so its per-100-person-h values rest on a few people`, change: 'read this level\'s maps as indicative only' });
  const sw = signWalls(l, plan);
  if (sw.length) {
    const b = sw[0];
    const at = refAgainst(b.band, 1.5);
    const rel = at === 'in' ? 'a 1.5 m wall sign sits inside that band' : at === 'above' ? 'a 1.5 m wall sign sits above that band' : at === 'below' ? 'a 1.5 m wall sign sits below that band' : '';
    out.push({ id: 'gaze-sign-1', map: 'G', rank: 1, point: b.mid, level: l.id,
      found: `best signage wall: ${b.name} — walkers' eyes land at ${bandText(b.band)} (${fmt(b.perM2, 1)} look-s per m² per 100 person-h)${rel ? `; ${rel}` : ''}`,
      change: b.band ? `put wayfinding or a feature on this wall with its centre in ${bandText(b.band)}, or move the sign the plan needs here` : 'use this wall for wayfinding' });
    if (sw.length > 1) {
      const rest = sw.slice(1).map((s) => `${s.rank} ${s.name} (${bandText(s.band)})`).join(' · ');
      out.push({ id: 'gaze-sign-rest', map: 'G', level: l.id, found: `next signage walls: ${rest}`, change: 'keep these walls clear of clutter at those heights; reserve them for signs and feature walls' });
    }
  }
  const tot = l.G.totals.walk, walk = l.person_s.walk;
  if (walk > 0) {
    const floor = (tot.floor + tot.furniture) / walk, walls = (tot.wall + tot.facade) / walk;
    out.push({ id: 'gaze-walk-split', map: 'G', level: l.id,
      found: `walkers look ${Math.round(100 * walls)} % at walls, ${Math.round(100 * floor)} % at floor and furniture, ${Math.round(100 * (tot.people_near + tot.people_far) / walk)} % at people`,
      change: walls > 0.5 ? 'walls carry most of the walking look: wall finishes and signs pay off along the routes' : 'the floor and furniture take most of the walking look: floor-level wayfinding (inlays, edge strips) reads well here' });
  }
  const ex = exposureRows(l, plan).filter((r) => r.passersInView > 0);
  if (ex.length) {
    const top = ex[0];
    out.push({ id: 'gaze-exposed-1', map: 'E', rank: 1, point: top.point, level: l.id,
      found: `most exposed: ${top.name} — in passers' view ${fmt(top.passersInView / 60, 1)} min per 100 person-h on the floor, looked toward ${fmt(top.passersLooked / 60, 1)} min`,
      change: top.kind === 'desk' ? 'screen it from the route, turn the desk, or move the route / door so the desk is out of the passing view' : 'move or narrow the door, or add a screen inside it, so the room is not looked into from the route' });
  }
  const quiet = exposureRows(l, plan).filter((r) => r.kind === 'desk').slice(-1)[0];
  if (quiet && ex.length > 1) out.push({ id: 'gaze-quiet', map: 'E', level: l.id, point: quiet.point,
    found: `least exposed desk: ${quiet.name} (${fmt(quiet.passersInView / 60, 1)} min in passers' view per 100 person-h)`,
    change: 'give the focus-work desks this kind of position: off the route and out of the door sightlines' });
  return out;
}

export interface CheckRow { key: string; label: string; value: number | null; band: [number, number]; inBand: boolean | null; person_s: number; source: string; note: string }
/** §11.1 displayed validation checks — not gates, not plan verdicts; out of band is shown plainly. */
export function checkRows(l: GazeLevel): CheckRow[] {
  const c = l.checks;
  const row = (key: keyof GazeLevel['checks'], label: string, source: string, note: string): CheckRow => {
    const x = c[key];
    return { key, label, value: x.value, band: x.band, person_s: x.person_s, inBand: x.value === null ? null : x.value >= x.band[0] && x.value <= x.band[1], source, note };
  };
  return [
    row('people_share_los_ab', 'people share of walker look, walkway LOS A–B', 'W6', 'density at the viewer counts every person present (seated too), so open-plan routes read crowded (open owner question)'),
    row('people_share_los_ef', 'people share of walker look, walkway LOS E–F', 'W6', 'same density rule as above'),
    row('floor_furniture_share', 'floor + furniture share of walker look', 'W7', ''),
    row('visitor_seek_share', "visitors' seeking time ÷ walking time", 'H9', 'upper bound for sign gaze until signs exist; visitors seek on every trigger (assumption)'),
  ];
}

/** Element-wise mean of gaze outputs of one plan, config and gaze block over seeds (§11.1 run set). Refuses a mix. */
export function averageGaze(outs: readonly GazeOutput[], plan?: Plan): GazeOutput {
  if (!outs.length) throw new Error('no gaze outputs');
  if (outs.length === 1) return outs[0];
  const o0 = outs[0], n = outs.length;
  for (const o of outs) {
    if (o.gaze_hash !== o0.gaze_hash) throw new Error('E_GAZE_MIX: gaze outputs with different gaze blocks (gaze_hash) cannot be averaged');
    if (o.run.plan_hash !== o0.run.plan_hash || o.run.config_hash !== o0.run.config_hash || o.run.build_hash !== o0.run.build_hash) throw new Error('E_GAZE_MIX: different plan, config or build');
  }
  const mean = (get: (o: GazeOutput) => ArrayLike<number>) => { const a = new Float64Array(get(o0).length); for (const o of outs) { const x = get(o); for (let i = 0; i < a.length; i++) a[i] += x[i] / n; } return a; };
  const meanN = (get: (o: GazeOutput) => number) => outs.reduce((s, o) => s + get(o), 0) / n;
  const meanRec = (get: (o: GazeOutput) => Record<string, number>) => Object.fromEntries(Object.keys(get(o0)).map((k) => [k, meanN((o) => get(o)[k])]));
  return {
    ...o0,
    run: { ...o0.run, seed: NaN },
    levels: o0.levels.map((l0, li) => {
      const L = (o: GazeOutput) => o.levels[li];
      const person_s = meanRec((o) => L(o).person_s) as GazeLevel['person_s'];
      const sumP = Object.values(person_s).reduce((a, b) => a + b, 0);
      const ceiling = l0.G.n_z * l0.G.z_bin_m;
      const faces = l0.G.faces.map((f, fi) => {
        const zm = mean((o) => L(o).G.faces[fi].z_bins_movers);
        return { ...f, z_bins: mean((o) => L(o).G.faces[fi].z_bins), z_bins_movers: zm, u_bins: mean((o) => L(o).G.faces[fi].u_bins), peak_band: gazePeakBand(zm, l0.G.z_bin_m) };
      });
      const pair = (get: (o: GazeOutput) => { in_view: number; looked_toward: number }) => ({ in_view: meanN((o) => get(o).in_view), looked_toward: meanN((o) => get(o).looked_toward) });
      const chk = (k: keyof GazeLevel['checks']) => {
        const ws = outs.map((o) => L(o).checks[k]), w = ws.reduce((s, x) => s + (x.value === null ? 0 : x.person_s), 0);
        return { value: w > 0 ? ws.reduce((s, x) => s + (x.value ?? 0) * x.person_s, 0) / w : null, person_s: ws.reduce((s, x) => s + x.person_s, 0) / n, band: l0.checks[k].band };
      };
      return {
        ...l0, person_s, per_100_person_h: sumP > 0 ? 360000 / sumP : 0,
        G: {
          ...l0.G, floor: { ...l0.G.floor, look_s: mean((o) => L(o).G.floor.look_s) }, faces,
          ceiling: meanRec((o) => L(o).G.ceiling), obstacles: meanRec((o) => L(o).G.obstacles),
          totals: Object.fromEntries(Object.keys(l0.G.totals).map((k) => [k, meanRec((o) => L(o).G.totals[k as keyof GazeLevel['G']['totals']])])) as GazeLevel['G']['totals'],
          signage: gazeSignage(faces, ceiling, 5, plan ? (f) => gazeFaceArea(plan, f, ceiling) : undefined),
        },
        E: {
          ...l0.E,
          desks: Object.fromEntries(Object.keys(l0.E.desks).map((k) => [k, { passers: pair((o) => L(o).E.desks[k].passers), seated: pair((o) => L(o).E.desks[k].seated) }])),
          rooms: Object.fromEntries(Object.entries(l0.E.rooms).map(([k, r]) => [k, { ...r, passers: pair((o) => L(o).E.rooms[k].passers), seated: pair((o) => L(o).E.rooms[k].seated) }])),
          zones: l0.E.zones.map((z, zi) => ({ ...z, in_view: meanN((o) => L(o).E.zones[zi].in_view), looked_toward: meanN((o) => L(o).E.zones[zi].looked_toward) })),
        },
        checks: { people_share_los_ab: chk('people_share_los_ab'), people_share_los_ef: chk('people_share_los_ef'), floor_furniture_share: chk('floor_furniture_share'), visitor_seek_share: chk('visitor_seek_share') },
      };
    }),
  };
}

/** One colour domain over both A/B sides (§11.1: one shared numeric scale, never per side min–max): the max. */
export const sharedMax = (...vals: readonly number[]) => Math.max(1e-12, ...vals.filter(Number.isFinite));

/** Upper end of a display scale: the 98th percentile of the positive values (a single hot cell does not wash out the map). */
export function p98(values: ArrayLike<number>): number {
  const v: number[] = [];
  for (let i = 0; i < values.length; i++) if (values[i] > 0) v.push(values[i]);
  if (!v.length) return 0;
  v.sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.floor(0.98 * (v.length - 1)))];
}

export { planSide };
