// Residential as context (spec §11.8 W11; owner 2026-11-05, "no, no scope. just resi. as context."; spec OK 2026-11-06,
// WB36–WB43). Pure: it reads a `building:` review draft and returns which rooms and links are drawn as "Residential (not
// simulated)" and the opened plan without them. The draft itself is never edited (the review can be reopened). It applies to
// every `building:` draft with a unit and a non-residential use; there is no per-building, per-level or per-run choice.
//
// Evaluation order (W11): (i) stop reading — for each anchor (office anchor or unit) on a non-grade level, the link stop
// nearest to it walking on its own level serves it (portal graph: door midpoints and stops, straight lines inside a room; ties
// in plan order); a lift bank (§7.1: same stop rooms) is read on the union of its cars' anchors (D5). (ii) kept rooms: office
// anchors, public rooms, recognised outdoor rooms, rooms holding an office stop, stair rooms of a stair with an office stop.
// (iii) rooms: 1 units, 3 shafts of a residential car, 4 circulation components, 5 residential landings of a mixed corridor,
// then (amendments 2026-11-06 (f)) 6 rooms whose native name marks them residential, 7 rooms reached only through homes, and
// the section rule (all pieces `<base>@<level>` of one native room take one result). Parking levels ((d)): rules 4–7 and the
// section rule make no room context there, and a parking level is never a context level.
// (iv) links: 2 residential links, and links serving no anchor whose stops all land in context rooms.
import { isPassable, pointInPolygon, type Door, type Entrance, type Pt, type VerticalLink } from '@behavior-sim/sim-core';
import type { NativeDraft, NativeRoom } from './review';
import { readingReportOf } from './readingReport';

export const CONTEXT_LABEL = 'Residential (not simulated)';

export interface ContextReason { id: string; rule: 1 | 2 | 3 | 4 | 5 | 6 | 7; evidence: string; label: string }
export interface ResidentialContext {
  /** Context room ids, in draft order. */
  rooms: string[];
  /** Context link ids (rule 2), in draft order. */
  links: string[];
  /** Level ids with no simulated room other than kept stair rooms. */
  levels: string[];
  reasons: ContextReason[];
  /** Links that are not context: the stops they keep (index into `stops`), and whether they are left with < 2. */
  trimmed: { id: string; keep: number[] }[];
  /** Review notes ("‹bank› serves both uses"). */
  notes: string[];
}

/** The drawing record written to the opened plan's `native_source.residential_context` (W11 "Drawing record"). */
export interface ResidentialContextRecord {
  levels: string[];
  rooms: { id: string; level: string; label?: string; polygon: Pt[]; openToBelow?: boolean }[];
  doors: { id: string; level: string; kind?: string; segment: [Pt, Pt] }[];
  links: { id: string; type: string; stops: { level: string; point: Pt }[] }[];
  entrances: string[];
  reasons: { id: string; rule: number; evidence: string }[];
}

const isOffice = (r: NativeRoom | undefined) => !!r && (r.tag === 'open-plan' || r.tag === 'cellular');
const isUnit = (r: NativeRoom | undefined) => !!r && r.tag === 'unit';
const isAnchorRoom = (r: NativeRoom | undefined) => isOffice(r) || isUnit(r);
const isPublic = (r: NativeRoom) => r.tag === 'retail' || (r.tag === 'cafe-kitchen' && r.access === 'public');
const isOutdoor = (r: NativeRoom) => r.sourceUse?.kind === 'outdoor';
const passable = (d: { kind?: Door['kind'] }) => isPassable({ kind: d.kind ?? 'door' } as Door);
const mid = (s: [Pt, Pt]): Pt => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Whether the draft falls under W11: a `building:` draft with ≥ 1 unit and ≥ 1 office anchor, public room or outdoor room. */
export function residentialContextApplies(draft: NativeDraft): boolean {
  const ns = draft.native_source as Record<string, unknown> | undefined;
  const building = !!ns && typeof ns === 'object' && !!ns.buildingAssembly && !ns.groundAssembly;
  return building && draft.rooms.some(isUnit) && draft.rooms.some((r) => isOffice(r) || isPublic(r) || isOutdoor(r));
}

