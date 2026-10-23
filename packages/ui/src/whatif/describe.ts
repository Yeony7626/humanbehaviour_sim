// What-if in plain words (UX loop 1, R8): the edit log as sentences ("Meeting table height 0.75 → 1.8 m"), a headline
// sentence of the result, and warnings for a drawn element that sits on desks or blocks a door, before any re-run.
import { isPlanEdit, type ElementEdit, type Obstacle, type Plan, type PlanEdit, type VariantEdit } from '@behavior-sim/sim-core';
import { fmt } from '../charts/format';
import { deskName } from '../app/names';

const SEE: Record<string, string> = { solid: 'solid', glazed: 'clear glass', frosted: 'frosted glass', perforated: 'perforated' };
const FIELD: Record<string, string> = { height_m: 'height', bottom_m: 'raised from', see_through: 'see-through', walk: 'walk-through', use: 'use', capacity: 'capacity', thickness_m: 'thickness', transmission: 'transmission', band_m: 'frosted band', name: 'name', category: 'type' };

/** "Meeting table" / "Partition p-3": the element's name, else its category and id. */
export function elementLabel(o: Pick<Obstacle, 'id' | 'name' | 'category'> | undefined, id: string): string {
  if (!o) return id;
  const n = o.name ?? (o.category ? o.category[0].toUpperCase() + o.category.slice(1).replace(/[-_]/g, ' ') : '');
  return n ? n : id;
}

const val = (k: string, v: unknown): string => {
  if (v === undefined) return '—';
  if (k === 'see_through') return SEE[String(v)] ?? String(v);
  if (typeof v === 'number') return k.endsWith('_m') ? `${fmt(v, 2).replace(/\.?0+$/, '')} m` : fmt(v, 2);
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'number' ? fmt(x, 2) : String(x))).join('–') + (k.endsWith('_m') ? ' m' : '');
  if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([a, b]) => `${a} ${String(b)}`).join(', ');
  return String(v);
};

/** One edit as a sentence; `before` finds the element as it was before this edit (base or an earlier add). */
export function editText(e: VariantEdit, before: (id: string) => Obstacle | undefined): string {
  if (isPlanEdit(e)) return planEditText(e);
  if (e.op === 'add') return `Added ${elementLabel(e.element, e.element.id).toLowerCase()}`;
  const o = before(e.id), name = elementLabel(o, e.id);
  if (e.op === 'remove') return `Removed ${name.toLowerCase()}`;
  if (e.op === 'move') return e.rotate_deg ? `${name}: rotated ${fmt(e.rotate_deg, 0)}°` : `${name}: moved ${fmt(Math.hypot(e.translate[0], e.translate[1]), 2)} m`;
  const parts = Object.entries(e.set).map(([k, v]) => {
    const old = (o as Record<string, unknown> | undefined)?.[k];
    return k === 'see_through' ? `${val(k, old)} → ${val(k, v)}` : `${FIELD[k] ?? k} ${val(k, old)} → ${val(k, v)}`;
  });
  for (const k of e.unset ?? []) parts.push(`${FIELD[k] ?? k} back to default`);
  return `${name}: ${parts.join(', ')}`;
}

/** The element of each id before edit i (the base plan, then the adds and modifies in order). */
export function beforeLookup(base: Plan, edits: readonly VariantEdit[], i: number): (id: string) => Obstacle | undefined {
  const m = new Map(base.obstacles.map((o) => [o.id, o] as const));
  for (const e of edits.slice(0, i) as ElementEdit[]) {
    if (isPlanEdit(e)) continue;
    if (e.op === 'add') m.set(e.element.id, e.element);
    else if (e.op === 'remove') m.delete(e.id);
    else if (e.op === 'modify') { const o = m.get(e.id); if (o) { const n = { ...o, ...e.set } as Obstacle; for (const k of e.unset ?? []) delete (n as unknown as Record<string, unknown>)[k]; m.set(e.id, n); } }
  }
  return (id) => m.get(id);
}

