// Plan canvas renderer (Canvas 2D): draws one level of the plan, the data layers and the actor layer for the frame at
// the replay playhead. Synchronous `render()`, so the test hook can paint and resolve on the next animation frame.
// Layer order, bottom → top: rooms · heatmap | flow | LOS | VGA · walls and doors · encounters · door counts · design
// overlays · flow overlays · room labels (P6 visual review round 2, R2F10a: after the overlays, with a paper halo) ·
// queues · trails · headings · actors · pins · Q3 callouts.
import { resolveConfig, type Plan, type Pt } from '@behavior-sim/sim-core';
import type { RunSession } from '../app/session';
import { snapshotAt } from '../app/session';
import type { EventRecord } from '@behavior-sim/sim-core';
import { drawActors, drawHeadings } from '../layers/actors';
import { drawLos, drawQueues } from '../layers/congestion';
import { doorCrossings, drawDoorCounts, drawFlow } from '../layers/flow';
import { cellMask, type CellGrid } from '../layers/grid';
import { accWindow, drawDwell, drawHeatmap, dwellField, type AccWindow, type DwellField, type ScaleInfo } from '../layers/heatmap';
import { drawEncounterSpots, drawGroups, drawLivePairs, encountersIn } from '../layers/interaction';
import { drawPlan, drawPlanLabels, drawWalls } from '../layers/plan';
import { drawElements } from '../layers/elements';
import { drawStudyPlan } from '../layers/studyPlan';
import { drawCountLines } from '../layers/countLines';
import { drawVga, type VgaResult } from '../layers/syntaxOverlay';
import { clusterHint, drawAmenity, drawAmenityCallouts, drawCirculation, drawCore, drawEncounters, drawnClusters, drawPins, drawScaleBar, designRects, pinHead, pinRects, resetLabels, walkScaleFor, walkValues, type Hit } from '../layers/design';
import type { DesignModel, Question } from '../app/design/model';
import { drawDiagnosisMarks, drawDiagnosisRooms, type DiagnosisHighlight } from '../layers/diagnosis';
import { clockOf, perRun, type Finding } from '../app/design/findings';
import { displayName } from '../app/names';
import { fmtStat } from '../app/design/stats';
import { fmt } from '../charts/format';
import { INK, PLAN, SELECTION } from './theme';
import { calloutRects, calloutRooms, CHEVRON_ZOOM, drawMovement, drawPresence, drawTrailsLayer, EMPTY_MOVEMENT, movementHits, movementRingRooms, type MovementOverlay } from '../layers/movement';
import { toScreen, toWorld, type View } from './transform';
import { hitAt, type RoomInfo } from './interact';

export type FieldLayer = 'none' | 'dwell' | 'density' | 'flow' | 'los' | 'vga';

export interface LayerState {
  field: FieldLayer;
  window: AccWindow;
  doorCounts: boolean;
  queues: boolean;
  encounters: boolean;
  livePairs: boolean;
  actors: boolean;
  headings: boolean;
  labels: boolean;
  targets: boolean;
  /** Gaussian smoothing of the dwell / density / flow fields (off = true-scale cells; a labelled toggle). */
  smooth: boolean;
  /** Walker trails at the playhead (last 20 s, coloured by trip purpose; from the run's trajectory store). */
  trails?: boolean;
  /** Trail length [sim s]: the Flow tab's trailS, so Replay and Flow draw and label one length (R3-FIX6a). */
  trailsS?: number;
  /** Dwell: leave out each desk's own seat cells (R2F5, a labelled toggle; default on). */
  excludeDesks?: boolean;
  /** People as 5 px white discs with a black outline (design-question tabs, R2F7e). */
  plainPeople?: boolean;
}