/** W11 (d): a parking level is `kind: "parkade"` or a native name matching `\bpark(?:ing|ade)\b` (the W1 / building.py test). */
export const isParkingLevel = (l: { kind?: string; name?: string } | undefined): boolean => !!l && (l.kind === 'parkade' || /\bpark(?:ing|ade)\b/i.test(l.name ?? ''));

/** W11 rule 6: the room's native name (after "Revit room name: " in `sourceUse.evidence`, up to ";"; else its label). */
export function nativeRoomName(r: NativeRoom): string {
  const m = /Revit room name: ([^;]*)/.exec(r.sourceUse?.evidence ?? '');
  return m ? m[1] : r.label ?? '';
}
/** W11 rule 6: the native name, normalised as programme.py does (NFKD, ascii, lower case, non-alphanumerics → space), marks it residential. */
export function namedResidential(r: NativeRoom): boolean {
  const text = nativeRoomName(r).normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return /\bresiden(?:t|ts|tial|ce)\b/.test(text);
}

const gradeOf = (draft: NativeDraft) => {
  const g = new Set(draft.levels.filter((l) => l.kind === 'ground' || l.grade === true).map((l) => l.id));
  return (level: string) => g.has(level);
};

/** The landing room of a stop: its stated room, else the room containing its point. */
function stopRoom(draft: NativeDraft, stop: VerticalLink['stops'][number]): string | undefined {
  if (stop.room) return stop.room;
  return draft.rooms.find((r) => r.level === stop.level && pointInPolygon(stop.point, r.polygon))?.id;
}

/** (i) The stop nearest to an anchor on its own level: Dijkstra over the anchor's doors, door midpoints and stops. */
function nearestStop(draft: NativeDraft, anchor: NativeRoom, rooms: Map<string, NativeRoom>): { link: number; stop: number } | undefined {
  const level = anchor.level;
  const doors = draft.doors.filter((d) => d.level === level && passable(d) && d.rooms && d.rooms.length === 2);
  const stops: { link: number; stop: number; room?: string; point: Pt }[] = [];
  draft.vertical_links.forEach((l, li) => l.stops.forEach((s, si) => { if (s.level === level) stops.push({ link: li, stop: si, room: stopRoom(draft, s), point: s.point }); }));
  let best: { link: number; stop: number; d: number } | undefined;
  const offer = (c: { link: number; stop: number }, d: number) => {
    if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && (c.link < best.link || (c.link === best.link && c.stop < best.stop)))) best = { ...c, d };
  };
  for (const s of stops) if (s.room === anchor.id) offer(s, 0); // a stop inside the anchor itself
  const D = new Map<number, number>(), done = new Set<number>();
  doors.forEach((d, i) => { if (d.rooms!.includes(anchor.id)) D.set(i, 0); });
  for (;;) {
    let u = -1, du = Infinity;
    for (const [k, v] of D) if (!done.has(k) && v < du) { u = k; du = v; }
    if (u < 0 || (best && du > best.d + 1e-9)) break;
    done.add(u);
    const pu = mid(doors[u].segment as [Pt, Pt]);
    for (const rid of doors[u].rooms!) {
      if (rid === 'outside' || rid === anchor.id) continue;
      if (isAnchorRoom(rooms.get(rid))) continue; // another anchor is not walked through
      for (const s of stops) if (s.room === rid) offer(s, du + dist(pu, s.point));
      doors.forEach((e, j) => {
        if (j === u || done.has(j) || !e.rooms!.includes(rid)) return;
        const nd = du + dist(pu, mid(e.segment as [Pt, Pt]));
        if (nd < (D.get(j) ?? Infinity)) D.set(j, nd);
      });
    }
  }
  return best && { link: best.link, stop: best.stop };
}

