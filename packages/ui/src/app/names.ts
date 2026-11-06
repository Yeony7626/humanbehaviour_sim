// Display names (P6 visual review round 2, R2F10b/d): one name per room, used by the plan labels, findings, ribbons,
// door callouts and popovers; plain-language room lists grouped into zones, and plain side / direction words.
import type { Plan, Room } from '@behavior-sim/sim-core';
import { floorNameOf } from '../view/floors';

/** The label as drawn, without "Proposed" (the raw source of every name below). */
export const rawLabel = (r: Pick<Room, 'id' | 'label'>) => (r.label ?? idName(r.id)).replace(/^Proposed\s+/i, '').trim();

/** A level as named in finding and table text: a level id carrying a source GUID (a Revit import) reads as its short
 *  floor name ("L1", "Parking"; owner 2026-11-06, no raw ids as text); a hand-written id ("L00") is kept as it is, so the
 *  pinned diagnosis texts of the fixture plans (P6 gates) do not move. */
export const levelName = (plan: Plan, level: string): string => (GUID.test(level) ? floorNameOf(plan, level) : level);

/** A source GUID in an id ("stair-96412cdb-0c3a-…", a Revit element or level id). */
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-/i;
/** Name of an unlabelled room from its id (owner 2026-11-06, no raw Revit ids as text): an id carrying a source GUID
 *  reads as its leading words ("stair-96412cdb-…" → "Stair", "Room" when none); any other id is kept as it is. */
export function idName(id: string): string {
  const m = GUID.exec(id);
  if (!m) return id;
  const head = id.slice(0, m.index).replace(/[-_:@\s]+/g, ' ').trim();
  return head ? head[0].toUpperCase() + head.slice(1) : 'Room';
}

/** Short tag of a room kind in a code ("PO-EN-N4"): only rooms that carry a number code get one. */
const KIND_CODE: [RegExp, string][] = [
  [/^private office$/i, 'PO'], [/^meeting room$/i, 'MR'], [/^conference$/i, 'CONF'], [/^lounge focus room$/i, 'LFR'], [/^focus room$/i, 'FR'],
  [/^open plan$/i, 'OP'], [/^stair$/i, 'ST'], [/^office$/i, 'OF'], [/^unit$/i, 'U'], [/^workstation$/i, 'WS'],
];
/** "east wing north" → "EN", "west wing" → "W" (R4-FIX9a: office codes prefixed by wing, so N4 of two wings differ). */
function wingCode(zone: string): string {
  const m = /^\s*(north|south|east|west)\s+wing\b(.*)$/i.exec(zone);
  if (!m) return '';
  const rest = m[2].replace(/,/g, ' ').trim().split(/\s+/).filter((w) => /^(north|south|east|west)$/i.test(w)).map((w) => w[0].toUpperCase()).join('');
  return m[1][0].toUpperCase() + rest;
}
export interface RoomLabel { /** "PO-EN-N4", '' when the room has no number code. */ code: string; /** "Private office", "Women's WC", "Coffee Bar". */ name: string; /** "PO-EN-N4 · Private office", or the name alone. */ full: string }
const labelCache = new WeakMap<object, RoomLabel>();
/**
 * The one room label (P6 visual review round 4, R4-FIX9a): every plan label, callout, finding, table cell, Flow sentence
 * and A/B label uses it. A room with a number code ("Private Office N4 (east wing north)", "Meeting Room (west wing N1)")
 * becomes code + kind ("PO-EN-N4 · Private office", "MR-W-N1 · Meeting room"); WCs read "Women's WC" / "Men's WC"; any
 * other room keeps its drawn name. On the plan either the code alone or code + name is shown, never another word.
 */
export function roomLabel(r: Pick<Room, 'id' | 'label'>): RoomLabel {
  const hit = labelCache.get(r);
  if (hit) return hit;
  const raw = rawLabel(r);
  let out: RoomLabel;
  if (/\bwomen'?s\b.*\b(room|wc|toilets?|washroom)\b/i.test(raw)) out = { code: '', name: "Women's WC", full: "Women's WC" };
  else if (/\bmen'?s\b.*\b(room|wc|toilets?|washroom)\b/i.test(raw)) out = { code: '', name: "Men's WC", full: "Men's WC" };
  else {
    const zone = /\(([^)]*)\)/.exec(raw)?.[1]?.trim() ?? '';
    const bare = raw.replace(/\([^)]*\)/g, '').trim();
    const m = /^(.*?)\s+([A-Z]{0,3}\d+[A-Z]?)$/.exec(bare);
    // The number code: a trailing token of the bare name ("Private Office N4"), or of a wing zone ("(west wing N1)").
    const zm = /^(.*\bwing\b[^A-Z0-9]*?)\s*([A-Z]{1,3}\d*[A-Z]?)$/.exec(zone);
    const base = (m ? m[1] : bare).trim(), num = m ? m[2] : zm && /\d|^[NSEW]{1,2}$/.test(zm[2]) ? zm[2] : '';
    const kind = KIND_CODE.find(([re]) => re.test(base))?.[1] ?? '';
    if (kind && num) {
      const wing = wingCode(zm ? zm[1] : zone);
      const code = [kind, wing, num].filter(Boolean).join('-');
      const name = base[0].toUpperCase() + base.slice(1).toLowerCase();
      out = { code, name, full: `${code} · ${name}` };
    } else out = { code: '', name: raw, full: raw };
  }
  labelCache.set(r, out);
  return out;
}

