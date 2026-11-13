// Plan tools of the What-if (spec §11.2 "UI contract, plan edits"; owner 2026-10-22, tier 2): a Plan tool group beside
// the element palette. Room (select → drag an edge along its normal, snap 0.05 m, live Δ area / Δ places / Δ people by
// derived rule 1), Add room (click in a room → a template-size room against its nearest wall, with a 0.9 m door), Split
// (drag a line), Merge (pick two), Door (click a wall → 0.9 m door; select one to widen, slide or delete), Places
// (click to add a place, click one to remove it; regenerate), and the Programme panel (tag, label, capacity, bookable,
// access). Every tool appends plan edits to the variant; errors (E_VARIANT_*, loader) are shown inline and Run stays
// off while any stands. Edits apply to the stated file (§1.3 rule 12), so the applied plan is what a reload would give.
import { stageTierText } from '../fidelity/text';
import { useMemo, useState } from 'react';
import {
  ACCESS_CLASSES, PROGRAMME_TAGS, TAG_DEFAULTS, anchorPopulation, isAnchor, pointInPolygon, polygonArea, resolveConfig,
  type PlanEdit, type Plan, type ProgrammeTag, type Pt, type Room, type VariantEdit,
} from '@behavior-sim/sim-core';
import { fmt } from '../charts/format';
import { toScreen, type View } from '../view/transform';
import { expandTemplate } from './templates';
import { ADD_ROOM_SPECS, isPlanTool, type Tool, type WhatIfCtl } from './run';
import { PAIRING_TEXT } from './pairing';
import { STATUS_TEXT } from '../app/diagnosis/compare';
import { pairedDifference } from '../runset/aggregate';
import type { RunRecord } from '@behavior-sim/sim-core';
import { KIND_FIELDS, KIND_ONLY_FIELDS, THRESHOLD_NOUN, type ThresholdKind } from '@behavior-sim/sim-core';