/** Design-question overlay (P6 rework): whole-run evidence of one question over N seeds, plus finding pins. */
export interface DesignOverlay {
  /** Drawing-study annotation colour; quantitative layers retain their own ramps. */
  annotation?: string;
  q: Question | null;
  model: DesignModel | null;
  findings: readonly Finding[];
  selected: string | null;
  amenityTag: string;
  encKinds: 'pc' | 'co';
  /** Shared colour-scale top for the encounter squares (A ∪ B in a comparison); undefined = own p98 of non-WC cells. */
  encMax?: number;
  /** Q1: the core group whose catchment is highlighted (others dimmed, R3-FIX1e). */
  hiCore?: string | null;
  /** Q4: draw the WC cells (a model artefact, hatched and masked by default, R3-FIX7). */
  showWc?: boolean;
  /** Q1 / Q3 desk dots on quantiles of this plan instead of the fixed absolute bins (R3-FIX8c). */
  relBins?: boolean;
  /** Rooms the Answer line names (R5-FIX7): always labelled, with the rooms of the pins drawn. */
  labelRooms?: readonly string[];
  /** Plan diagnosis (owner 2026-10-22): the selected problem's rooms and shaded desks; absent on every other view. */
  diagnosis?: DiagnosisHighlight | null;
}

/** Replay opens on the plan with people, queues and labels and no field (R2F5); fields are one click away. */
export const DEFAULT_LAYERS: LayerState = {
  field: 'none', window: 'run', doorCounts: false, queues: true, encounters: false, livePairs: true,
  actors: true, headings: true, labels: true, targets: true, smooth: false, excludeDesks: true,
};
/** Render-gate page: plan and actors only, nothing that could sit under an actor mark and change between screenshots. */
export const TEST_LAYERS: LayerState = {
  field: 'none', window: 'run', doorCounts: false, queues: false, encounters: false, livePairs: false,
  actors: true, headings: false, labels: true, targets: true, smooth: false,
};

export interface Legend { field: FieldLayer; scale?: ScaleInfo; los?: Record<string, number>; vga?: { min: number; max: number }; window?: [number, number]; encMax?: number; /** Legend line of a "+N" pin cluster drawn now ('' = none, R3-FIX1c). */ clusterHint?: string; /** Its fan-out key (the legend button fans it out, R5-FIX3). */ clusterKey?: string }

export class PlanRenderer {
  /** Scoped to the approved drawing-led results workspace. */
  study = false;
  readonly canvas: HTMLCanvasElement;
  view: View = { scale: 24, ox: 0, oy: 0 };
  layers: LayerState = { ...DEFAULT_LAYERS };
  level = 0;
  compositeLevels: number[] | null = null;
  /** While a composite (a split floor) is drawn: its level ids and the gutter callouts of the levels drawn so far. */
  private floorPass: { levels: string[]; avoid: [number, number, number, number][] } | null = null;
  session: RunSession | null = null;
  plan: Plan | null = null;
  vga = new Map<string, VgaResult>();
  /** CSS size; the backing store is CSS size × devicePixelRatio. */
  width = 800; height = 500;
  legend: Legend = { field: 'none' };
  /** Frame most recently drawn (§3.1 layout). */
  drawn: Float32Array = new Float32Array(0);
  highlight = -1;
  /** Room outlined on the plan (hover in the rooms chart). */
  highlightRoom: string | null = null;
  design: DesignOverlay = { q: null, model: null, findings: [], selected: null, amenityTag: '', encKinds: 'pc' };
  /** Scale bar and plan-frame axis (off on the render-gate page). */
  scaleBar = true;
  /** Architectural drawing conventions (R4-FIX8a): wall weights, poché, door swings. Off by default (render-gate page and
   *  3D drape keep their pixels); the 2D plan views set it. */
  conventions = false;
  /** Title strip along the canvas bottom (R4-FIX8c): project · option · level · scenario · window · seeds · build · date;
   *  empty = none. Drawn into the canvas, so every PNG export carries it. */
  title: string[] = [];
  /** Fit scale of this level [px/m] (the plan view sets it): chevrons only past CHEVRON_ZOOM × fit (R4-FIX10a). */
  fitScale = 0;
  /** Q tab people as small dark ticks offset from the desk dots (R4-FIX1d). */
  peopleTicks = false;
  /** Top-down bodies in the production view. Default discs preserve the render harness contract. */
  pixelPeople = false;
  /** Room labels after the people and overlays (R3-FIX6c). Off on the render-gate page and the 3D drape (their pixels
   *  stay as before); the plan views set it. */
  labelsLast = false;
  /** Animated flow layers (P6 legibility fix); off by default (render-gate page untouched). */
  movement: MovementOverlay = EMPTY_MOVEMENT;
  /** Cursor on the canvas (CSS px), for pin clusters that fan out and hover texts; null = not over the canvas. */
  hover: [number, number] | null = null;
  /** Pin clusters fanned out by a click (R2F1), until the next click. */
  expanded = new Set<string>();
  /** Hover / click hits of the last paint (pins, clusters, door callouts, Q2 element circles, data marks). */
  hits: Hit[] = [];
  /** World point ringed while a Q2 gutter callout's popover is open (R5-FIX3); null = none. */
  halo: Pt | null = null;
  /** Numbered room key of the last paint (R5-FIX7): rooms whose name did not fit, listed under the plan. */
  roomKey: { n: number; id: string; name: string }[] = [];
  /** Rooms with a drawn label or key number in the last paint (R5-FIX7 tests). */
  labelled = new Set<string>();

