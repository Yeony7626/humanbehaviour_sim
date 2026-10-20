// Display names (P6 visual review round 2, R2F10b/d): one name per room, used by the plan labels, findings, ribbons,
// door callouts and popovers; plain-language room lists grouped into zones, and plain side / direction words.
import type { Plan, Room } from '@behavior-sim/sim-core';

/** The room's display name: its label without "Proposed", else its id. */
export function displayName(r: Pick<Room, 'id' | 'label'> | undefined, fallback = ''): string {
  if (!r) return fallback;
  return (r.label ?? r.id).replace(/^Proposed\s+/i, '').trim();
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
  const names = [...new Set(ids)].map((id) => roomName(plan, id));
  const groups = new Map<string, { base: string; zone: string; codes: string[]; names: string[] }>();
  for (const n of names) {
    const p = parts(n), k = p.code ? `${p.base}|${p.zone}` : `=${n}`;
    const g = groups.get(k) ?? groups.set(k, { base: p.base, zone: p.zone, codes: [], names: [] }).get(k)!;
    g.names.push(n); if (p.code) g.codes.push(p.code);
  }
  const txt = [...groups.values()].map((g) => (g.codes.length > 1
    ? `${g.codes.length} ${plural(g.base, g.codes.length)}${g.zone ? ` in the ${g.zone}` : ''}: ${codeRuns(g.codes)}`
    : g.names[0]));
  return txt.length > max ? `${txt.slice(0, max).join('; ')} and ${txt.length - max} more` : txt.join('; ');
}

/** Plate side of a point in plain words, plan frame (true north is not in contract 1): "east end" etc. are read as
 *  +x = east, +y = north of the drawing. */
export function planSide(dx: number, dy: number): string {
  const ew = dx > 0 ? 'east' : 'west', ns = dy > 0 ? 'north' : 'south';
  if (Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15) return 'middle of the plate';
  if (Math.abs(dx) >= 0.2 && Math.abs(dy) >= 0.2) return `${ns}-${ew} corner`;
  return Math.abs(dx) >= Math.abs(dy) ? `${ew} end` : `${ns} side`;
}