const SNAP = 0.05;
const snap = (x: number) => Math.round(x / SNAP) * SNAP;
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function distSeg(p: Pt, a: Pt, b: Pt): { d: number; t: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return { d: Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t };
}
const roomAt = (plan: Plan, level: string, p: Pt) => plan.rooms.find((r) => r.level === level && pointInPolygon(p, r.polygon)) ?? null;
/** An id not used in any of `lists`: base, base-2, base-3 … */
function freshId(lists: Iterable<string>[], base: string): string {
  const used = new Set(lists.flatMap((l) => [...l]));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

/** A drag in progress on the Variant canvas. */
export type PlanDrag =
  | { kind: 'edge'; room: string; edge: number; a: Pt; b: Pt; nrm: Pt; from: Pt; offset: number }
  | { kind: 'split'; a: Pt; b: Pt };

/** Edge e of a room as [a, b] and its outward unit normal (counter-clockwise polygons, §1.1). */
function edgeOf(r: Room, e: number): { a: Pt; b: Pt; nrm: Pt } {
  const a = r.polygon[e], b = r.polygon[(e + 1) % r.polygon.length], L = dist(a, b) || 1;
  return { a, b, nrm: [(b[1] - a[1]) / L, -(b[0] - a[0]) / L] };
}

/** Pointer down with a Plan tool: immediate edits for clicks, or a drag to follow. */
export function planDown(ctl: WhatIfCtl, levelId: string, p: Pt, tol_m: number): PlanDrag | null {
  const plan = ctl.shown, t = ctl.tool;
  if (t.kind === 'room') {
    const sel = ctl.selectedRoom ? plan.rooms.find((r) => r.id === ctl.selectedRoom) : undefined;
    if (sel && sel.level === levelId) {
      // An edge handle (its midpoint) or the edge itself grabs the wall.
      let best = -1, bd = Infinity;
      sel.polygon.forEach((_, e) => { const { a, b } = edgeOf(sel, e); const d = distSeg(p, a, b).d; if (d < bd) { bd = d; best = e; } });
      if (best >= 0 && bd <= tol_m) { const { a, b, nrm } = edgeOf(sel, best); return { kind: 'edge', room: sel.id, edge: best, a, b, nrm, from: p, offset: 0 }; }
    }
    ctl.selectRoom(roomAt(plan, levelId, p)?.id ?? null);
    return null;
  }
  if (t.kind === 'add-room') {
    const stated = ctl.stated();
    if (!stated) return null;
    const s = ctl.addRoom, room = freshId([ids(plan.rooms)], `${levelId}-${s.tag === 'cafe-kitchen' ? 'coffee' : s.tag === 'meeting' ? 'meet' : s.tag}-new`);
    try {
      const edits = expandTemplate('add-room', stated, { level: levelId, pin: [p[0], p[1]], tag: s.tag, label: s.label, w: s.w, d: s.d, capacity: s.capacity, id: room, door_id: freshId([ids(plan.doors)], `${room}-door`) });
      appendAll(ctl, edits);
      ctl.selectRoom(room);
    } catch { /* no room under the click */ }
    return null;
  }
  if (t.kind === 'split') return { kind: 'split', a: [snap(p[0]), snap(p[1])], b: [snap(p[0]), snap(p[1])] };
  if (t.kind === 'merge') {
    const r = roomAt(plan, levelId, p);
    if (!r) return null;
    if (!ctl.mergeFirst || ctl.mergeFirst === r.id) { ctl.setMergeFirst(r.id); return null; }
    const first = ctl.mergeFirst;
    ctl.edit({ op: 'merge', kind: 'room', ids: [first, r.id] } as VariantEdit);
    ctl.setMergeFirst(null); ctl.selectRoom(first);
    return null;
  }
  if (t.kind === 'door') {
    const near = plan.doors.filter((d) => d.level === levelId).map((d) => ({ d, k: distSeg(p, d.segment[0], d.segment[1]).d })).sort((x, y) => x.k - y.k)[0];
    if (near && near.k <= tol_m) { ctl.selectDoor(near.d.id); return null; }
    // A new 0.9 m door centred on the nearest wall (within the tolerance).
    let best: { a: Pt; b: Pt; t: number; d: number } | null = null;
    for (const r of plan.rooms.filter((x) => x.level === levelId))
      r.polygon.forEach((_, e) => { const { a, b } = edgeOf(r, e), q = distSeg(p, a, b); if (q.d <= tol_m && (!best || q.d < best.d)) best = { a, b, t: q.t, d: q.d }; });
    if (!best) { ctl.selectDoor(null); return null; }
    const { a, b } = best as { a: Pt; b: Pt; t: number }, L = dist(a, b), u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], h = Math.min(0.45, L / 2);
    const c = Math.min(Math.max((best as { t: number }).t * L, h), L - h);
    const seg: [Pt, Pt] = [[a[0] + u[0] * (c - h), a[1] + u[1] * (c - h)], [a[0] + u[0] * (c + h), a[1] + u[1] * (c + h)]];
    const id = freshId([ids(plan.doors)], `${levelId}-d-new`);
    ctl.edit({ op: 'add', kind: 'door', entity: { id, level: levelId, segment: seg } } as VariantEdit);
    ctl.selectDoor(id);
    return null;
  }
  if (t.kind === 'places') {
    const r = roomAt(plan, levelId, p);
    if (!r) return null;
    const hit = plan.targets.filter((x) => x.level === levelId).map((x) => ({ x, d: dist(p, x.point) })).sort((m, n) => m.d - n.d)[0];
    const stated = ctl.stated() as { targets?: { id: string }[] } | null;
    const statedIds = new Set((stated?.targets ?? []).map((x) => x.id));
    if (hit && hit.d <= Math.max(0.35, tol_m) && statedIds.has(hit.x.id)) { ctl.edit({ op: 'remove', kind: 'target', id: hit.x.id } as VariantEdit); return null; }
    // A room with derived places gets them stated first (a stated place stops the derivation, §1.2), then the new one.
    const auto = plan.targets.filter((x) => x.room === r.id && x.auto_generated);
    const used = [ids(plan.targets), [...statedIds]];
    const type = TAG_DEFAULTS[r.tag].target ?? 'seat', assignment = r.tag === 'open-plan' || r.tag === 'cellular' || r.tag === 'unit' ? 'assigned' : 'shared';
    const edits: PlanEdit[] = auto.map((x, i) => ({ op: 'add', kind: 'target', entity: { id: freshId(used, `${r.id}-p${i + 1}`), level: x.level, point: x.point, type: x.type, assignment: x.assignment } }) as PlanEdit);
    edits.forEach((e) => used.push([(e as unknown as { entity: { id: string } }).entity.id]));
    edits.push({ op: 'add', kind: 'target', entity: { id: freshId(used, `${r.id}-p${auto.length + 1}`), level: levelId, point: [snap(p[0]), snap(p[1])], type, assignment } } as PlanEdit);
    appendAll(ctl, edits);
    return null;
  }
  return null;
}