  /** What the cursor is over: a pin (cluster), a callout, a drawn data mark (R5-FIX3: desk dot, Q4 square, flow line —
   *  the same hit test as a click), else the room (name, tag). */
  hoverText(x: number, y: number): string {
    const h = hitAt(this.hits, x, y);
    if (h) return h.text;
    const room = this.roomAt(x, y);
    return room ? `${displayName(room)} · ${room.tag}${room.is_circulation ? ' (circulation)' : ''}` : '';
  }

  /** Room of this level under a canvas point. */
  roomAt(x: number, y: number) {
    const plan = this.plan ?? this.session?.plan, lvl = plan?.levels[this.level];
    if (!plan || !lvl) return undefined;
    const [wx, wy] = toWorld(this.view, x, y);
    return plan.rooms.find((r) => (this.compositeLevels?.includes(plan.levels.findIndex(l=>l.id===r.level)) ?? (r.level === lvl.id)) && inPoly(r.polygon, wx, wy));
  }

  /** Popover of the room under a canvas point (R2F1): display name, area, peak occupancy over the run set and capacity. */
  roomInfo(x: number, y: number): RoomInfo | null {
    const room = this.roomAt(x, y);
    if (!room) return null;
    const c = this.design.model?.crowd.find((k) => k.room === room.id);
    const lines = [`${room.tag}${room.is_circulation ? ' (circulation)' : ''} · ${fmt(room.area_m2, 0)} m²`];
    if (c) lines.push(`peak occupancy ${fmtStat(c.peak, 'people', 1)}${c.capacity > 0 ? ` · capacity ${c.capacity}` : ''}`);
    else lines.push(`${room.capacity > 0 ? `capacity ${room.capacity} · ` : ''}peak occupancy: waiting for simulation`);
    return { title: displayName(room), lines };
  }

  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; }

  resize(w: number, h: number) {
    this.width = Math.max(1, Math.floor(w)); this.height = Math.max(1, Math.floor(h));
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.width * dpr); this.canvas.height = Math.round(this.height * dpr);
    this.canvas.style.width = `${this.width}px`; this.canvas.style.height = `${this.height}px`;
  }

  private masks = new Map<string, Uint8Array>();
  /** Walk-grid cells whose centre lies in a room of the level (UI-side mask for smoothing and LOS area). */
  private mask(plan: Plan, levelId: string, g: CellGrid): Uint8Array {
    const key = `${plan.id}:${levelId}:${g.cols}x${g.rows}`;
    let m = this.masks.get(key);
    if (!m) { m = cellMask(g, plan.rooms.filter((r) => r.level === levelId).map((r) => r.polygon)); this.masks.set(key, m); }
    return m;
  }

  private grid(key: string): CellGrid | null {
    const lv = this.session?.levels[this.level];
    return lv && lv.id === key ? { x0: lv.origin_xy[0], y0: lv.origin_xy[1], cell: lv.cell_m, cols: lv.cols, rows: lv.rows } : null;
  }

  private dwellCache: { key: string; f: DwellField } | null = null;

  render(overlay = false) {
    if (this.compositeLevels?.length && !overlay) {
      const levels = this.compositeLevels, original = this.level;
      const hits: Hit[] = [], keys: typeof this.roomKey = [];
      this.compositeLevels = null;
      const src = this.plan ?? this.session?.plan;
      this.floorPass = { levels: levels.map((i) => src?.levels[i]?.id ?? ''), avoid: [] };
      // Restored whatever a member's layer throws: one failing layer must not leave the view on a single level.
      try {
        for (let i=0;i<levels.length;i++) { this.level=levels[i]; this.render(i>0); hits.push(...this.hits); keys.push(...this.roomKey); this.floorPass.avoid.push(...calloutRects); }
      } finally {
        this.floorPass = null;
        this.level=original; this.compositeLevels=levels; this.hits=hits; this.roomKey=keys;
      }
      return;
    }
    const ctx = this.canvas.getContext('2d')!;
    const dpr = this.canvas.width / this.width;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!overlay) { ctx.fillStyle = this.study ? '#ffffff' : PLAN.background; ctx.fillRect(0, 0, this.width, this.height); }
    const plan = this.plan ?? this.session?.plan;
    if (!plan) return;
    const lvl = plan.levels[this.level];
    if (!lvl) return;
    const v = this.view, L = this.layers, s = this.session;
    const frame = s ? s.replay.frame() : new Float32Array(0);
    const t = frame.length ? frame[0] : 0;
    if (this.study) drawStudyPlan(ctx, v, plan, lvl.id, 'fill', this.design.labelRooms);
    else drawPlan(ctx, v, plan, lvl.id, { ...L, conventions: this.conventions });

    // Field layer (one at a time, they would hide each other).
    this.legend = { field: L.field };
    this.roomKey = []; this.labelled = new Set();
    const g = this.grid(lvl.id);
    if (s && g && (L.field === 'dwell' || L.field === 'density' || L.field === 'flow')) {
      const w = accWindow(s.acc, `${L.field}:${lvl.id}`, L.window, t);
      if (w) {
        this.legend.window = [w.t0_s, w.t1_s];
        const m = this.mask(plan, lvl.id, g);
        const key = `${s.client.runId}:${lvl.id}`;
        if (L.field === 'flow') this.legend.scale = drawFlow(ctx, v, g, w, m, key, L.smooth);
        else if (L.field === 'dwell') {
          // Dwell on 1 m cells, own-desk sitting left out by default (R2F5).
          const ex = L.excludeDesks !== false, dk = `${key}:${w.t0_s}:${w.t1_s}:${ex}`;
          if (this.dwellCache?.key !== dk) {
            const desks = plan.targets.filter((x) => x.level === lvl.id && x.type === 'desk').map((x) => x.point);
            this.dwellCache = { key: dk, f: dwellField(g, w.values, desks, plan.rooms.filter((r) => r.level === lvl.id).map((r) => r.polygon), ex) };
          }
          const f = this.dwellCache.f;
          this.legend.scale = drawDwell(ctx, v, f, (i) => {
            const x = f.g.x0 + (i % f.g.cols) + 0.5, y = f.g.y0 + Math.floor(i / f.g.cols) + 0.5;
            const r = plan.rooms.find((k) => k.level === lvl.id && inPoly(k.polygon, x, y));
            return r ? displayName(r) : lvl.id;
          }, ex);
        } else this.legend.scale = drawHeatmap(ctx, v, g, w, L.field, m, key, L.smooth);
      }
    }
    if (s && g && L.field === 'los' && frame.length) this.legend.los = drawLos(ctx, v, g, this.mask(plan, lvl.id, g), frame, this.level, s.resolved ?? resolveConfig(s.config));
    if (L.field === 'vga') { const r = this.vga.get(lvl.id); if (r) this.legend.vga = drawVga(ctx, v, r); }

    if (this.movement.on && this.movement.show.heat) drawPresence(ctx, v, lvl.id, this.movement);
    if (this.design.diagnosis && !this.study) drawDiagnosisRooms(ctx, v, plan, lvl.id, this.design.diagnosis, this.design.annotation);
    if (this.conventions) drawElements(ctx, v, plan, lvl.id);
    if (this.study) drawStudyPlan(ctx, v, plan, lvl.id, 'line', this.design.labelRooms);
    else drawWalls(ctx, v, plan, lvl.id, { ...L, labels: false, conventions: this.conventions });
    drawCountLines(ctx, v, plan, lvl.id, s?.countLines ?? null); // drawn counting lines with p/min (§11.3); none on a legacy plan
    if (this.design.diagnosis) drawDiagnosisMarks(ctx, v, plan, lvl.id, this.design.diagnosis, this.design.annotation);
    const hr = this.highlightRoom ? plan.rooms.find((r) => r.id === this.highlightRoom && r.level === lvl.id) : undefined;
    if (hr) {
      ctx.beginPath();
      hr.polygon.forEach((p, i) => { const [x, y] = [(p[0] - v.ox) * v.scale, (v.oy - p[1]) * v.scale]; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath(); ctx.lineWidth = 4; ctx.strokeStyle = SELECTION; ctx.stroke();
    }
    if (s && g && L.encounters) {
      const w = this.legend.window ?? [0, Infinity];
      drawEncounterSpots(ctx, v, g, encountersIn(s.events, lvl.id, L.window === 'run' ? 0 : w[0], L.window === 'run' ? Infinity : w[1]));
    }
    if (s && L.doorCounts) {
      const w = L.window === 'run' ? [0, Infinity] : (this.legend.window ?? [0, Infinity]);
      drawDoorCounts(ctx, v, plan, lvl.id, doorCrossings(s.events, w[0], w[1]));
    }
    const D = this.design, dm = D.model;
    resetLabels();
    const designHits: Hit[] = [];
    if (dm && D.q === 1) designHits.push(...drawCore(ctx, v, dm, lvl.id, walkScaleFor(walkValues(dm, 1), 1, D.relBins), D.hiCore ?? null));
    // Pin heads are obstacles of the Q2 gutter callouts (R4-FIX9c): no callout covers a pin.
    const pinBoxes = (): [number, number, number, number][] => D.findings.filter((f) => f.pin?.level === lvl.id).map((f) => { const p = toScreen(v, f.pin!.point[0], f.pin!.point[1]), [hx, hy] = pinHead(p[0], p[1]); return [hx - 24, hy - 12, hx + 24, hy + 12]; });
    if (dm && D.q === 2) designHits.push(...drawCirculation(ctx, v, dm, lvl.id, perRun(dm.config), (ts) => clockOf(dm.config, ts), [...pinBoxes(), ...(this.title.length ? [[0, this.height - TITLE_H - 4, this.width, this.height] as [number, number, number, number]] : [])]));
    if (dm && D.q === 3) designHits.push(...drawAmenity(ctx, v, dm, lvl.id, D.amenityTag, walkScaleFor(walkValues(dm, 3, D.amenityTag), 3, D.relBins)));
    if (dm && D.q === 4) this.legend.encMax = drawEncounters(ctx, v, dm, lvl.id, D.encKinds, D.encMax, !!D.showWc, designHits);
    // Chevrons only when zoomed in past CHEVRON_ZOOM × the fit scale (R4-FIX10a).
    if (this.movement.on) drawMovement(ctx, v, plan, this.level, { ...this.movement, chevrons: this.movement.chevrons !== false && (!this.fitScale || v.scale >= CHEVRON_ZOOM * this.fitScale), bottomInset: this.title.length ? TITLE_H : 0, ...(this.floorPass ? { splitFloor: { levels: this.floorPass.levels, avoid: [...this.floorPass.avoid] } } : {}) });
    else { calloutRects.length = 0; calloutRooms.clear(); movementRingRooms.clear(); }
    // Room labels after the overlays (R2F10a): rooms carrying a pin or a door callout first; clear of callouts, desk
    // dots and pins. On the render-gate page nothing is drawn between the walls and here, so its pixels do not move.
    let labelRects: [number, number, number, number][] = [];
    const labels = () => {
      const pinned = new Set(this.design.findings.filter((f) => f.pin && f.pin.level === lvl.id).map((f) => plan.rooms.find((r) => r.level === lvl.id && inPoly(r.polygon, f.pin!.point[0], f.pin!.point[1]))?.id));
      // Rooms a drawn callout, pin, Answer line or busiest ring names are always labelled (priority Infinity, R5-FIX7).
      const shownPins = D.findings.filter((f) => f.pin?.level === lvl.id && (D.q === null || f.q === D.q || f.id === D.selected));
      const pinRoom = (f: Finding) => plan.rooms.find((r) => r.level === lvl.id && inPoly(r.polygon, f.pin!.point[0], f.pin!.point[1]))?.id;
      const must = new Set<string>([...(D.labelRooms ?? []), ...shownPins.flatMap((f) => [pinRoom(f), ...(f.rooms ?? []).slice(0, 3)]), ...calloutRooms, ...movementRingRooms]
        .filter((id): id is string => !!id && plan.rooms.some((r) => r.id === id && r.level === lvl.id)));
      const pts: Pt[] = [];
      if (dm && (D.q === 1 || D.q === 3)) {
        const rows = D.q === 1 ? dm.static.core.rows : dm.static.amenity.find((a) => a.tag === D.amenityTag)?.rows ?? [];
        for (const r of rows) if (r.level === lvl.id) pts.push(toScreen(v, r.point[0], r.point[1]));
      }
      for (const f of D.findings) if (f.pin?.level === lvl.id) { const p = toScreen(v, f.pin.point[0], f.pin.point[1]); pts.push(p, pinHead(p[0], p[1])); }
      const res = drawPlanLabels(ctx, v, plan, lvl.id, { priority: (id) => (pinned.has(id) ? 2 : calloutRooms.has(id) ? 1 : 0), avoid: [...calloutRects, ...designRects], avoidPts: pts, halo: this.scaleBar || this.labelsLast, ...(this.labelsLast ? { keyTiers: true, must, fitAll: true } : {}) }); // no halo, short tags or key numbers on the render-gate page (scaleBar and labelsLast off there): its pixels stay as before
      this.roomKey = res.keyed; this.labelled = new Set([...res.labelled, ...res.keyed.map((k) => k.id)]); labelRects = res.rects;
    };
    if (L.labels && !this.labelsLast) labels();
    if (s && L.queues) drawQueues(ctx, v, plan, lvl.id, queuesAt(s.events, t));
    if (s && frame.length && L.livePairs) {
      drawLivePairs(ctx, v, frame, this.level, encountersIn(s.events, lvl.id, t, t), t);
      drawGroups(ctx, v, frame, this.level, snapshotAt(s.snapshots, t), t);
    }
    if (s?.trajectories && frame.length && L.trails && !this.movement.on) drawTrailsLayer(ctx, v, s.trajectories, this.level, t, L.trailsS, plan);
    // Heading ticks only with the people they belong to (R2F5).
    if (frame.length && L.headings && L.actors && !L.plainPeople) drawHeadings(ctx, v, frame, this.level);
    if (frame.length && L.actors) drawActors(ctx, v, frame, this.level, this.highlight, L.plainPeople ? (this.peopleTicks ? { ticks: true } : { plain: true }) : { pixel: this.pixelPeople, alpha: L.field !== 'none' ? 0.4 : 1 });
    // Labels last (R3-FIX6c): over people, trails and overlays, on a plate-colour halo; pins and callouts stay on top.
    if (L.labels && this.labelsLast) labels();
    this.hits = this.movement.on ? [...movementHits] : [];
    this.hits.push(...designHits);
    drawnClusters.length = 0;
    if (D.findings.length) this.hits.push(...drawPins(ctx, v, D.findings, lvl.id, D.selected, D.q, this.hover, this.expanded, D.annotation));
    this.legend.clusterHint = clusterHint(drawnClusters); this.legend.clusterKey = drawnClusters[0]?.key;
    // Q3 capacity callouts last, clear of the pin heads (R4-FIX9c: no callout covers a pin) and of the room labels and
    // lift ids (R5-FIX10).
    if (dm && D.q === 3) drawAmenityCallouts(ctx, v, dm, lvl.id, D.amenityTag, [...pinRects, ...labelRects]);
    // The ring of an open Q2 callout popover (R5-FIX3).
    if (this.halo) { const [hx, hy] = toScreen(v, this.halo[0], this.halo[1]); ctx.save(); ctx.beginPath(); ctx.arc(hx, hy, 16, 0, 2 * Math.PI); ctx.lineWidth = 3; ctx.strokeStyle = SELECTION; ctx.globalAlpha = 0.85; ctx.stroke(); ctx.restore(); }
    const titleH = this.title.length ? TITLE_H : 0;
    if (this.scaleBar) drawScaleBar(ctx, v, this.width, this.height, titleH);
    if (titleH) drawTitleStrip(ctx, this.width, this.height, this.title);
    this.drawn = frame;
  }
}

