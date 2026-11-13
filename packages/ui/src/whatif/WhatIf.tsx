// What-if tab (spec §11.2 "UI contract" and "Compare"; owner 2026-10-20, elements): place and edit elements (walls, half
// walls, partitions, screens, furniture, planters …) on the plan, see the tier of the change at once, and compare the
// variant (B) against the base (A) in G and E on ONE shared colour scale per channel. Tier 1 ("sight only") re-gazes the
// base's recorded walks in the analysis worker: same walks, so B − A is the element's effect alone (a Δ map is offered);
// tier 2 ("re-run needed") is re-run on request; tier 3 notes "use not simulated yet (Layer 1)". Generic vocabulary:
// office, residential and mixed-use plans alike.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { canonicalJson, resolveElement, type GazeLevel, type Obstacle, type Plan, type SeeThrough, type ElementUse, type ElementWalk } from '@behavior-sim/sim-core';
import { fmt, useWidth } from '../charts/core';
import { ConfidenceChip } from '../app/ConfidenceChip';
import type { Confidence } from '../app/design/confidence';
import { downloadText } from '../export/download';
import { drawGazeE, drawGazeG } from '../layers/gaze';
import { drawPlan, drawPlanLabels, drawWalls } from '../layers/plan';
import { drawStudyChanges, drawStudyPlan } from '../layers/studyPlan';
import { drawFocusRing, rowLink, usePlanFocus } from '../view/focusStore';
import { drawScaleBar } from '../layers/design';
import { drawElements } from '../layers/elements';
import { DESCRIPTIVE_DELTA, PLAN, RAMPS, rampAt, rgb } from '../view/theme';
import { fitView, levelBox, toScreen, toWorld, type View } from '../view/transform';
import { floorGroups, floorNameOf, floorPlan, levelAtPoint } from '../view/floors';
import { GAZE_CONFIDENCE } from '../gaze/confidence';
import { exposureRows, personHours, zoneCell, zoneRows } from '../gaze/derive';
import { beforeLookup, editText, headlineOf, overlapWarnings } from './describe';
import { minText } from '../app/jobs';
import { deltaDomain, exposureChanges, floorDelta, variantScale, type GazeSide, type VariantScale } from './compare';
import { ELEMENT_PRESETS, presetOf } from './presets';
import { anchorOf, appliedFile, appliedPlanJson, deleteVariant, hasPlanEdits, elementAt, listVariants, nextElementId, parseVariantFile, placePolygon, placeSegment, saveVariant, variantFileText, type SavedVariant } from './model';
import { TierBadge, tierText } from './TierBadge';
import { isPlanTool, type WhatIfCtl } from './run';
import { PlanToolsPanel, Tier2Panel, drawPlanOverlay, edgeReadout, errorIds, planDown, planMove, planUp, type PlanDrag } from './planTools';
import { WHATIF_STORE_MB } from './limits';
import { TypedPlace } from './TypedPlace';

/** Subscribe to the controller. */
export function useWhatIf(ctl: WhatIfCtl | null): number {
  const [n, tick] = useState(0);
  useEffect(() => ctl?.onChange(() => tick((k) => k + 1)), [ctl]);
  return n;
}

type MapKind = 'G' | 'E' | 'dG';
const ramp = (r: readonly string[]) => `linear-gradient(90deg, ${r.join(',')})`;
/** The element properties the user sets are exact inputs (geometry class, §11.2 "Compare"). */
const ELEMENT_CONF: Confidence = { cls: 'geometry', label: 'geometry · exact · element properties you set', drivers: [], assumptions: [], tip: 'Height, bottom, see-through, band, transmission and walk-through are what you set: exact inputs of the model, not estimates.' };

/** Δ G floor (B − A per m² per 100 person-h) on the descriptive diverging ramp: grey = less look in B, ink = more. */
function drawDeltaFloor(ctx: CanvasRenderingContext2D, v: View, width: number, height: number, plan: Plan, l: GazeLevel, d: Float64Array, m: number, overlay = false) {
  if (!overlay) { ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, width, height); }
  drawPlan(ctx, v, plan, l.id, { labels: false, targets: false, conventions: true });
  const f = l.G.floor, c = f.cell_m * v.scale;
  for (let r = 0; r < f.rows; r++) for (let k = 0; k < f.cols; k++) {
    const val = d[r * f.cols + k];
    if (!(Math.abs(val) > 1e-12 * m)) continue;
    const [x, y] = toScreen(v, f.x0 + k * f.cell_m, f.y0 + (r + 1) * f.cell_m);
    ctx.fillStyle = rgb(rampAt(DESCRIPTIVE_DELTA, 0.5 + 0.5 * Math.sign(val) * Math.sqrt(Math.min(1, Math.abs(val) / m))));
    ctx.fillRect(x, y, c + 0.5, c + 0.5);
  }
  drawWalls(ctx, v, plan, l.id, { labels: false, targets: false, conventions: true });
  if (!overlay) drawScaleBar(ctx, v, width, height);
}

interface Drag { kind: 'move'; id: string; from: [number, number]; to: [number, number] }
interface Draw { kind: 'segment'; preset: string; a: [number, number]; b: [number, number] }

