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
import { drawVga, type VgaResult } from '../layers/syntaxOverlay';
import { clusterHint, drawAmenity, drawAmenityCallouts, drawCirculation, drawCore, drawEncounters, drawnClusters, drawPins, drawScaleBar, designRects, pinHead, resetLabels, walkScaleFor, walkValues, type Hit } from '../layers/design';
import type { DesignModel, Question } from '../app/design/model';
import { clockOf, perRun, type Finding } from '../app/design/findings';
import { displayName } from '../app/names';
import { fmtStat } from '../app/design/stats';
import { fmt } from '../charts/format';
import { PLAN } from './theme';
import { calloutRects, calloutRooms, drawMovement, drawPresence, drawTrailsLayer, EMPTY_MOVEMENT, movementHits, type MovementOverlay } from '../layers/movement';
import { toScreen, toWorld, type View } from './transform';
import type { RoomInfo } from './interact';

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

export interface Legend { field: FieldLayer; scale?: ScaleInfo; los?: Record<string, number>; vga?: { min: number; max: number }; window?: [number, number]; encMax?: number; /** Legend line of a "+N" pin cluster drawn now ('' = none, R3-FIX1c). */ clusterHint?: string }

export class PlanRenderer {
  readonly canvas: HTMLCanvasElement;
  view: View = { scale: 24, ox: 0, oy: 0 };
  layers: LayerState = { ...DEFAULT_LAYERS };
  level = 0;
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
  /** Room labels after the people and overlays (R3-FIX6c). Off on the render-gate page and the 3D drape (their pixels
   *  stay as before); the plan views set it. */
  labelsLast = false;
  /** Animated flow layers (P6 legibility fix); off by default (render-gate page untouched). */
  movement: MovementOverlay = EMPTY_MOVEMENT;
  /** Cursor on the canvas (CSS px), for pin clusters that fan out and hover texts; null = not over the canvas. */
  hover: [number, number] | null = null;
  /** Pin clusters fanned out by a click (R2F1), until the next click. */
  expanded = new Set<string>();
  /** Hover / click hits of the last paint (pins, clusters, door callouts, Q2 element circles). */
  hits: Hit[] = [];

  /** What the cursor is over: a pin (cluster), a door callout, else the room (name, tag, label hidden or not). */
  hoverText(x: number, y: number): string {
    const h = this.hits.find((k) => Math.hypot(k.x - x, k.y - y) <= k.r);
    if (h) return h.text;
    const room = this.roomAt(x, y);
    return room ? `${displayName(room)} · ${room.tag}${room.is_circulation ? ' (circulation)' : ''}` : '';
  }

  /** Room of this level under a canvas point. */
  roomAt(x: number, y: number) {
    const plan = this.plan ?? this.session?.plan, lvl = plan?.levels[this.level];
    if (!plan || !lvl) return undefined;
    const [wx, wy] = toWorld(this.view, x, y);
    return plan.rooms.find((r) => r.level === lvl.id && inPoly(r.polygon, wx, wy));
  }