/** The room's display name: its one label (R4-FIX9a), else the fallback. */
export function displayName(r: Pick<Room, 'id' | 'label'> | undefined, fallback = ''): string {
  if (!r) return fallback;
  return roomLabel(r).full;
}

/** Display name of a room id in a plan (the id itself when the plan has no such room). */
export function roomName(plan: Plan, id: string): string {
  return displayName(plan.rooms.find((r) => r.id === id), id);
}

/** "Private Office N4 (east wing north)" → { kind: "private offices", zone: "east wing north", code: "N4" }. */
function parts(name: string): { base: string; zone: string; code: string } {
  const zone = /\(([^)]*)\)/.exec(name)?.[1]?.trim() ?? '';
  const bare = name.replace(/\([^)]*\)/g, '').trim();
  const m = /^(.*?)\s+([A-Z]{0,3}\d+[A-Z]?)$/.exec(bare);
  return m ? { base: m[1], zone, code: m[2] } : { base: bare, zone, code: '' };
}

const plural = (s: string, n: number) => (n === 1 ? s.toLowerCase() : `${s.toLowerCase().replace(/y$/, 'ie')}s`);

/** Codes in order, consecutive runs of one letter collapsed: N4, N5, E1, E2, E3 → "N4–N5, E1–E3". */
export function codeRuns(codes: string[]): string {
  const parsed = codes.map((c) => { const m = /^([A-Z]*)(\d+)([A-Z]?)$/.exec(c); return m && !m[3] ? { p: m[1], n: Number(m[2]), c } : { p: c, n: NaN, c }; });
  const groups = new Map<string, number[]>(), other: string[] = [];
  for (const x of parsed) { if (Number.isFinite(x.n)) (groups.get(x.p) ?? groups.set(x.p, []).get(x.p)!).push(x.n); else other.push(x.c); }
  const out: string[] = [];
  for (const [p, ns] of groups) {
    const s = [...new Set(ns)].sort((a, b) => a - b);
    for (let i = 0; i < s.length;) {
      let j = i;
      while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
      out.push(j > i ? `${p}${s[i]}–${p}${s[j]}` : `${p}${s[i]}`);
      i = j + 1;
    }
  }
  return [...out, ...other].join(', ');
}

/**
 * Room list in plain language: rooms that share a base name and a zone collapse into "10 private offices in the east
 * wing north: N4–N5, E1–E3"; other rooms keep their display names. At most `max` groups, then "and N more".
 */
export function roomList(plan: Plan, ids: string[], max = 4): string {
  // Grouped on the drawn labels (base + zone + number), so "5 private offices in the east wing north: N4–N5, E1–E3";
  // a single room keeps its one display name (R4-FIX9a).
  const byRaw = new Map<string, string>();
  const names = [...new Set(ids)].map((id) => { const r = plan.rooms.find((x) => x.id === id); const raw = r ? rawLabel(r) : id; if (r) byRaw.set(raw, displayName(r)); return raw; });
  const groups = new Map<string, { base: string; zone: string; codes: string[]; names: string[] }>();
  for (const n of names) {
    const p = parts(n), k = p.code ? `${p.base}|${p.zone}` : `=${n}`;
    const g = groups.get(k) ?? groups.set(k, { base: p.base, zone: p.zone, codes: [], names: [] }).get(k)!;
    g.names.push(n); if (p.code) g.codes.push(p.code);
  }
  const txt = [...groups.values()].map((g) => (g.codes.length > 1
    ? `${g.codes.length} ${plural(g.base, g.codes.length)}${g.zone ? ` in the ${g.zone}` : ''}: ${codeRuns(g.codes)}`
    : byRaw.get(g.names[0]) ?? g.names[0]));
  return txt.length > max ? `${txt.slice(0, max).join('; ')} and ${txt.length - max} more` : txt.join('; ');
}

const inPoly = (p: readonly (readonly [number, number])[], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};

/**
 * A vertical link in plain words (P6 visual review round 5, R5-FIX2: never a raw id such as "el-a1" or "st-4"): a stair
 * by the stair room at its stop, as the plan labels it ("ST-4 · Stair"); a lift car "lift A1"; a car without a number
 * "service lift"; a bank "lift bank A–B" (see `bankName`).
 */