/** One side's canvas: the map at the shared scale (or the bare plan before gaze), the elements on top. */
function SideCanvas({ plan, levelIds, ls, map, scale, delta, w, h, ctl, editable, testId }: {
  /** Member levels of the floor (one, or the split levels "L1 - Block x" drawn together) and their gaze levels. */
  plan: Plan; levelIds: string[]; ls: (GazeLevel | null)[]; map: MapKind; scale: VariantScale | null; delta: { ds: (Float64Array | null)[]; m: number } | null; w: number; h: number; ctl: WhatIfCtl; editable: boolean; testId: string;
}) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState<Drag | Draw | PlanDrag | null>(null);
  const levelId = levelIds[0], multi = levelIds.length > 1, idsKey = levelIds.join('|');
  /** Level of the current edit gesture (a split floor: the member under the pointer at its start). */
  const dragLevel = useRef(levelId);
  // Both drawings use the union, so a room extension cannot silently change one side's scale.
  const view = useMemo(() => {
    const a = levelBox(ctl.base, multi ? levelIds : levelId), b = levelBox(ctl.shown, multi ? levelIds : levelId);
    return fitView({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }, w, h - 24, 1.5);
  }, [plan, ctl.shown, idsKey, w, h]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = useMemo(() => (editable ? ctl.changedIds() : new Set<string>()), [ctl, editable, plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const { focus, pulse } = usePlanFocus();
  useLayoutEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = `${w}px`; c.style.height = `${h}px`;
    const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // A split floor: one background, each member over it, one scale bar.
    if (multi) { ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, w, h); }
    levelIds.forEach((id, k) => {
      const l = ls[k], d = delta?.ds[k];
      if (l && scale && map === 'G') drawGazeG(ctx, view, w, h, plan, l, { floorMax: scale.G.floor[1], wallMax: scale.G.wall[1] }, multi ? { overlay: true } : {});
      else if (l && scale && map === 'E') drawGazeE(ctx, view, w, h, plan, l, exposureRows(l, plan), zoneRows(l), { max: scale.E.places[1] }, scale.E.zones[1], zoneCell(l), multi);
      else if (l && d && delta && map === 'dG') drawDeltaFloor(ctx, view, w, h, plan, l, d, delta.m, multi);
      else {
        if (!multi) { ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, w, h); }
        drawStudyPlan(ctx, view, plan, id, 'fill');
        drawStudyPlan(ctx, view, plan, id, 'line');
        if (!multi) drawScaleBar(ctx, view, w, h);
      }
    });
    if (multi) drawScaleBar(ctx, view, w, h);
    // While dragging, the element is drawn at its new place.
    let shown = plan;
    if (drag?.kind === 'move') {
      const dx = drag.to[0] - drag.from[0], dy = drag.to[1] - drag.from[1];
      shown = { ...plan, obstacles: plan.obstacles.map((o) => (o.id !== drag.id ? o : o.polygon ? { ...o, polygon: o.polygon.map((p) => [p[0] + dx, p[1] + dy] as [number, number]) } : { ...o, segment: [[o.segment![0][0] + dx, o.segment![0][1] + dy], [o.segment![1][0] + dx, o.segment![1][1] + dy]] })) };
    }
    for (const id of levelIds) drawElements(ctx, view, shown, id, { selected: editable ? ctl.selected : null, changed, labels: editable, ghost: drag?.kind === 'segment' && id === dragLevel.current ? { a: drag.a, b: drag.b } : null });
    if (ctl.variant.edits.length) drawStudyChanges(ctx, view, ctl.base, ctl.shown, levelIds, editable);
    // Plan edits (tier 2): the base's rooms dashed under the edited plan, the selected room / door, the drag, errors.
    if (editable) for (const id of levelIds) drawPlanOverlay(ctx, view, ctl, id, (drag?.kind === 'edge' || drag?.kind === 'split') && id === dragLevel.current ? drag : null, { baseDashed: hasPlanEdits(ctl.variant), errorIds: errorIds(ctl) });
    if (editable && drag?.kind === 'edge') { const t = edgeReadout(ctl, drag); ctx.font = '600 12px system-ui, sans-serif'; const tw = ctx.measureText(t).width; ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(8, 8, tw + 12, 20); ctx.fillStyle = '#1f3d5c'; ctx.fillText(t, 14, 22); }
    // Room names on both maps (R7c) and the ring of a table row (R7b).
    const named = multi ? floorPlan(plan, levelIds) : plan;
    for (const id of levelIds) drawPlanLabels(ctx, view, named, id, { halo: true, stopTags: true, fitAll: true });
    for (const id of levelIds) drawFocusRing(ctx, view, id, focus, pulse);
  });
  const at = (e: React.PointerEvent): [number, number] => { const r = cv.current!.getBoundingClientRect(); const p = toWorld(view, e.clientX - r.left, e.clientY - r.top); return [p[0], p[1]]; };
  const snap = (x: number) => Math.round(x / 0.05) * 0.05;
  const down = (e: React.PointerEvent) => {
    if (!editable) return;
    cv.current?.focus();
    const p = at(e), t = ctl.tool, lv = levelAtPoint(ctl.shown, levelIds, p);
    dragLevel.current = lv;
    if (isPlanTool(t)) {
      const d = planDown(ctl, lv, p, 8 / view.scale);
      if (d) { setDrag(d); (e.target as Element).setPointerCapture?.(e.pointerId); }
      return;
    }
    if (t.kind === 'place') {
      const pr = presetOf(t.preset)!;
      if (pr.shape === 'polygon') {
        const id = nextElementId([ctl.base, ctl.shown], pr.key);
        ctl.edit({ op: 'add', element: placePolygon(pr, id, lv, [snap(p[0]), snap(p[1])]) });
        ctl.select(id); ctl.setTool({ kind: 'select' });
      } else setDrag({ kind: 'segment', preset: pr.key, a: [snap(p[0]), snap(p[1])], b: [snap(p[0]), snap(p[1])] });
      return;
    }
    const id = [lv, ...levelIds.filter((x) => x !== lv)].reduce<string | null>((hit, x) => hit ?? elementAt(ctl.shown, x, p, 6 / view.scale), null);
    ctl.select(id);
    if (id) { setDrag({ kind: 'move', id, from: p, to: p }); (e.target as Element).setPointerCapture?.(e.pointerId); }
  };
  const move = (e: React.PointerEvent) => { if (drag) { const p = at(e); setDrag(drag.kind === 'edge' || drag.kind === 'split' ? planMove(drag, p) : drag.kind === 'move' ? { ...drag, to: p } : { ...drag, b: [snap(p[0]), snap(p[1])] }); } };
  const up = () => {
    if (!drag) return;
    if (drag.kind === 'edge' || drag.kind === 'split') { planUp(ctl, dragLevel.current, drag); setDrag(null); return; }
    if (drag.kind === 'move') {
      const dx = snap(drag.to[0] - drag.from[0]), dy = snap(drag.to[1] - drag.from[1]);
      if (Math.hypot(dx, dy) >= 0.05) ctl.edit({ op: 'move', id: drag.id, translate: [dx, dy] });
    } else {
      const pr = presetOf(drag.preset)!, L = Math.hypot(drag.b[0] - drag.a[0], drag.b[1] - drag.a[1]);
      const [a, b] = L >= 0.3 ? [drag.a, drag.b] : [[drag.a[0] - (pr.length ?? 2) / 2, drag.a[1]] as [number, number], [drag.a[0] + (pr.length ?? 2) / 2, drag.a[1]] as [number, number]];
      const id = nextElementId([ctl.base, ctl.shown], pr.key);
      ctl.edit({ op: 'add', element: placeSegment(pr, id, dragLevel.current, a, b) });
      ctl.select(id); ctl.setTool({ kind: 'select' });
    }
    setDrag(null);
  };
  const key = (e: React.KeyboardEvent) => {
    if (!editable) return;
    const id = ctl.selected;
    if (e.key === 'Escape') { ctl.setTool({ kind: 'select' }); ctl.select(null); setDrag(null); }
    if (!id) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { ctl.edit({ op: 'remove', id }); e.preventDefault(); }
    if (e.key === 'r' || e.key === 'R') ctl.edit({ op: 'move', id, translate: [0, 0], rotate_deg: e.shiftKey ? -15 : 15 });
    const step = e.shiftKey ? 0.5 : 0.05, arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (arrows[e.key]) { ctl.edit({ op: 'move', id, translate: arrows[e.key] }); e.preventDefault(); }
  };
  return <canvas ref={cv} data-testid={testId} tabIndex={editable ? 0 : undefined} role="img" aria-label={editable ? 'Variant plan: select an element with a click or Tab, move it with the arrow keys, or place one from typed coordinates in the panel' : 'Base plan drawing; the table below lists the desks that change'} onPointerDown={down} onPointerMove={move} onPointerUp={up} onKeyDown={key}
    style={{ cursor: editable ? (ctl.tool.kind === 'place' || isPlanTool(ctl.tool) ? 'crosshair' : drag ? 'grabbing' : 'default') : 'default', touchAction: 'none' }} />;
}