  /** Popover of the room under a canvas point (R2F1): display name, area, peak occupancy over the run set and capacity. */
  roomInfo(x: number, y: number): RoomInfo | null {
    const room = this.roomAt(x, y);
    if (!room) return null;
    const c = this.design.model?.crowd.find((k) => k.room === room.id);
    const lines = [`${room.tag}${room.is_circulation ? ' (circulation)' : ''} · ${fmt(room.area_m2, 0)} m²`];
    if (c) lines.push(`peak occupancy ${fmtStat(c.peak, 'people', 1)}${c.capacity > 0 ? ` · capacity ${c.capacity}` : ''}`);
    else lines.push(`${room.capacity > 0 ? `capacity ${room.capacity} · ` : ''}peak occupancy when the run set finishes`);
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

  render() {
    const ctx = this.canvas.getContext('2d')!;
    const dpr = this.canvas.width / this.width;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, this.width, this.height);
    const plan = this.plan ?? this.session?.plan;
    if (!plan) return;
    const lvl = plan.levels[this.level];
    if (!lvl) return;
    const v = this.view, L = this.layers, s = this.session;
    const frame = s ? s.replay.frame() : new Float32Array(0);
    const t = frame.length ? frame[0] : 0;
    drawPlan(ctx, v, plan, lvl.id, L);

    // Field layer (one at a time, they would hide each other).
    this.legend = { field: L.field };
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
    drawWalls(ctx, v, plan, lvl.id, { ...L, labels: false });
    const hr = this.highlightRoom ? plan.rooms.find((r) => r.id === this.highlightRoom && r.level === lvl.id) : undefined;
    if (hr) {
      ctx.beginPath();
      hr.polygon.forEach((p, i) => { const [x, y] = [(p[0] - v.ox) * v.scale, (v.oy - p[1]) * v.scale]; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath(); ctx.lineWidth = 4; ctx.strokeStyle = '#2a78d6'; ctx.stroke();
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
    if (dm && D.q === 2) designHits.push(...drawCirculation(ctx, v, dm, lvl.id, perRun(dm.config), (ts) => clockOf(dm.config, ts)));
    if (dm && D.q === 3) drawAmenity(ctx, v, dm, lvl.id, D.amenityTag, walkScaleFor(walkValues(dm, 3, D.amenityTag), 3, D.relBins));
    if (dm && D.q === 4) this.legend.encMax = drawEncounters(ctx, v, dm, lvl.id, D.encKinds, D.encMax, !!D.showWc);
    if (this.movement.on) drawMovement(ctx, v, plan, this.level, this.movement);
    else { calloutRects.length = 0; calloutRooms.clear(); }
    // Room labels after the overlays (R2F10a): rooms carrying a pin or a door callout first; clear of callouts, desk
    // dots and pins. On the render-gate page nothing is drawn between the walls and here, so its pixels do not move.
    const labels = () => {
      const pinned = new Set(this.design.findings.filter((f) => f.pin && f.pin.level === lvl.id).map((f) => plan.rooms.find((r) => r.level === lvl.id && inPoly(r.polygon, f.pin!.point[0], f.pin!.point[1]))?.id));
      const pts: Pt[] = [];
      if (dm && (D.q === 1 || D.q === 3)) {
        const rows = D.q === 1 ? dm.static.core.rows : dm.static.amenity.find((a) => a.tag === D.amenityTag)?.rows ?? [];
        for (const r of rows) if (r.level === lvl.id) pts.push(toScreen(v, r.point[0], r.point[1]));
      }
      for (const f of D.findings) if (f.pin?.level === lvl.id) { const p = toScreen(v, f.pin.point[0], f.pin.point[1]); pts.push(p, pinHead(p[0], p[1])); }
      drawPlanLabels(ctx, v, plan, lvl.id, { priority: (id) => (pinned.has(id) ? 2 : calloutRooms.has(id) ? 1 : 0), avoid: [...calloutRects, ...designRects], avoidPts: pts, halo: this.scaleBar || this.labelsLast }); // no halo on the render-gate page (scaleBar off there): its pixels stay as before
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
    if (frame.length && L.actors) drawActors(ctx, v, frame, this.level, this.highlight, L.plainPeople ? { plain: true } : L.field !== 'none' ? { alpha: 0.4 } : {});
    // Labels last (R3-FIX6c): over people, trails and overlays, on a plate-colour halo; pins and callouts stay on top.
    if (L.labels && this.labelsLast) labels();
    this.hits = this.movement.on ? [...movementHits] : [];
    this.hits.push(...designHits);
    drawnClusters.length = 0;
    if (D.findings.length) this.hits.push(...drawPins(ctx, v, D.findings, lvl.id, D.selected, D.q, this.hover, this.expanded));
    this.legend.clusterHint = clusterHint(drawnClusters);
    // Q3 capacity callouts last, so no pin covers them (P6 review round 1, A6).
    if (dm && D.q === 3) drawAmenityCallouts(ctx, v, dm, lvl.id, D.amenityTag);
    if (this.scaleBar) drawScaleBar(ctx, v, this.width, this.height);
    this.drawn = frame;
  }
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