/** Append several edits as one step each (the edit log shows them in order). */
function appendAll(ctl: WhatIfCtl, edits: readonly PlanEdit[]) { ctl.setVariant({ ...ctl.variant, edits: [...ctl.variant.edits, ...(edits as VariantEdit[])] }); }

export function planMove(d: PlanDrag, p: Pt): PlanDrag {
  if (d.kind === 'edge') return { ...d, offset: snap((p[0] - d.from[0]) * d.nrm[0] + (p[1] - d.from[1]) * d.nrm[1]) };
  return { ...d, b: [snap(p[0]), snap(p[1])] };
}

export function planUp(ctl: WhatIfCtl, levelId: string, d: PlanDrag) {
  if (d.kind === 'edge') {
    if (Math.abs(d.offset) >= SNAP / 2) ctl.edit({ op: 'move_edge', kind: 'room', id: d.room, edge: d.edge, offset_m: d.offset } as VariantEdit);
    return;
  }
  if (dist(d.a, d.b) < 0.3) return;
  const mid: Pt = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
  const r = roomAt(ctl.shown, levelId, mid);
  if (!r) return;
  const id = freshId([ids(ctl.shown.rooms)], `${r.id}-b`);
  ctl.edit({ op: 'split', kind: 'room', id: r.id, line: [d.a, d.b], room: { id, label: r.label ? `${r.label} (b)` : undefined } } as VariantEdit);
}

/** The polygon of a room with edge e moved by `offset` along its outward normal (the room only, for the live readout). */
function movedPolygon(r: Room, e: number, offset: number): Pt[] {
  const { nrm } = edgeOf(r, e), n = r.polygon.length;
  return r.polygon.map((q, k) => (k === e || k === (e + 1) % n ? [q[0] + offset * nrm[0], q[1] + offset * nrm[1]] as Pt : q));
}