/** Left column of the What-if tab: the map switch, A (base) and B (variant) side by side, the shared legend and the changes. */
export function WhatIfMain({ ctl, levels, height }: { ctl: WhatIfCtl; levels: number[]; height: number }) {
  useWhatIf(ctl);
  const [map, setMap] = useState<MapKind>('G');
  const [box, width] = useWidth(1000);
  // The floor of the first shown level (owner 2026-11-05, "Yes, all tabs"): split levels "L1 - Block x" drawn together;
  // the scale and the difference map span every member, the changes list them all.
  const levelIds = floorGroups(ctl.base).find((f) => f.indices.includes(levels[0] ?? 0))?.members ?? [ctl.base.levels[0].id];
  const levelId = levelIds[0];
  const outA = ctl.baseOut(), outB = ctl.variantOut();
  const sides = levelIds.map((id) => {
    const lA = outA?.levels.find((l) => l.id === id) ?? null, lB = outB?.levels.find((l) => l.id === id) ?? null;
    return { id, lA, lB, a: lA ? { plan: ctl.base, level: lA } as GazeSide : null, b: lB ? { plan: ctl.shown, level: lB } as GazeSide : null };
  });
  const { lA, lB, a, b } = sides[0];
  const scale = useMemo(() => {
    const per = sides.flatMap((s) => (s.a && s.b ? [variantScale(s.a, s.b)] : s.a ? [variantScale(s.a, s.a)] : []));
    if (per.length < 2) return per[0] ?? null;
    const u = (k: 'G' | 'E', c: string): [number, number] => [Math.min(...per.map((x) => x[k][c][0])), Math.max(...per.map((x) => x[k][c][1]))];
    return { G: { floor: u('G', 'floor'), wall: u('G', 'wall') }, E: { places: u('E', 'places'), zones: u('E', 'zones') } };
  }, [lA, lB, sides.length > 1 ? sides : null]); // eslint-disable-line react-hooks/exhaustive-deps
  const tier1 = ctl.ev.cls?.sim_tier === 1;
  const delta = useMemo(() => {
    if (!a || !b || !tier1) return null;
    const ds = sides.map((s) => (s.a && s.b ? floorDelta(s.a, s.b) : null));
    if (!ds.some(Boolean)) return null;
    return { ds, m: Math.max(...ds.map((d) => (d ? deltaDomain(d)[1] : 0))) };
  }, [lA, lB, tier1, sides.length > 1 ? sides : null]); // eslint-disable-line react-hooks/exhaustive-deps
  // After an edit, the difference map is the default view when it exists (R8c); the user's own pick wins afterwards.
  const [picked, setPicked] = useState(false);
  const editsN = ctl.variant.edits.length;
  useEffect(() => { if (!picked && delta) setMap('dG'); }, [delta, editsN, picked]);
  const m = map === 'dG' && !delta ? 'G' : map;
  const flat = !!delta && delta.m < 1e-6;
  const w = Math.max(180, Math.floor(width < 640 ? width - 32 : (width - 64) / 2)), h = height;
  const st = ctl.gazeRun.state, r = ctl.result();
  // Changes of every member, per 100 hours of people on the whole floor (one member: as before).
  const floorPh = sides.reduce((t, s) => t + (s.a ? personHours(s.a.level) : 0), 0);
  const allChanges = () => {
    if (sides.length < 2) return a && b ? exposureChanges(a, b).map((c) => ({ ...c, level: levelId })) : [];
    return sides.flatMap((s) => (s.a && s.b ? exposureChanges(s.a, s.b).map((c) => { const k = personHours(s.a!.level) / Math.max(1e-9, floorPh); return { ...c, a: c.a * k, b: c.b * k, level: s.id }; }) : []))
      .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a) || (x.id < y.id ? -1 : 1));
  };
  const changes = a && b ? allChanges().filter((x) => Math.abs(x.b - x.a) > 1e-9).slice(0, 8) : [];
  const split = (s: GazeSide) => { const t = s.level.G.totals.walk, wk = Math.max(1e-9, s.level.person_s.walk); return { walls: (t.wall + t.facade) / wk, floor: (t.floor + t.furniture) / wk, people: (t.people_near + t.people_far) / wk }; };
  const pc = (v: number) => `${Math.round(100 * v)} %`;
  const methods = r ? [...new Set([...r.seeds.values()].map((s) => s.method))] : [];
  // The headline sentence of the result (R8b), on the full list of exposure changes.
  const headline = useMemo(() => {
    if (!a || !b || !editsN) return '';
    const all = allChanges(), ph = sides.length > 1 ? floorPh : personHours(a.level);
    const last = ctl.variant.edits[editsN - 1], what = editText(last, beforeLookup(ctl.base, ctl.variant.edits, editsN - 1)).split(':')[0];
    return headlineOf(all, tier1, editsN > 1 ? `These ${editsN} edits` : what.replace(/^Added /, 'The added '), (v) => (v * ph) / 100);
  }, [lA, lB, editsN, tier1, sides.length > 1 ? sides : null]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="whatifmain">
      <div className="layerbar">
        <div className="seg small" role="radiogroup" aria-label="what-if map">
          <button role="radio" aria-checked={m === 'G'} className={m === 'G' ? 'on' : ''} onClick={() => { setPicked(true); setMap('G'); }} title="where eyes land: floor and walls with heights">G · where eyes land</button>
          <button role="radio" aria-checked={m === 'E'} className={m === 'E' ? 'on' : ''} onClick={() => { setPicked(true); setMap('E'); }} title="who is seen by passers: desks, offices, meeting rooms, lounge cells">E · who is seen</button>
          <button role="radio" aria-checked={m === 'dG'} className={m === 'dG' ? 'on' : ''} disabled={!delta} onClick={() => { setPicked(true); setMap('dG'); }} title={delta ? 'Variant − Base on the floor: the element\'s effect alone (same walks)' : undefined}>Difference (Variant − Base){!delta && <span className="why"> ({!ctl.variant.edits.length ? 'make an edit first' : tier1 ? 'when both sides are computed' : 'only for sight-only changes: this one moves people'})</span>}</button>
        </div>
        <span className="muted">{ctl.ev.cls ? tierText(ctl.ev.cls) : 'variant does not apply'} · {floorNameOf(ctl.base, levelId)}</span>
      </div>
      {st.phase === 'running' && <div className="gazeprogress" role="status"><span>Base: where people look, simulated day {st.running}: {Math.round(100 * st.progress)} %</span><progress max={100} value={Math.round(100 * st.progress)} /></div>}
      {r?.phase === 'running' && <div className="gazeprogress" role="status"><span>Variant: {r.message}</span></div>}
      {headline && <p className="whatif-headline" data-testid="whatif-headline"><b>{headline}</b>{tier1 && <span className="muted"> Not re-evaluated: queues, walking (the walks are the same).</span>}</p>}
      {m === 'dG' && flat && <p className="sub" role="status">No visible change on the floor; see the table below.</p>}
      {r?.phase === 'error' && <div className="error"><b>Variant gaze:</b> {r.message}</div>}
      <div ref={box} className="whatif-pair">
        <figure><figcaption><b>Base</b> · the plan as drawn{outA ? ` · simulated day${ctl.pairedSeeds().length > 1 ? 's' : ''} ${ctl.pairedSeeds().join(', ')}` : ' · not computed yet'}</figcaption>
          <SideCanvas plan={ctl.base} levelIds={levelIds} ls={sides.map((s) => s.lA)} map={m} scale={scale} delta={null} w={w} h={h} ctl={ctl} editable={false} testId="whatif-a" /></figure>
        <figure><figcaption><b>{variantName(ctl.variant.name)}</b> · your edited copy ({ctl.variant.edits.length} edit{ctl.variant.edits.length === 1 ? '' : 's'}){lB ? (r?.phase === 'done' ? ' · ✓ up to date' : ` · ${methods.join(', ') || 'same as base'}`) : ctl.ev.cls?.sim_tier === 2 ? ' · needs simulating' : ''}</figcaption>
          <SideCanvas plan={ctl.shown} levelIds={levelIds} ls={sides.map((s) => (m === 'dG' ? s.lB ?? s.lA : s.lB))} map={m} scale={scale} delta={m === 'dG' ? delta : null} w={w} h={h} ctl={ctl} editable testId="whatif-b" /></figure>
      </div>
      <div className="legendbar">
        {m === 'G' && scale && <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(RAMPS.gaze) }} /><span>floor ≥ {fmt(scale.G.floor[1], 1)} · walls ≥ {fmt(scale.G.wall[1], 1)} seconds looked at per m², per 100 hours of people</span><b>one scale for Base and Variant</b></span>}
        {m === 'E' && scale && <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(RAMPS.exposure) }} /><span>≥ {fmt(scale.E.places[1] / 60, 1)} min in passers' view per 100 hours of people</span><b>one scale for Base and Variant</b></span>}
        {m === 'dG' && delta && <span className="lg"><span>less in the Variant</span><i className="ramp" style={{ background: ramp(DESCRIPTIVE_DELTA) }} /><span>more in the Variant · ±{delta.m.toPrecision(2)} seconds looked at per m², per 100 hours of people (same walks: the element's effect alone)</span></span>}
        {!scale && <span className="lg muted">Edit the Variant now; the maps appear when where people look in the Base is computed.</span>}
        <span className="lg">{m === 'E' ? <><ConfidenceChip c={GAZE_CONFIDENCE.inView} /><ConfidenceChip c={GAZE_CONFIDENCE.seatedLooked} /></> : <><ConfidenceChip c={GAZE_CONFIDENCE.bandWalking} /><ConfidenceChip c={GAZE_CONFIDENCE.bandSeeking} /><ConfidenceChip c={GAZE_CONFIDENCE.standSeat} /></>}<ConfidenceChip c={ELEMENT_CONF} /></span>
      </div>
      <p className="sub navhint">Plan tools (right): select a room and drag its walls, add a room, split, merge, add or widen a door, add or remove places; the Base's rooms show dashed under the edited plan. Elements: pick an element in the palette, then click (furniture) or drag (walls, partitions, screens) on the Variant · click an element to select, drag to move · arrows nudge 5 cm (Shift 0.5 m) · R rotates 15° · Delete removes · Esc</p>
      {a && b && (
        <div className="table-wrap"><table>
          <thead><tr><th>per 100 hours of people</th><th>Base</th><th>{variantName(ctl.variant.name)}</th></tr></thead>
          <tbody>
            <tr><td>walker look on walls · floor + furniture · people</td><td>{pc(split(a).walls)} · {pc(split(a).floor)} · {pc(split(a).people)}</td><td>{pc(split(b).walls)} · {pc(split(b).floor)} · {pc(split(b).people)}</td></tr>
            {changes.map((c) => <tr key={c.id} {...rowLink(c.level, c.point, c.name)} title={c.id}><td>{c.name} · minutes in passers' view</td><td>{fmt(c.a / 60, 1)}</td><td>{fmt(c.b / 60, 1)} <span className="muted">({c.b >= c.a ? '+' : '−'}{fmt(Math.abs(c.b - c.a) / 60, 1)})</span></td></tr>)}
            {tier1 && <tr><td>movement (walk times, queues, encounters)</td><td colSpan={2} className="muted">unchanged (same walks)</td></tr>}
            {methods.includes('re-run') && <tr><td colSpan={3} className="muted">The Variant was simulated again: its walks differ from the Base's, so these differences include seed-to-seed noise as well as the change (average more seeds before reading small ones).</td></tr>}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

const num = (v: string) => (v.trim() === '' ? undefined : Number(v));

/** The property panel of one element (§1.2 fields; use options marked "Layer 1, not simulated yet"). */
function Properties({ ctl, o }: { ctl: WhatIfCtl; o: Obstacle }) {
  const e = resolveElement(o), id = o.id;
  const set = (s: Partial<Obstacle>, unset: string[] = []) => ctl.edit({ op: 'modify', id, set: s as never, ...(unset.length ? { unset } : {}) });
  const setSee = (st: SeeThrough) => set({ see_through: st, ...(st === 'frosted' ? { band_m: o.band_m ?? [Math.max(e.bottom_m, Math.min(0.9, e.height_m - 0.2)), Math.min(e.height_m, 1.8)] } : {}), ...(st === 'perforated' ? { transmission: o.transmission ?? 0.5 } : {}) },
    [...(st !== 'frosted' && o.band_m ? ['band_m'] : []), ...(st !== 'perforated' && o.transmission !== undefined ? ['transmission'] : [])]);
  const setUse = (u: ElementUse) => set({ use: u, ...(u === 'seat' && o.capacity === undefined ? { capacity: 2 } : {}) }, u !== 'seat' && u !== 'gathering' && o.capacity !== undefined ? ['capacity'] : []);
  return (
    <section className="panel whatif-props" aria-label="element properties">
      <h3>{o.name ?? o.category ?? id} <span className="muted">· {o.segment ? 'line (thin plane)' : 'footprint'} · {id}</span></h3>
      <div className="propgrid">
        <label>name <input defaultValue={o.name ?? ''} key={`n-${id}-${o.name}`} onBlur={(ev) => ev.target.value !== (o.name ?? '') && (ev.target.value ? set({ name: ev.target.value }) : set({}, ['name']))} /></label>
        <label>category <input defaultValue={o.category ?? ''} key={`c-${id}-${o.category}`} onBlur={(ev) => ev.target.value !== (o.category ?? '') && (ev.target.value ? set({ category: ev.target.value }) : set({}, ['category']))} /></label>
        <label>height (top) m <input type="number" step={0.05} min={0.05} defaultValue={e.height_m} key={`h-${id}-${e.height_m}`} onBlur={(ev) => { const v = num(ev.target.value); if (v !== undefined && v > 0 && v !== e.height_m) set({ height_m: v }); }} /></label>
        <label>bottom m <input type="number" step={0.05} min={0} defaultValue={e.bottom_m} key={`b-${id}-${e.bottom_m}`} onBlur={(ev) => { const v = num(ev.target.value); if (v !== undefined && v >= 0 && v !== e.bottom_m) set({ bottom_m: v }); }} /></label>
        <label>see-through <select value={e.see_through} onChange={(ev) => setSee(ev.target.value as SeeThrough)}>
          <option value="solid">solid (blocks sight)</option><option value="glazed">glazed (clear)</option><option value="frosted">frosted band</option><option value="perforated">perforated (lets a share through)</option></select></label>
        {e.see_through === 'frosted' && <label>frosted band m <span className="pair">
          <input type="number" step={0.05} defaultValue={e.band_m?.[0]} key={`z0-${id}-${e.band_m?.[0]}`} onBlur={(ev) => { const v = num(ev.target.value); if (v !== undefined && e.band_m && v !== e.band_m[0]) set({ band_m: [v, e.band_m[1]] }); }} />–
          <input type="number" step={0.05} defaultValue={e.band_m?.[1]} key={`z1-${id}-${e.band_m?.[1]}`} onBlur={(ev) => { const v = num(ev.target.value); if (v !== undefined && e.band_m && v !== e.band_m[1]) set({ band_m: [e.band_m[0], v] }); }} /></span></label>}
        {e.see_through === 'perforated' && <label>transmission (0–1) <input type="number" step={0.05} min={0} max={1} defaultValue={e.transmission} key={`t-${id}-${e.transmission}`} onBlur={(ev) => { const v = num(ev.target.value); if (v !== undefined && v !== e.transmission) set({ transmission: v }); }} /></label>}
        <label>walk-through <select value={e.walk} onChange={(ev) => set({ walk: ev.target.value as ElementWalk })}><option value="blocks">blocks walking</option><option value="passable">people walk through / under</option></select></label>
        <label>use <select value={e.use} onChange={(ev) => setUse(ev.target.value as ElementUse)}><option value="none">none</option><option value="seat">seat · seating behaviour comes later</option><option value="counter">counter · seating behaviour comes later</option><option value="gathering">gathering · seating behaviour comes later</option></select></label>
        {(e.use === 'seat' || e.use === 'gathering') && <label>capacity <input type="number" step={1} min={1} defaultValue={e.capacity} key={`k-${id}-${e.capacity}`} onBlur={(ev) => { const v = num(ev.target.value); if (v !== undefined && Number.isInteger(v) && v >= 1 && v !== e.capacity) set({ capacity: v }); }} /></label>}
      </div>
      <div className="row gap">
        <button onClick={() => ctl.edit({ op: 'move', id, translate: [0, 0], rotate_deg: -15 })} title="rotate 15° clockwise (Shift+R)">⟳ 15°</button>
        <button onClick={() => ctl.edit({ op: 'move', id, translate: [0, 0], rotate_deg: 15 })} title="rotate 15° anticlockwise (R)">⟲ 15°</button>
        <button onClick={() => ctl.edit({ op: 'remove', id })} title="remove (Delete)">remove</button>
        <span className="muted">at {anchorOf(o).map((x) => fmt(x, 2)).join(', ')} m</span>
      </div>
    </section>
  );
}

/** Right column of the What-if tab: tier badge, palette, properties, edits, gaze status, save / load / export. */
export function WhatIfRail({ ctl, runSetSeeds, onComputeBase, estimate, baseSet = null, onDiagnosis, baseRecords }: { ctl: WhatIfCtl; runSetSeeds: number[]; /** Compute the Base's gaze (opening the tab no longer starts it, UX loop 1 R3c). */ onComputeBase?: () => void; estimate?: string;
  /** The Base's run set (tier 2 runs on its quick-look seed, then its seed list), when it is simulated. */ baseSet?: { seeds: number[]; quick_seed: number } | null; onDiagnosis?: () => void; baseRecords?: readonly import('@behavior-sim/sim-core').RunRecord[] }) {
  useWhatIf(ctl);
  const [saved, setSaved] = useState<SavedVariant[]>([]);
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const planHash = ctl.variant.base.plan_hash;
  useEffect(() => { void listVariants(planHash).then(setSaved); }, [planHash]);
  const sel = ctl.selected ? ctl.shown.obstacles.find((o) => o.id === ctl.selected) ?? null : null;
  const cls = ctl.ev.cls, r = ctl.result(), st = ctl.gazeRun.state;
  const baseSeeds = ctl.baseSeeds(), more = runSetSeeds.filter((s) => !baseSeeds.includes(s));
  const segs = ELEMENT_PRESETS.filter((p) => p.shape === 'segment'), polys = ELEMENT_PRESETS.filter((p) => p.shape === 'polygon');
  const tool = ctl.tool;
  const pick = (key: string) => ctl.setTool(tool.kind === 'place' && tool.preset === key ? { kind: 'select' } : { kind: 'place', preset: key });
  const presetBtn = (p: (typeof ELEMENT_PRESETS)[number]) => <button key={p.key} className={tool.kind === 'place' && tool.preset === p.key ? 'on' : ''} title={p.hint} onClick={() => pick(p.key)}>{p.label}</button>;
  const save = async () => { const ok = await saveVariant(ctl.variant, new Date().toISOString(), ctl.origin ?? ctl.suggestOrigin); setMsg(ok ? 'saved in this browser' : 'could not save (no IndexedDB here): export the file instead'); setSaved(await listVariants(planHash)); };
  const load = async (f: File) => { const v = parseVariantFile(await f.text(), ctl.base); if ('error' in v) setMsg(v.error); else { ctl.setVariant(v); setMsg(`loaded ${v.name ?? v.id}`); } };
  const timing = r ? [...r.seeds.values()].map((s) => `day ${s.seed}: ${s.method} ${fmt(s.wall_ms / 1000, 1)} s`).join(' · ') : '';
  const upToDate = !!cls && cls.sim_tier > 0 && r?.phase === 'done' && r.seeds.size > 0;
  const pending = upToDate ? [] : ctl.variant.edits.map((e, i) => editText(e, beforeLookup(ctl.base, ctl.variant.edits, i)));
  const warnings = useMemo(() => (ctl.ev.applied ? overlapWarnings(ctl.base, ctl.ev.applied, ctl.variant.edits) : []), [ctl.ev.applied, ctl.variant.edits]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="whatifrail">
      <section className="panel" aria-label="what-if tier">
        <header className="row"><h3>What-if · elements and plan</h3><input className="vname" value={ctl.variant.name ?? ''} onChange={(e) => ctl.rename(e.target.value)} aria-label="variant name" /></header>
        {cls ? <TierBadge cls={cls} reasons /> : <p className="error">The variant does not apply: {ctl.ev.errors.map((e) => `${e.code} ${e.message}`).join('; ')}</p>}
        {ctl.ev.applied?.warnings.filter((w) => w.startsWith('W_PASSABLE_LOW')).map((w) => <p key={w} className="sub flag">{w.replace(/^W_PASSABLE_LOW obstacles\//, 'walk-through element ')}</p>)}
        {cls?.sim_tier === 1 && <p className="sub">Same walks as the Base: where people look is recomputed on the recorded walks of {baseSeeds.length ? `simulated day${baseSeeds.length > 1 ? 's' : ''} ${baseSeeds.join(', ')}` : 'the Base (compute it first)'}; exact, no day-to-day noise.</p>}
        {/* Status (R8a): up to date once the Variant of this edit set is simulated; otherwise what is not simulated yet. */}
        {upToDate ? <p className="status ok" data-testid="whatif-status">✓ up to date</p> : ctl.variant.edits.length > 0 && cls && cls.sim_tier > 0 && <p className="sub" data-testid="whatif-status">{pending.length} edit{pending.length === 1 ? '' : 's'} not simulated yet: {pending.join('; ')}</p>}
        {warnings.length > 0 && <div className="warnbox" role="alert"><b>Check before simulating:</b><ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
        {cls?.sim_tier === 2 && <Tier2Panel ctl={ctl} baseSet={baseSet} onDiagnosis={onDiagnosis} baseRecords={baseRecords} />}
        {cls?.sim_tier === 2 && !upToDate && <>
          <p className="sub">This change moves people (walk grid, routes or where they stand): where people look must be simulated again, with new walks.</p>
          <button disabled={r?.phase === 'running' || !ctl.ev.applied} onClick={() => ctl.rerun()}>Where people look in the variant (simulated day {baseSeeds[0] ?? runSetSeeds[0] ?? 1}; ≈ {ctl.gazeRun.firstWall_s ? Math.max(1, Math.round(ctl.gazeRun.firstWall_s / 60)) : 4} min)</button>
        </>}
        {(r?.phase === 'running' || timing) && <p className="sub">{r?.phase === 'running' ? r.message : timing}</p>}
        {!baseSeeds.length && (st.phase === 'running' ? <p className="sub">Computing where people look in the Base, simulated day {st.running}: {Math.round(100 * st.progress)} %</p>
          : <p className="sub">What-if compares where people look before and after your edits; the Base needs computing once. <button className="primary" onClick={onComputeBase} disabled={!onComputeBase}>Compute where people look ({estimate ?? minText(NaN)})</button></p>)}
        {more.length > 0 && baseSeeds.length > 0 && <button disabled={st.phase === 'running'} onClick={() => ctl.gazeRun.request(runSetSeeds)}>Base over all {runSetSeeds.length} simulated days (keeps their walks for re-gaze, up to {WHATIF_STORE_MB} MB; held {fmt(ctl.gazeRun.storeMB(), 0)} MB)</button>}
      </section>
      <section className="panel" aria-label="element palette">
        <h3>Add an element</h3>
        <p className="sub">Lines (drag on the Variant): {tool.kind === 'place' ? `placing ${presetOf(tool.preset)?.label}: ${presetOf(tool.preset)?.shape === 'segment' ? 'drag from one end to the other' : 'click where it goes'} · Esc cancels` : 'walls, partitions, screens'}</p>
        <div className="palette">{segs.map(presetBtn)}</div>
        <p className="sub">Footprints (click on the Variant): furniture and objects</p>
        <div className="palette">{polys.map(presetBtn)}</div>
        <TypedPlace ctl={ctl} />
        <p className="sub">Preset values are assumptions; every field can be changed. Seat, counter and gathering uses are stored and shown only (seating behaviour comes later).</p>
      </section>
      <PlanToolsPanel ctl={ctl} />
      {sel ? <Properties ctl={ctl} o={sel} /> : <section className="panel"><p className="sub">Select an element on the Variant (click it) to see and change its height, bottom, see-through, walk-through and use. Existing furniture of the plan can be changed too.</p></section>}
      <section className="panel" aria-label="edits">
        <header className="row"><h3>Edits ({ctl.variant.edits.length})</h3><span className="row gap"><button disabled={!ctl.variant.edits.length} onClick={() => ctl.undo()}>undo</button><button disabled={!ctl.variant.edits.length} onClick={() => ctl.reset()}>clear</button></span></header>
        {/* The edit log in plain words (R8e): "Meeting table: height 0.75 m → 1.8 m", "frosted glass → clear glass". */}
        <ol className="edits">{ctl.variant.edits.map((e, i) => <li key={i} title={JSON.stringify(e)}>{editText(e, beforeLookup(ctl.base, ctl.variant.edits, i))}</li>)}</ol>
      </section>
      <section className="panel" aria-label="save and load">
        <h3>Save · load · export</h3>
        <div className="row gap wrap">
          <button onClick={() => void save()}>save in browser</button>
          <button onClick={() => downloadText(`${ctl.variant.id}.variant.json`, variantFileText(ctl.variant), 'application/json')}>export variant JSON</button>
          <button onClick={() => file.current?.click()}>import variant JSON</button>
          <button disabled={!ctl.ev.applied} onClick={() => ctl.ev.applied && downloadText(`${ctl.base.id}-${ctl.variant.id}.plan.json`, hasPlanEdits(ctl.variant) ? canonicalJson(ctl.stated()) : JSON.stringify(appliedPlanJson(ctl.baseRaw, ctl.ev.applied), null, 2), 'application/json')} data-testid="whatif-export-plan">export applied plan.json</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />
        </div>
        {msg && <p className="sub">{msg}</p>}
        {saved.length > 0 && <ul className="saved">{saved.map((s) => <li key={s.hash}><button className="ghost inline" onClick={() => ctl.setVariant(s.variant)}>{s.name}</button> <span className="muted">{s.variant.edits.length} edits · {s.saved_at.slice(0, 16).replace('T', ' ')}</span> <button className="ghost inline" onClick={() => void deleteVariant(s.hash).then(() => listVariants(planHash).then(setSaved))}>delete</button></li>)}</ul>}
        <p className="sub muted">variant {ctl.ev.hash.slice(0, 10)} · base {ctl.variant.base.plan_id} {ctl.variant.base.plan_hash.slice(0, 10)}</p>
      </section>
    </div>
  );
}


/** "What-if 1" (the old default name) reads "Variant 1" (R6b): A / B words stay for plan comparison only. */
export function variantName(name: string | undefined): string {
  if (!name) return 'Variant';
  return name.replace(/^What-if\b/, 'Variant');
}