/** Classify the draft (W11). Pure: the draft is not edited. Returns empty lists when W11 does not apply. */
export function classifyResidentialContext(draft: NativeDraft): ResidentialContext {
  const empty: ResidentialContext = { rooms: [], links: [], levels: [], reasons: [], trimmed: [], notes: [] };
  if (!residentialContextApplies(draft)) return empty;
  const rooms = new Map(draft.rooms.map((r) => [r.id, r]));
  const grade = gradeOf(draft);
  const links = draft.vertical_links;
  const label = (id: string) => rooms.get(id)?.label || id;
  const levelName = (id: string) => draft.levels.find((l) => l.id === id)?.name || id;
  const parkingIds = new Set(draft.levels.filter(isParkingLevel).map((l) => l.id));
  const parking = (level: string) => parkingIds.has(level);

  // ---- (i) stop reading ----
  const served = links.map(() => new Set<string>());
  const officeStops = new Set<string>(); // `${link index}:${stop index}`
  for (const r of draft.rooms) {
    if (!isAnchorRoom(r) || grade(r.level)) continue;
    const s = nearestStop(draft, r, rooms);
    if (!s) continue;
    served[s.link].add(r.id);
    if (isOffice(r)) officeStops.add(`${s.link}:${s.stop}`);
  }
  // A stair = its flights chained through shared (level, room) stops.
  const stairIdx = links.map((l, i) => (l.type === 'stair' ? i : -1)).filter((i) => i >= 0);
  const parent = new Map<number, number>(stairIdx.map((i) => [i, i]));
  const find = (i: number): number => { let p = parent.get(i)!; while (p !== parent.get(p)) p = parent.get(p)!; parent.set(i, p); return p; };
  const at = new Map<string, number>();
  for (const i of stairIdx) for (const s of links[i].stops) {
    const k = `${s.level}|${stopRoom(draft, s) ?? ''}`;
    if (at.has(k)) parent.set(find(i), find(at.get(k)!)); else at.set(k, i);
  }
  // W14.4: classify every flight of a 3D stair chain on the same union of served anchors.
  // Older level captures retain their existing output, including the W11 pins.
  const in3d = draft.rooms.some(room => typeof room.sourceUse?.openToBelow === 'boolean') || readingReportOf(draft).mode === '3d';
  // §7.1 banks: elevators with the same set of (level, landing room) stops.
  const bankKey = (l: VerticalLink, i: number) => l.type === 'elevator' ? 'bank|' + l.stops.map((s) => `${s.level}|${stopRoom(draft, s) ?? ''}`).sort().join(';')
    : in3d && l.type === 'stair' ? 'stair|' + find(i) : 'link|' + l.id;
  const banks = new Map<string, number[]>();
  links.forEach((l, i) => { const k = bankKey(l, i); banks.set(k, [...(banks.get(k) ?? []), i]); });
  const notes: string[] = [];
  const residentialLink = new Set<number>(), officeLink = new Set<number>(), servesNone = new Set<number>();
  for (const members of banks.values()) {
    const union = new Set(members.flatMap((i) => [...served[i]]));
    const hasOffice = [...union].some((id) => isOffice(rooms.get(id))), hasUnit = [...union].some((id) => isUnit(rooms.get(id)));
    if (members.some((i) => links[i].stops.some((_, si) => officeStops.has(`${i}:${si}`)))) members.forEach((i) => officeLink.add(i));
    if (!union.size) { members.forEach((i) => servesNone.add(i)); continue; }
    if (hasUnit && !hasOffice) members.forEach((i) => residentialLink.add(i));
    else if (hasUnit && hasOffice && members.length > 1) notes.push(`${members.map((i) => links[i].id).join(' + ')} serves both uses: ${[...union].map(label).join(', ')}.`);
  }

  // ---- (ii) kept rooms ----
  const kept = new Set<string>(), keptStair = new Set<string>();
  for (const r of draft.rooms) if (isOffice(r) || isPublic(r) || isOutdoor(r)) kept.add(r.id);
  for (const key of officeStops) { const [li, si] = key.split(':').map(Number); const rid = stopRoom(draft, links[li].stops[si]); if (rid) kept.add(rid); }
  // One flight with an office stop keeps every stair room.
  const officeStair = new Set(stairIdx.filter((i) => links[i].stops.some((_, si) => officeStops.has(`${i}:${si}`))).map(find));
  for (const i of stairIdx) if (officeStair.has(find(i))) for (const s of links[i].stops) { const rid = stopRoom(draft, s); if (rid) { kept.add(rid); keptStair.add(rid); } }

  // ---- (iii) rooms ----
  const context = new Map<string, ContextReason>();
  const put = (id: string, rule: ContextReason['rule'], evidence: string) => { if (!context.has(id)) context.set(id, { id, rule, evidence, label: CONTEXT_LABEL }); };
  for (const r of draft.rooms) if (isUnit(r)) put(r.id, 1, `rule 1: a unit (${r.label || r.id}); residential use is shown as context, not simulated.`);
  // Rule 3: the shaft rooms of a residential car — by id (`<car>` / `<car>@<level>`, the bridge's `revit-lift-<car>`), else
  // the shaft room beside its stops (≤ 2 m) and every shaft room with the same footprint on another level.
  const shafts = draft.rooms.filter((r) => r.reviewRole === 'elevator-shaft');
  const near = (poly: Pt[], p: Pt) => Math.min(...poly.map((a, k) => { const b = poly[(k + 1) % poly.length]; const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }));
  const sameFootprint = (a: Pt[], b: Pt[]) => a.length === b.length && a.every((p, k) => Math.abs(p[0] - b[k][0]) <= 1e-6 && Math.abs(p[1] - b[k][1]) <= 1e-6);
  for (const i of residentialLink) {
    const l = links[i];
    if (l.type !== 'elevator') continue;
    const car = l.id.replace(/^revit-lift-/, '');
    let mine = shafts.filter((r) => r.id === car || r.id.startsWith(car + '@'));
    if (!mine.length) {
      mine = shafts.filter((r) => l.stops.some((s) => s.level === r.level && !pointInPolygon(s.point, r.polygon) && near(r.polygon, s.point) <= 2));
      mine = shafts.filter((r) => mine.includes(r) || mine.some((m) => sameFootprint(m.polygon, r.polygon)));
    }
    for (const r of mine) put(r.id, 3, `rule 3: the shaft of residential lift ${l.id}${r.label ? ` (${r.label})` : ''}.`);
  }
  // Rule 4: circulation components per level (rooms neither anchors nor kept, joined by passable thresholds).
  const residentialStopRooms = new Map<string, string[]>(); // room → residential link ids stopping in it
  for (const i of residentialLink) for (const s of links[i].stops) { const rid = stopRoom(draft, s); if (rid) residentialStopRooms.set(rid, [...(residentialStopRooms.get(rid) ?? []), links[i].id]); }
  const officeLinkStopRooms = new Set<string>();
  for (const i of officeLink) for (const s of links[i].stops) { const rid = stopRoom(draft, s); if (rid) officeLinkStopRooms.add(rid); }
  const officeStopRooms = new Set<string>();
  for (const key of officeStops) { const [li, si] = key.split(':').map(Number); const rid = stopRoom(draft, links[li].stops[si]); if (rid) officeStopRooms.add(rid); }
  const free = (r: NativeRoom) => !isAnchorRoom(r) && !kept.has(r.id) && !context.has(r.id);
  const doorsOf = (id: string) => draft.doors.filter((d) => d.rooms?.includes(id));
  const seen = new Set<string>();
  for (const start of draft.rooms) {
    if (seen.has(start.id) || !free(start) || parking(start.level)) continue; // (d): no rule 4 / 5 on a parking level
    const comp: NativeRoom[] = [], queue = [start];
    seen.add(start.id);
    while (queue.length) {
      const r = queue.shift()!;
      comp.push(r);
      for (const d of doorsOf(r.id)) if (passable(d)) for (const o of d.rooms!) {
        const q = rooms.get(o);
        if (!q || seen.has(o) || q.level !== r.level || !free(q)) continue;
        seen.add(o); queue.push(q);
      }
    }
    const ids = new Set(comp.map((r) => r.id));
    const unitDoor = comp.some((r) => doorsOf(r.id).some((d) => passable(d) && d.rooms!.some((o) => isUnit(rooms.get(o)))));
    const resStop = comp.some((r) => residentialStopRooms.has(r.id));
    const officeDoor = comp.some((r) => doorsOf(r.id).some((d) => d.rooms!.some((o) => isOffice(rooms.get(o)))));
    const officeStop = comp.some((r) => officeStopRooms.has(r.id));
    const g = grade(start.level);
    const keptDoor = g && comp.some((r) => doorsOf(r.id).some((d) => passable(d) && d.rooms!.some((o) => !ids.has(o) && kept.has(o))));
    const officeLinkStop = g && comp.some((r) => officeLinkStopRooms.has(r.id));
    const names = comp.map((r) => r.label || r.id).join(', ');
    if ((unitDoor || resStop) && !officeDoor && !officeStop && !keptDoor && !officeLinkStop) {
      const why = unitDoor ? 'a unit door opens into it' : `residential link ${[...new Set(comp.flatMap((r) => residentialStopRooms.get(r.id) ?? []))].join(', ')} stops in it`;
      for (const r of comp) put(r.id, 4, `rule 4: residential circulation on ${levelName(r.level)} (${names}): ${why}; no office door, no office stop${g ? ', no door to a kept room and no office-link stop' : ''}.`);
    } else if ((unitDoor || resStop) && officeDoor) {
      // Rule 5: in a mixed corridor, a residential landing with no door to an office anchor is cut off from the office side.
      for (const r of comp) {
        if (!residentialStopRooms.has(r.id) || officeStopRooms.has(r.id)) continue;
        if (doorsOf(r.id).some((d) => d.rooms!.some((o) => isOffice(rooms.get(o))))) continue;
        put(r.id, 5, `rule 5: landing of residential link ${residentialStopRooms.get(r.id)!.join(', ')} in a corridor shared with offices; no door to an office.`);
      }
    }
  }

  // Rule 6 (2026-11-06 (f2)): a room whose native name marks it residential is context, even when rule 4 keeps its component
  // or it holds an office stop (that link then loses the stop in (iv)). Never an office anchor, public room, outdoor room or
  // kept stair room; never on a parking level. The rest of its component is left to rule 7. Rule order (2026-11-06, D2):
  // rules 1–5, 6, 7, then the section rule; the first rule that makes a piece context claims it, so a section `<base>@<level>`
  // whose own name matches is claimed here with its own name evidence, and "section of ‹base›" is left to the pieces the
  // section rule decides.
  for (const r of draft.rooms) {
    if (context.has(r.id) || parking(r.level) || isOffice(r) || isPublic(r) || isOutdoor(r) || keptStair.has(r.id) || !namedResidential(r)) continue;
    put(r.id, 6, `rule 6: the room's name marks it residential (${nativeRoomName(r) || r.id}); a residential core is not shared with other uses.`);
  }
  // Rule 7 (2026-11-06 (f3)), repeated until nothing changes: rooms with no way in once the context is removed. Read on the
  // components of candidate rooms (not kept, not an anchor, not context, not on a parking level, ≥ 1 passable threshold)
  // joined by passable thresholds: a component is context when every passable threshold out of it leads to a unit or a
  // context room (≥ 1 does). So a room behind another such room (Bike Room → Parcel Room → lobby) is reached too.
  const keptNow = (id: string) => kept.has(id) && !context.has(id);
  const candidate = (r: NativeRoom | undefined): r is NativeRoom => !!r && !isAnchorRoom(r) && !keptNow(r.id) && !context.has(r.id) && !parking(r.level) && doorsOf(r.id).some(passable);
  for (let changed = true; changed;) {
    changed = false;
    const seen7 = new Set<string>();
    for (const start of draft.rooms) {
      if (seen7.has(start.id) || !candidate(start)) continue;
      const comp: NativeRoom[] = [], queue = [start];
      seen7.add(start.id);
      let closed = true, homes = false;
      while (queue.length) {
        const r = queue.shift()!;
        comp.push(r);
        for (const d of doorsOf(r.id)) if (passable(d)) for (const o of d.rooms!) {
          if (o === r.id) continue;
          const q = rooms.get(o);
          if (q && (isUnit(q) || context.has(o))) { homes = true; continue; }
          if (!candidate(q)) { closed = false; continue; }
          if (!seen7.has(o)) { seen7.add(o); queue.push(q); }
        }
      }
      if (!closed || !homes) continue;
      const names = comp.map((x) => x.label || x.id).join(', ');
      for (const r of comp) put(r.id, 7, `rule 7: reached only through homes or residential context (${names}); no way in once the context is removed.`);
      changed = true;
    }
  }
  // Section rule (2026-11-06 (f1)): the pieces of one native room (the base and its `<base>@<level>` sections) take one
  // result. Any piece context and no piece kept → every piece context, with the source piece's rule number. Partly kept: the
  // pieces keep their own results and the review notes it. Never on a parking level.
  const pieces = new Map<string, NativeRoom[]>();
  for (const r of draft.rooms) { const b = r.id.split('@')[0]; pieces.set(b, [...(pieces.get(b) ?? []), r]); }
  for (const [b, ps] of pieces) {
    if (ps.length < 2) continue;
    const src = ps.find((p) => p.id === b && context.has(p.id)) ?? ps.find((p) => context.has(p.id));
    if (!src) continue;
    const baseLabel = rooms.get(b)?.label || src.label || b;
    if (ps.some((p) => keptNow(p.id))) { notes.push(`${baseLabel} partly residential: its kept pieces stay simulated, its residential pieces are context.`); continue; }
    const from = context.get(src.id)!;
    for (const p of ps) if (!context.has(p.id) && !parking(p.level)) put(p.id, from.rule, `rule ${from.rule}: section of ${baseLabel}; one native room takes one result (${from.evidence.replace(/^rule \d: /, '')})`);
  }

  // ---- (iv) links ----
  const ctxLinks = new Map<string, ContextReason>();
  const trimmed: ResidentialContext['trimmed'] = [];
  links.forEach((l, i) => {
    const landing = l.stops.map((s) => stopRoom(draft, s));
    if (residentialLink.has(i)) { ctxLinks.set(l.id, { id: l.id, rule: 2, evidence: `rule 2: serves units only (${[...new Set(banksOf(i).flatMap((j) => [...served[j]]))].map(label).join(', ')}), from the stops served.`, label: CONTEXT_LABEL }); return; }
    if (servesNone.has(i) && landing.every((rid) => !!rid && context.has(rid))) { ctxLinks.set(l.id, { id: l.id, rule: 2, evidence: 'rule 2: serves no anchor and every stop lands in a residential context room, from the stops served.', label: CONTEXT_LABEL }); return; }
    const keep = landing.map((rid, k) => (rid && context.has(rid) ? -1 : k)).filter((k) => k >= 0);
    if (keep.length !== l.stops.length) trimmed.push({ id: l.id, keep });
  });
  function banksOf(i: number) { return banks.get(bankKey(links[i], i)) ?? [i]; }

  const levels = draft.levels.filter((lv) => !parking(lv.id) && draft.rooms.some((r) => r.level === lv.id) && draft.rooms.filter((r) => r.level === lv.id).every((r) => context.has(r.id) || keptStair.has(r.id))).map((lv) => lv.id);
  return {
    rooms: draft.rooms.filter((r) => context.has(r.id)).map((r) => r.id),
    links: links.filter((l) => ctxLinks.has(l.id)).map((l) => l.id),
    levels,
    reasons: [...draft.rooms.filter((r) => context.has(r.id)).map((r) => context.get(r.id)!), ...links.filter((l) => ctxLinks.has(l.id)).map((l) => ctxLinks.get(l.id)!)],
    trimmed,
    notes,
  };
}