/** Height of the title strip [px] (R4-FIX8c). */
export const TITLE_H = 18;
/** Title strip (R4-FIX8c): a paper band along the canvas bottom with the drawing's title block in one line — project ·
 *  option · level · scenario · window · seeds · build · date — so the canvas, every PNG and the video say what they are. */
export function drawTitleStrip(ctx: CanvasRenderingContext2D, w: number, h: number, parts: readonly string[]) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.fillRect(0, h - TITLE_H, w, TITLE_H);
  ctx.strokeStyle = INK.axis; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, h - TITLE_H + 0.5); ctx.lineTo(w, h - TITLE_H + 0.5); ctx.stroke();
  ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif'; ctx.fillStyle = INK.primary;
  const [head, ...rest] = parts;
  if (w < 600) {
    // Keep the type readable on narrow drawings. The complete title remains in
    // the adjacent disclosure and exported PNG footer; never squash its glyphs.
    const full = parts.filter(Boolean).join(' · ');
    let concise = full;
    while (concise.length > 0 && ctx.measureText(`${concise}…`).width > w - 16) concise = concise.slice(0, -1);
    ctx.fillText(concise.length < full.length ? `${concise.trimEnd()}…` : full, 8, h - 5);
    ctx.restore(); return;
  }
  ctx.fillText(head ?? '', 8, h - 5, w * 0.4);
  const hw = Math.min(ctx.measureText(head ?? '').width, w * 0.4);
  ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif'; ctx.fillStyle = INK.secondary;
  ctx.fillText(rest.length ? ` · ${rest.join(' · ')}` : '', 8 + hw, h - 5, w - hw - 16);
  ctx.restore();
}

/** Queue length per queue at t from the `queue` records (t_join ≤ t < t_served); waits still open at the run end are not in the log. */
export function queuesAt(events: readonly EventRecord[], t: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of events) if (e.kind === 'queue' && e.t_join <= t && t < e.t_served) out[e.queue] = (out[e.queue] ?? 0) + 1;
  return out;
}

function inPoly(p: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