type P = readonly [number, number];
const segDist = (p: P, a: P, b: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const inPoly = (p: P, poly: readonly P[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < ((poly[j][0] - poly[i][0]) * (p[1] - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c; return c; };
const cross = (a: P, b: P, c: P, d: P) => { const o = (p: P, q: P, r: P) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };

/**
 * Elements added or moved by the variant that sit on a desk (a desk point inside the footprint, or within 0.4 m of a
 * wall line) or cross a door opening (R8f). Plain sentences; empty when nothing overlaps.
 */
export function overlapWarnings(base: Plan, applied: Plan, edits: readonly VariantEdit[]): string[] {
  const touched = new Set<string>();
  for (const e of edits as ElementEdit[]) if (isPlanEdit(e)) continue; else if (e.op === 'add') touched.add(e.element.id); else if (e.op === 'move') touched.add(e.id);
  const out: string[] = [];
  for (const id of touched) {
    const o = applied.obstacles.find((x) => x.id === id);
    if (!o) continue;
    const name = elementLabel(o, id);
    // A walk-through element (a rug, a low table people step past) cannot block anyone.
    const blocks = (o as { walk?: string }).walk !== 'passable';
    const desks = applied.targets.filter((t) => t.level === o.level && t.type === 'desk' && (o.polygon ? inPoly(t.point, o.polygon) : o.segment ? segDist(t.point, o.segment[0], o.segment[1]) < 0.4 : false));
    if (desks.length) out.push(`${name} sits on ${desks.length} desk${desks.length > 1 ? 's' : ''} (${desks.slice(0, 3).map((t) => deskName(base, t.id)).join('; ')}${desks.length > 3 ? '; …' : ''}).`);
    if (!blocks) continue;
    const doors = applied.doors.filter((d) => d.level === o.level && (o.segment ? cross(o.segment[0], o.segment[1], d.segment[0], d.segment[1]) || segDist([(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2], o.segment[0], o.segment[1]) < 0.3
      : o.polygon ? inPoly([(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2], o.polygon) : false));
    if (doors.length) out.push(`${name} blocks ${doors.length === 1 ? 'a door' : `${doors.length} doors`} (${doors.slice(0, 2).map((d) => d.id).join(', ')}).`);
  }
  return out;
}

/** A change of exposure between Base and Variant (exposureChanges rows). */
export interface ExposureChange { id: string; name: string; a: number; b: number }

/**
 * The headline sentence of a What-if result (R8b): "Screen cuts passers' view of 8 desks in East wing north by about
 * 40 % (16 → 7 min a day); walking unchanged." Built from the exposure changes; `sightOnly` = the walks are the same.
 */
export function headlineOf(changes: readonly ExposureChange[], sightOnly: boolean, what: string, minutesPerDay: (perHundred: number) => number): string {
  const real = changes.filter((c) => Math.abs(c.b - c.a) / 60 >= 0.05);
  const walk = sightOnly ? 'walking unchanged (same walks)' : 'walks simulated again';
  if (!real.length) return `${what}: no desk or room changes how long it is in passers' view by 0.1 min or more; ${walk}.`;
  const down = real.filter((c) => c.b < c.a), up = real.filter((c) => c.b > c.a);
  const main = down.length >= up.length ? down : up;
  const sa = main.reduce((s, c) => s + c.a, 0), sb = main.reduce((s, c) => s + c.b, 0);
  const pct = sa > 0 ? Math.round((100 * Math.abs(sb - sa)) / sa) : 0;
  const verb = down.length >= up.length ? 'cuts' : 'raises';
  const per = (v: number) => fmt(minutesPerDay(v / main.length / 60), 0);
  return `${what} ${verb} passers' view of ${main.length} desk${main.length > 1 ? 's or rooms' : ' or room'} by about ${pct} % (${per(sa)} → ${per(sb)} min a day each, on average)${down.length && up.length ? `; ${(down.length >= up.length ? up : down).length} other${(down.length >= up.length ? up : down).length > 1 ? 's' : ''} go the other way` : ''}; ${walk}.`;
}

const ARR: Record<string, string> = { door: 'door', target: 'place', zone: 'zone', service_point: 'service point' };
const m = (v: number) => `${fmt(v, 2).replace(/.?0+$/, '')} m`;
/** A plan edit (§11.2 tier 2) as a sentence: "Room L02-cafe: wall 0 moved out 3.38 m", "Carved Meeting Room 2 from L02-open-e-n". */
export function planEditText(e: PlanEdit): string {
  if (e.kind === 'room') {
    switch (e.op) {
      case 'move_edge': return `Room ${e.id}: wall ${e.edge} moved ${e.offset_m >= 0 ? 'out' : 'in'} ${m(Math.abs(e.offset_m))}`;
      case 'carve': return `Carved ${e.room.label ?? e.room.id} (${e.room.tag ?? 'room'}${e.room.capacity !== undefined ? `, ${e.room.capacity} places` : ''}) from ${e.from}`;
      case 'split': return `Split ${e.id}: new room ${e.room.label ?? e.room.id}`;
      case 'merge': return `Merged ${e.ids[1]} into ${e.ids[0]}`;
      case 'regenerate_targets': return `Room ${e.id}: places regenerated${e.capacity !== undefined ? ` (${e.capacity})` : ''}`;
      case 'modify': return `Room ${e.id}: ${[...Object.entries(e.set ?? {}).map(([k, v]) => `${k} → ${String(v)}`), ...(e.unset ?? []).map((k) => `${k} back to default`)].join(', ')}`;
    }
  }
  const what = ARR[e.kind] ?? e.kind;
  if (e.op === 'add') return `Added ${what} ${e.entity.id}`;
  if (e.op === 'remove') return `Removed ${what} ${e.id}`;
  if (e.op === 'modify') {
    const seg = e.set?.segment as [[number, number], [number, number]] | undefined;
    const parts = Object.entries(e.set ?? {}).map(([k, v]) => (k === 'segment' && seg ? `opening ${m(Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]))}` : `${k} → ${String(v)}`));
    return `${what[0].toUpperCase()}${what.slice(1)} ${e.id}: ${parts.join(', ')}`;
  }
  return JSON.stringify(e);
}