/** Live readout of an edge drag (derived rule 1): Δ area, Δ places (stated capacity stays), Δ people for an anchor room. */
export function edgeReadout(ctl: WhatIfCtl, d: Extract<PlanDrag, { kind: 'edge' }>): string {
  const r = ctl.shown.rooms.find((x) => x.id === d.room);
  if (!r) return '';
  const A0 = r.area_m2, A1 = polygonArea(movedPolygon(r, d.edge, d.offset)), dA = A1 - A0;
  const stated = ctl.stated() as { rooms?: { id: string; capacity?: number }[] } | null;
  const capStated = stated?.rooms?.find((x) => x.id === r.id)?.capacity !== undefined;
  const dens = r.density_m2_per_person ?? TAG_DEFAULTS[r.tag].density;
  const dSeats = capStated || r.tag === 'unit' ? 0 : Math.floor(A1 / dens) - Math.floor(A0 / dens);
  let dP = 0;
  if (isAnchor(r)) { const cfg = resolveConfig(ctl.config); dP = anchorPopulation({ ...r, area_m2: A1 }, cfg) - anchorPopulation(r, cfg); }
  const sg = (v: number, d = 0) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v), d)}`;
  return `${r.label ?? r.id}: wall ${sg(d.offset, 2)} m · ${sg(dA, 1)} m² · ${capStated ? 'places as stated (capacity kept)' : `${sg(dSeats)} places`}${isAnchor(r) ? ` · ${sg(dP)} people` : ''}`;
}

/** Overlay on the Variant canvas: base outlines dashed (plan edits), the selected room and its edge handles, drags. */
export function drawPlanOverlay(ctx: CanvasRenderingContext2D, v: View, ctl: WhatIfCtl, levelId: string, drag: PlanDrag | null, opts: { baseDashed: boolean; errorIds: Set<string> }) {
  const S = (p: Pt) => toScreen(v, p[0], p[1]);
  const path = (poly: readonly Pt[]) => { ctx.beginPath(); poly.forEach((q, i) => { const [x, y] = S(q); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); };
  ctx.save();
  if (opts.baseDashed) {
    ctx.setLineDash([5, 4]); ctx.strokeStyle = 'rgba(40,40,40,0.75)'; ctx.lineWidth = 1.2;
    for (const r of ctl.base.rooms.filter((x) => x.level === levelId)) { path(r.polygon); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  const plan = ctl.shown;
  for (const r of plan.rooms.filter((x) => x.level === levelId && opts.errorIds.has(x.id))) { path(r.polygon); ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 3; ctx.stroke(); }
  for (const d of plan.doors.filter((x) => x.level === levelId && opts.errorIds.has(x.id))) { const [a, b] = [S(d.segment[0]), S(d.segment[1])]; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 5; ctx.stroke(); }
  if (isPlanTool(ctl.tool)) {
    const sel = ctl.selectedRoom ? plan.rooms.find((r) => r.id === ctl.selectedRoom && r.level === levelId) : undefined;
    if (sel) {
      path(sel.polygon); ctx.fillStyle = 'rgba(31,111,178,0.10)'; ctx.fill(); ctx.strokeStyle = '#1f6fb2'; ctx.lineWidth = 2.5; ctx.stroke();
      if (ctl.tool.kind === 'room') sel.polygon.forEach((_, e) => { const { a, b } = edgeOf(sel, e), [x, y] = S([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1f6fb2'; ctx.lineWidth = 2; ctx.fillRect(x - 5, y - 5, 10, 10); ctx.strokeRect(x - 5, y - 5, 10, 10); });
    }
    const m = ctl.mergeFirst ? plan.rooms.find((r) => r.id === ctl.mergeFirst) : undefined;
    if (m && m.level === levelId) { path(m.polygon); ctx.fillStyle = 'rgba(178,111,31,0.15)'; ctx.fill(); }
    const dsel = ctl.selectedDoor ? plan.doors.find((d) => d.id === ctl.selectedDoor && d.level === levelId) : undefined;
    if (dsel) { const [a, b] = [S(dsel.segment[0]), S(dsel.segment[1])]; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = '#1f6fb2'; ctx.lineWidth = 6; ctx.stroke(); }
  }
  if (drag?.kind === 'edge') {
    const r = plan.rooms.find((x) => x.id === drag.room);
    if (r) { path(movedPolygon(r, drag.edge, drag.offset)); ctx.setLineDash([6, 3]); ctx.strokeStyle = '#1f6fb2'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]); }
  }
  if (drag?.kind === 'split') { const [a, b] = [S(drag.a), S(drag.b)]; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.setLineDash([6, 3]); ctx.strokeStyle = '#1f6fb2'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]); }
  ctx.restore();
}

/** Entity ids named in error messages ("rooms/X", "doors/Y"), drawn in red on the Variant. */
export function errorIds(ctl: WhatIfCtl): Set<string> {
  const out = new Set<string>();
  for (const e of ctl.ev.errors) for (const m of e.message.matchAll(/(?:rooms|doors|targets|zones|service_points)\/([A-Za-z0-9_.-]+)/g)) out.add(m[1]);
  return out;
}

const TOOLS: { kind: Tool['kind']; label: string; hint: string }[] = [
  { kind: 'room', label: 'Room', hint: 'click a room to select it; drag one of its walls (the square handles) in or out, 5 cm steps' },
  { kind: 'add-room', label: 'Add room', hint: 'click inside a room: a new room of the chosen size goes against its nearest wall, with a 0.9 m door' },
  { kind: 'split', label: 'Split', hint: 'drag a line across a room: the part left of the line becomes a new room' },
  { kind: 'merge', label: 'Merge', hint: 'click two rooms that share a wall' },
  { kind: 'door', label: 'Door', hint: 'click a wall for a 0.9 m door; click a door to select it, then widen, slide or delete it' },
  { kind: 'places', label: 'Places', hint: 'click in a room to add a place (seat / desk), click a place to remove it' },
];

/** The Plan tool group, the Programme panel of the selected room, the selected door, and the template parameters. */
export function PlanToolsPanel({ ctl }: { ctl: WhatIfCtl }) {
  const t = ctl.tool, plan = ctl.shown;
  const room = ctl.selectedRoom ? plan.rooms.find((r) => r.id === ctl.selectedRoom) ?? null : null;
  const door = ctl.selectedDoor ? plan.doors.find((d) => d.id === ctl.selectedDoor) ?? null : null;
  const stated = ctl.stated() as { rooms?: Record<string, unknown>[] } | null;
  const sRoom = room ? stated?.rooms?.find((r) => r.id === room.id) ?? null : null;
  const cfg = useMemo(() => resolveConfig(ctl.config), [ctl.config]);
  const pick = (k: Tool['kind']) => ctl.setTool(t.kind === k ? { kind: 'select' } : ({ kind: k } as Tool));
  const modify = (set: Record<string, unknown>, unset: string[] = []) => room && ctl.edit({ op: 'modify', kind: 'room', id: room.id, set, ...(unset.length ? { unset } : {}) } as VariantEdit);
  const [regen, setRegen] = useState('');
  const dropped = ctl.ev.dropped;
  return (
    <section className="panel planTools" aria-label="plan tools">
      <h3>Plan tools · rooms, doors, places</h3>
      <div className="palette">{TOOLS.map((x) => <button key={x.kind} className={t.kind === x.kind ? 'on' : ''} title={x.hint} onClick={() => pick(x.kind)} data-testid={`plantool-${x.kind}`}>{x.label}</button>)}</div>
      {isPlanTool(t) && <p className="sub">{TOOLS.find((x) => x.kind === t.kind)?.hint}{t.kind === 'merge' && ctl.mergeFirst ? ` · first: ${ctl.mergeFirst}` : ''} · Esc ends</p>}
      {t.kind === 'add-room' && (
        <div className="propgrid">
          <label>room <select value={ctl.addRoom.tag} onChange={(e) => ctl.setAddRoom(ADD_ROOM_SPECS.find((s) => s.tag === e.target.value)!)}>{ADD_ROOM_SPECS.map((s) => <option key={s.tag} value={s.tag}>{s.label} ({fmt(s.w, 1)} × {fmt(s.d, 1)} m, {s.capacity})</option>)}</select></label>
          <label>along the wall m <input type="number" step={0.1} min={1} value={ctl.addRoom.w} onChange={(e) => ctl.setAddRoom({ ...ctl.addRoom, w: Number(e.target.value) || ctl.addRoom.w })} /></label>
          <label>depth m <input type="number" step={0.1} min={1} value={ctl.addRoom.d} onChange={(e) => ctl.setAddRoom({ ...ctl.addRoom, d: Number(e.target.value) || ctl.addRoom.d })} /></label>
          <label>places <input type="number" step={1} min={0} value={ctl.addRoom.capacity} onChange={(e) => ctl.setAddRoom({ ...ctl.addRoom, capacity: Math.max(0, Math.round(Number(e.target.value))) })} /></label>
          <label>label <input value={ctl.addRoom.label} onChange={(e) => ctl.setAddRoom({ ...ctl.addRoom, label: e.target.value })} /></label>
        </div>
      )}
      {room && isPlanTool(t) && (
        <div className="programme" aria-label="programme">
          <h4>{room.label ?? room.id} <span className="muted">· {room.id} · {fmt(room.area_m2, 1)} m² · {room.capacity} places{isAnchor(room) ? ` · ${anchorPopulation(room, cfg)} people` : ''}</span></h4>
          {ctl.onSuggest && ctl.base.rooms.some((r) => r.id === room.id) && <button className="ghost" data-testid="plantool-suggest" title="Rule-generated furniture options for this room, ranked by the simulation (the base plan; nothing applied until you pick one)" onClick={() => ctl.onSuggest!({ kind: 'room', id: room.id })}>Suggest layouts…</button>}
          <div className="propgrid">
            <label>programme <select value={room.tag} onChange={(e) => modify({ tag: e.target.value as ProgrammeTag })}>{PROGRAMME_TAGS.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
            <label>label <input key={`l-${room.id}-${room.label}`} defaultValue={room.label ?? ''} onBlur={(e) => e.target.value !== (room.label ?? '') && modify({ label: e.target.value })} /></label>
            <label>capacity <input key={`c-${room.id}-${String(sRoom?.capacity)}`} type="number" step={1} min={0} placeholder={`derived ${room.capacity}`} defaultValue={sRoom?.capacity === undefined ? '' : String(sRoom.capacity)}
              onBlur={(e) => { const v = e.target.value.trim(); if (v === '' && sRoom?.capacity !== undefined) modify({}, ['capacity']); else if (v !== '' && Number(v) !== sRoom?.capacity && Number.isInteger(Number(v))) modify({ capacity: Number(v) }); }} /></label>
            <label>bookable <input type="checkbox" checked={room.bookable} onChange={(e) => modify({ bookable: e.target.checked })} /></label>
            <label>access <select value={room.access} onChange={(e) => modify({ access: e.target.value })}>{ACCESS_CLASSES.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
          </div>
          <div className="row gap">
            <input className="short" type="number" step={1} min={0} placeholder="places" value={regen} onChange={(e) => setRegen(e.target.value)} aria-label="places to regenerate" />
            <button onClick={() => { ctl.edit({ op: 'regenerate_targets', kind: 'room', id: room.id, ...(regen.trim() !== '' ? { capacity: Math.max(0, Math.round(Number(regen))) } : {}) } as VariantEdit); setRegen(''); }}
              title="remove the room's drawn places and lay them out again (hex lattice 0.6 m from the walls)">Regenerate places</button>
          </div>
        </div>
      )}
      {door && t.kind === 'door' && <DoorPanel ctl={ctl} id={door.id} segment={door.segment as [Pt, Pt]} kind={door.kind ?? 'door'} />}
      {(dropped.targets.length > 0 || dropped.zones.length > 0) && <p className="sub flag" data-testid="whatif-dropped">Dropped with the edit (their room went or changed programme): {[...dropped.targets, ...dropped.zones].join(', ')}</p>}
      {ctl.ev.errors.length > 0 && <div className="warnbox" role="alert" data-testid="whatif-errors"><b>Fix before running:</b><ul>{ctl.ev.errors.map((e, i) => <li key={i}><code>{e.code}</code> {e.message}</li>)}</ul><button className="ghost inline" onClick={() => ctl.undo()}>undo the last edit</button></div>}
      {ctl.origin && <TemplateParams ctl={ctl} />}
    </section>
  );
}

/** Threshold kinds offered on screen (§11.3 'on-screen edge-kind drawing'; §11.2 door modify of kind, owner 2026-10-22, D1–D10, step 1). */
const KIND_CHOICES: { kind: ThresholdKind; label: string; set?: Record<string, unknown> }[] = [
  { kind: 'door', label: 'door' }, { kind: 'opening', label: 'opening (no leaf, no cap)' }, { kind: 'glazed', label: 'glazed (blocks walking, not sight)' },
  { kind: 'half', label: 'half wall (1.1 m)' }, { kind: 'steps', label: 'steps (rise 0.3 m)', set: { rise_m: 0.3 } }, { kind: 'ramp', label: 'ramp (rise 0.3 m, 1:12)', set: { rise_m: 0.3 } },
];

function DoorPanel({ ctl, id, segment, kind }: { ctl: WhatIfCtl; id: string; segment: [Pt, Pt]; kind: ThresholdKind }) {
  const setKind = (k: ThresholdKind) => {
    const c = KIND_CHOICES.find((x) => x.kind === k)!;
    // Unset every field the new kind forbids; the loader checks the rest (E_THRESHOLD_FIELD).
    ctl.edit({ op: 'modify', kind: 'door', id, set: { kind: k, ...(c.set ?? {}) }, unset: KIND_ONLY_FIELDS.filter((f) => !KIND_FIELDS[k].includes(f) && !(c.set && f in c.set)) } as VariantEdit);
  };
  const [a, b] = segment, L = dist(a, b), u: Pt = [(b[0] - a[0]) / (L || 1), (b[1] - a[1]) / (L || 1)];
  const set = (s: [Pt, Pt]) => ctl.edit({ op: 'modify', kind: 'door', id, set: { segment: s } } as VariantEdit);
  const widen = (w: number) => { const c: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], h = w / 2; set([[c[0] - u[0] * h, c[1] - u[1] * h], [c[0] + u[0] * h, c[1] + u[1] * h]]); };
  const slide = (d: number) => set([[a[0] + u[0] * d, a[1] + u[1] * d], [b[0] + u[0] * d, b[1] + u[1] * d]]);
  return (
    <div className="programme" aria-label="door">
      <h4>{THRESHOLD_NOUN[kind].replace(/^./, (c) => c.toUpperCase())} {id} <span className="muted">· {fmt(L, 2)} m clear</span></h4>
      <label>kind <select aria-label="threshold kind" value={kind} onChange={(e) => setKind(e.target.value as ThresholdKind)}>{KIND_CHOICES.map((c) => <option key={c.kind} value={c.kind}>{c.label}</option>)}</select></label>
      <div className="row gap wrap">
        <label>width m <input className="short" type="number" step={0.05} min={0.6} key={`w-${id}-${L}`} defaultValue={Math.round(L * 100) / 100} onBlur={(e) => { const w = Number(e.target.value); if (w > 0.3 && Math.abs(w - L) > 1e-3) widen(w); }} /></label>
        <button onClick={() => widen(L + 0.3)} title="widen by 0.3 m about its centre">+0.3 m</button>
        <button onClick={() => slide(-0.1)} title="slide 10 cm along the wall">◀ 0.1 m</button>
        <button onClick={() => slide(0.1)} title="slide 10 cm along the wall">0.1 m ▶</button>
        <button onClick={() => { ctl.edit({ op: 'remove', kind: 'door', id } as VariantEdit); ctl.selectDoor(null); }}>delete</button>
      </div>
    </div>
  );
}

/** The preloaded template's parameters, adjustable (re-expanded on the base's stated file). */
function TemplateParams({ ctl }: { ctl: WhatIfCtl }) {
  const o = ctl.origin!;
  const entries = Object.entries(o.params);
  const setP = (k: string, v: unknown) => ctl.setParams({ ...o.params, [k]: v });
  return (
    <div className="programme" aria-label="move parameters" data-testid="whatif-template">
      <h4>From the diagnosis: {o.title ?? o.template} <span className="muted">· template {o.template}</span></h4>
      <div className="propgrid">
        {entries.map(([k, v]) => typeof v === 'number'
          ? <label key={k}>{k} <input type="number" step={Number.isInteger(v) ? 1 : 0.05} key={`${k}-${v}`} defaultValue={v} onBlur={(e) => { const x = Number(e.target.value); if (Number.isFinite(x) && x !== v) setP(k, x); }} /></label>
          : typeof v === 'string' ? <label key={k}>{k} <input key={`${k}-${v}`} defaultValue={v} onBlur={(e) => e.target.value !== v && setP(k, e.target.value)} /></label>
          : <label key={k}>{k} <input key={`${k}-${JSON.stringify(v)}`} defaultValue={JSON.stringify(v)} onBlur={(e) => { try { const x = JSON.parse(e.target.value); if (JSON.stringify(x) !== JSON.stringify(v)) setP(k, x); } catch { /* keep */ } }} /></label>)}
      </div>
      <p className="sub">Defaults are assumptions (settled at the P6 review). The expanded edit list below is what is hashed and run.</p>
    </div>
  );
}

/** Tier-2 run control: quick look on the base's quick-look seed, then the base run set's seeds, paired per seed. */
/** Summary metrics shown as a paired difference (the rest are in the diagnosis and the exports). */
const PAIRED_KEYS: [string, string][] = [['time_lost_queueing_s', 'time lost queueing, s'], ['queue_wait_mean_s', 'queue wait, mean s'], ['copresence_share', 'co-presence share'], ['utilisation_average', 'room use, average'], ['encounters_per_person_hour', 'encounters per person-hour']];

export function Tier2Panel({ ctl, baseSet, onDiagnosis, baseRecords = [], compact = false }: { ctl: WhatIfCtl; baseSet: { seeds: number[]; quick_seed: number } | null; onDiagnosis?: () => void; compact?: boolean; /** The base run set's records (paired by seed). */ baseRecords?: readonly RunRecord[] }) {
  const run = ctl.tier2Run(), st = run?.set.state, pairing = ctl.pairing();
  const can = !!ctl.ev.applied && ctl.ev.cls?.sim_tier === 2 && !!baseSet && ctl.ev.errors.length === 0;
  const tier = run?.set.tier;
  const stopped = !!run?.set.isCancelled;
  const contextChanged = !!run && !!baseSet && (run.quick_seed !== baseSet.quick_seed || run.seeds.length !== baseSet.seeds.length || run.seeds.some((seed, i) => seed !== baseSet.seeds[i]));
  const retry = stopped || st?.phase === 'error' || contextChanged;
  const running = !!run && !stopped && (st?.phase === 'running' || st?.phase === 'analysing' || st?.phase === 'idle');
  return (
    <div className="tier2" data-testid="whatif-tier2">
      <p className="sub">{compact ? `Compare the proposal with the existing plan over ${baseSet?.seeds.length ?? 'the same'} matched day${baseSet?.seeds.length === 1 ? '' : 's'}.` : <>A plan edit moves people: the Variant runs as a plan of its own — a quick look on the Base's quick-look day ({baseSet ? `seed ${baseSet.quick_seed}` : 'run the Base first'}), then the Base's {baseSet?.seeds.length ?? 'N'} days, each paired with the same day of the Base.</>}</p>
      {!run && <button className="primary" disabled={!can} onClick={() => baseSet && ctl.runTier2(baseSet)} data-testid="whatif-run-tier2">Run variant: quick look, then {baseSet?.seeds.length ?? 'N'} days</button>}
      {run && st && <p className="sub" role="status">{stopped ? `Comparison stopped · ${st.finished} of ${run.seeds.length} days finished.` : st.phase === 'done' ? `✓ ${run.seeds.length} days simulated (seeds ${run.seeds.join(', ')})` : st.phase === 'error' ? `Error: ${st.message}` : `${st.message} · ${Math.round(100 * st.progress)} %`}{tier === 'quick' && run ? ` · ${stageTierText(run.set.stageK, run.set.seeds.length)}` : ''}</p>}
      {stopped && tier === 'quick' && <p className="sub">Partial evidence from the completed days remains available; the requested comparison did not finish.</p>}
      {contextChanged && <p className="sub">These results use an earlier seed selection. Run again to match the current days.</p>}
      {retry && <button className="primary" disabled={!can} onClick={() => baseSet && ctl.runTier2(baseSet)}>Retry comparison</button>}
      {running && <button onClick={() => ctl.cancelTier2(run)}>Stop comparison</button>}
      {pairing && <p className="sub" data-testid="whatif-pairing"><b>Pairing: {pairing}</b> — {PAIRING_TEXT[pairing]}.</p>}
      {run && !compact && (tier === 'quick' || tier === 'full') && onDiagnosis && <button onClick={onDiagnosis}>Review measured consequences</button>}
      {run && tier === 'full' && baseRecords.length > 0 && (compact ? <details className="detail-secondary-metrics"><summary>Supporting simulation metrics</summary><PairedTable base={baseRecords} variant={run.set.model?.records ?? []} /></details> : <PairedTable base={baseRecords} variant={run.set.model?.records ?? []} />)}
    </div>
  );
}

/** One base card's line on the diagnosis ("Variant: 120 → 70 person-min a day · smaller"). */
export function statusLine(name: string, base: number | null, variant: number | null, status: keyof typeof STATUS_TEXT): string {
  const pm = (v: number | null) => (v === null || !Number.isFinite(v) ? '–' : fmt(v / 60));
  return `${name}: ${pm(base)} → ${pm(variant)} person-min a day · ${STATUS_TEXT[status]}`;
}

/** Paired mean difference (variant − base) ± t₀.₉₇₅,N−1 · s ÷ √N over the seeds both sides ran (§11.2). */
function PairedTable({ base, variant }: { base: readonly RunRecord[]; variant: readonly RunRecord[] }) {
  const d = pairedDifference(base, variant);
  const rows = Object.keys(d.metrics).sort().map((k) => [k, PAIRED_KEYS.find(([x]) => x === k)?.[1] ?? k.replace(/_/g, ' ')] as [string, string]);
  if (!rows.length) return null;
  return (
    <div className="table-wrap" data-testid="whatif-paired"><table>
      <thead><tr><th>summary metric</th><th>variant − base</th></tr></thead>
      <tbody>{rows.map(([k, label]) => { const m = d.metrics[k]; return <tr key={k}><td>{label}</td><td>{m.mean >= 0 ? '+' : '−'}{fmt(Math.abs(m.mean), 2)}{Number.isFinite(m.ci) ? ` ± ${fmt(m.ci, 2)}` : ' (1 seed: sign only)'}</td></tr>; })}</tbody>
    </table><p className="sub">{d.n} paired days (seeds {d.seeds.join(', ')}){d.unpaired.length ? `; left out, one side only: ${d.unpaired.join(', ')}` : ''}. ± = 95 % CI of the paired mean.</p></div>
  );
}