/**
 * The opened plan of a W11 draft: the draft without its context elements (W11 "Context means"); every kept entity is the
 * draft's, a link keeps its stops on simulated rooms (< 2 → removed, `LINK_CONTEXT_ONLY`), and the remaining street
 * entrances take the equal split again. The removed elements are recorded in `native_source.residential_context`.
 */
export function openWithoutContext(draft: NativeDraft, c: ResidentialContext): { raw: NativeDraft; notes: string[] } {
  const raw = structuredClone(draft);
  if (!c.rooms.length && !c.links.length && !c.trimmed.length) return { raw, notes: [] };
  const ctxRooms = new Set(c.rooms), ctxLinks = new Set(c.links);
  const inCtx = (level: string, p: Pt) => draft.rooms.some((r) => ctxRooms.has(r.id) && r.level === level && pointInPolygon(p, r.polygon));
  const centroidOf = (poly: Pt[]): Pt => { let x = 0, y = 0; for (const p of poly) { x += p[0]; y += p[1]; } return [x / poly.length, y / poly.length]; };
  const notes: string[] = [];
  const removedDoors = draft.doors.filter((d) => d.rooms?.some((id) => ctxRooms.has(id)));
  const goneDoors = new Set(removedDoors.map((d) => d.id));
  raw.rooms = raw.rooms.filter((r) => !ctxRooms.has(r.id));
  raw.doors = raw.doors.filter((d) => !goneDoors.has(d.id));
  const goneLinks = new Set(ctxLinks);
  const trim = new Map(c.trimmed.map((t) => [t.id, t.keep]));
  raw.vertical_links = raw.vertical_links.flatMap((l) => {
    if (ctxLinks.has(l.id)) return [];
    const keep = trim.get(l.id);
    if (!keep) return [l];
    if (keep.length < 2) { goneLinks.add(l.id); notes.push(`LINK_CONTEXT_ONLY ${l.id}: its other stops land in residential context (not simulated); the link is not simulated.`); return []; }
    return [{ ...l, stops: keep.map((k) => l.stops[k]) }];
  });
  const goneEntrances = raw.entrances.filter((e: Entrance) => (e.door !== undefined && goneDoors.has(e.door)) || (e.vertical_link !== undefined && goneLinks.has(e.vertical_link))).map((e) => e.id);
  raw.entrances = raw.entrances.filter((e) => !goneEntrances.includes(e.id));
  if (goneEntrances.length && raw.entrances.length && raw.entrances.every((e) => e.kind === 'street')) raw.entrances = raw.entrances.map((e) => ({ ...e, arrival_share: 1 / raw.entrances.length }));
  else if (goneEntrances.length) { const t = raw.entrances.reduce((s, e) => s + (e.arrival_share ?? 0), 0); if (t > 0) raw.entrances = raw.entrances.map((e) => ({ ...e, arrival_share: (e.arrival_share ?? 0) / t })); }
  raw.targets = raw.targets.filter((t) => !(t.room && ctxRooms.has(t.room)) && !(!t.room && inCtx(t.level, t.point)));
  raw.zones = raw.zones.filter((z) => !(z.room && ctxRooms.has(z.room)));
  // A service point is in a context room when its target or its queue zone is.
  const keptTargets = new Set(raw.targets.map((t) => t.id)), keptZones = new Set(raw.zones.map((z) => z.id));
  raw.service_points = raw.service_points.filter((s) => keptTargets.has(s.target) && (s.queue_zone === undefined || keptZones.has(s.queue_zone)));
  raw.obstacles = raw.obstacles.filter((o) => !inCtx(o.level, o.polygon ? centroidOf(o.polygon) : mid(o.segment as [Pt, Pt])));
  const record: ResidentialContextRecord = {
    levels: [...c.levels],
    rooms: draft.rooms.filter((r) => ctxRooms.has(r.id)).map((r) => ({ id: r.id, level: r.level, label: r.label, polygon: structuredClone(r.polygon), ...(typeof r.sourceUse?.openToBelow === 'boolean' ? { openToBelow: r.sourceUse.openToBelow } : {}) })),
    doors: removedDoors.map((d) => ({ id: d.id, level: d.level, kind: d.kind, segment: structuredClone(d.segment) as [Pt, Pt] })),
    links: draft.vertical_links.filter((l) => ctxLinks.has(l.id)).map((l) => ({ id: l.id, type: l.type, stops: l.stops.map((s) => ({ level: s.level, point: structuredClone(s.point) })) })),
    entrances: goneEntrances,
    reasons: c.reasons.map(({ id, rule, evidence }) => ({ id, rule, evidence })),
  };
  raw.native_source = { ...(raw.native_source as Record<string, unknown>), residential_context: record };
  return { raw, notes };
}