export function verticalName(plan: Plan, id: string, level?: string): string {
  const v = plan.vertical_links.find((x) => x.id === id);
  const m = /^[a-z]+-([a-z]+)(\d+)$/i.exec(id);
  if (!v || v.type === 'elevator') {
    if (m) return `lift ${m[1].toUpperCase()}${m[2]}`;
    const w = /-([a-z]+)$/i.exec(id)?.[1];
    return v?.type === 'elevator' || !v ? (w ? `${w.toLowerCase()} lift` : 'lift') : id;
  }
  const s = (level ? v.stops.find((x) => x.level === level) : undefined) ?? v.stops[0];
  const stairs = s ? plan.rooms.filter((r) => r.level === s.level && r.tag === 'stair') : [];
  const room = s && (stairs.find((r) => inPoly(r.polygon, s.point[0], s.point[1])) ?? stairs
    .map((r) => ({ r, d: Math.min(...r.polygon.map((p) => Math.hypot(p[0] - s.point[0], p[1] - s.point[1]))) }))
    .filter((x) => x.d < 3).sort((a, b) => a.d - b.d)[0]?.r);
  if (room) return displayName(room);
  const n = /(\d+)$/.exec(id)?.[1];
  return n ? `stair ${n}` : 'stair';
}

/** "A1" of a lift car element id ("el-a1:L02"), for member lines of a bank. */
export const carName = (plan: Plan, elementId: string) => verticalName(plan, elementId.replace(/:[^:]*$/, ''));

/** A room name without a "(type)" suffix that repeats it ("Meeting room (meeting room)" → the name alone, R5-FIX7). */
export function withType(name: string, type: string): string {
  const t = type.toLowerCase().replace(/[^a-z]+/g, ' ').trim(), n = name.toLowerCase();
  return !t || t.split(' ').every((w) => w.length < 3 || n.includes(w.replace(/s$/, ''))) ? name : `${name} (${type})`;
}

const deskCache = new WeakMap<Plan, Map<string, string>>();
/**
 * A desk in plain words (R5-FIX7): "Desk 8, row 6, Open Plan (east wing, south)" — rows are the desks of one room at the
 * same y (± 0.6 m), numbered from the north; desks numbered from the west within a row. A room with one desk: "Desk in
 * PO-EN-N4 · Private office". Unknown ids are returned as they are.
 */
export function deskName(plan: Plan, anchorId: string): string {
  let m = deskCache.get(plan);
  if (!m) {
    m = new Map();
    const desks = plan.targets.filter((t) => t.type === 'desk');
    const byRoom = new Map<string, typeof desks>();
    for (const t of desks) {
      const room = (t as { room?: string }).room ?? plan.rooms.find((r) => r.level === t.level && inPoly(r.polygon, t.point[0], t.point[1]))?.id ?? '';
      (byRoom.get(room) ?? byRoom.set(room, []).get(room)!).push(t);
    }
    for (const [roomId, ts] of byRoom) {
      const where = roomName(plan, roomId);
      if (ts.length === 1) { m.set(ts[0].id, `Desk in ${where}`); continue; }
      const rows: (typeof ts)[] = [];
      for (const t of [...ts].sort((a, b) => b.point[1] - a.point[1])) {
        const row = rows.find((r) => Math.abs(r[0].point[1] - t.point[1]) <= 0.6);
        if (row) row.push(t); else rows.push([t]);
      }
      rows.forEach((r, i) => r.sort((a, b) => a.point[0] - b.point[0]).forEach((t, k) => m!.set(t.id, rows.length > 1 ? `Desk ${k + 1}, row ${i + 1}, ${where}` : `Desk ${k + 1}, ${where}`)));
    }
    deskCache.set(plan, m);
  }
  return m.get(anchorId) ?? (plan.rooms.some((r) => r.id === anchorId) ? roomName(plan, anchorId) : anchorId);
}

/** Plate side of a point in plain words, plan frame (true north is not in contract 1): "east end" etc. are read as
 *  +x = east, +y = north of the drawing. */
export function planSide(dx: number, dy: number): string {
  const ew = dx > 0 ? 'east' : 'west', ns = dy > 0 ? 'north' : 'south';
  if (Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15) return 'middle of the plate';
  if (Math.abs(dx) >= 0.2 && Math.abs(dy) >= 0.2) return `${ns}-${ew} corner`;
  return Math.abs(dx) >= Math.abs(dy) ? `${ew} end` : `${ns} side`;
}

/**
 * Readable desk name, place first (UX loop 1, R7a): "East wing north open plan · row 1, desk 4". The code stays in a
 * tooltip only. Same desks, rows and order as deskName.
 */
export function deskLabel(plan: Plan, anchorId: string): string {
  const n = deskName(plan, anchorId);
  let m = /^Desk (\d+), row (\d+), (.*)$/.exec(n);
  if (m) return `${m[3]} · row ${m[2]}, desk ${m[1]}`;
  m = /^Desk (\d+), (.*)$/.exec(n);
  if (m) return `${m[2]} · desk ${m[1]}`;
  m = /^Desk in (.*)$/.exec(n);
  return m ? `${m[1]} · desk` : n;
}
