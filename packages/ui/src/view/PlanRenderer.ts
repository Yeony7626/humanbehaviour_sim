// Plan canvas renderer (Canvas 2D): draws one level of the plan, the data layers and the actor layer for the frame at
// the replay playhead. Synchronous `render()`, so the test hook can paint and resolve on the next animation frame.
// Layer order, bottom → top: rooms · heatmap | flow | LOS | VGA · walls and doors · encounters · door counts · queues ·
// headings · actors.
import { resolveConfig, type Plan } from '@behavior-sim/sim-core';
import type { RunSession } from '../app/session';
import { snapshotAt } from '../app/session';
import type { EventRecord } from '@behavior-sim/sim-core';
import { drawActors, drawHeadings } from '../layers/actors';
import { drawLos, drawQueues } from '../layers/congestion';
import { doorCrossings, drawDoorCounts, drawFlow } from '../layers/flow';
import { cellMask, type CellGrid } from '../layers/grid';
import { accWindow, drawHeatmap, type AccWindow, type ScaleInfo } from '../layers/heatmap';
import { drawEncounterSpots, drawGroups, drawLivePairs, encountersIn } from '../layers/interaction';
import { drawPlan, drawWalls } from '../layers/plan';
import { drawVga, type VgaResult } from '../layers/syntaxOverlay';
import { drawAmenity, drawAmenityCallouts, drawCirculation, drawCore, drawEncounters, drawPins, drawScaleBar, resetLabels, type Hit } from '../layers/design';
import type { DesignModel, Question } from '../app/design/model';
import { clockOf, perRun, type Finding } from '../app/design/findings';
import { PLAN } from './theme';
import { drawMovement, drawPresence, drawTrailsLayer, EMPTY_MOVEMENT, movementHits, type MovementOverlay } from '../layers/movement';
import { toWorld, type View } from './transform';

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
}

/** Design-question overlay (P6 rework): whole-run evidence of one question over N seeds, plus finding pins. */
export interface DesignOverlay {
  q: Question | null;
  model: DesignModel | null;
  findings: readonly Finding[];
  selected: string | null;
  amenityTag: string;
  encKinds: 'pc' | 'co';
  /** Shared colour-scale top for the encounter squares (A ∪ B in a comparison); undefined = own max. */
  encMax?: number;
}

export const DEFAULT_LAYERS: LayerState = {
  field: 'dwell', window: 'run', doorCounts: false, queues: true, encounters: false, livePairs: true,
  actors: true, headings: true, labels: true, targets: true, smooth: false,
};
/** Render-gate page: plan and actors only, nothing that could sit under an actor mark and change between screenshots. */
export const TEST_LAYERS: LayerState = {
  field: 'none', window: 'run', doorCounts: false, queues: false, encounters: false, livePairs: false,
  actors: true, headings: false, labels: true, targets: true, smooth: false,
};

export interface Legend { field: FieldLayer; scale?: ScaleInfo; los?: Record<string, number>; vga?: { min: number; max: number }; window?: [number, number]; encMax?: number }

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
  /** Animated flow layers (P6 legibility fix); off by default (render-gate page untouched). */
  movement: MovementOverlay = EMPTY_MOVEMENT;
  /** Cursor on the canvas (CSS px), for pin clusters that fan out and hover texts; null = not over the canvas. */
  hover: [number, number] | null = null;
  /** Hover hits of the last paint (pins, door callouts). */
  hits: Hit[] = [];

  /** What the cursor is over: a pin (cluster), a door callout, else the room (name, tag, label hidden or not). */
  hoverText(x: number, y: number): string {
    const h = this.hits.find((k) => Math.hypot(k.x - x, k.y - y) <= k.r);
    if (h) return h.text;
    const plan = this.plan ?? this.session?.plan, lvl = plan?.levels[this.level];
    if (!plan || !lvl) return '';
    const [wx, wy] = toWorld(this.view, x, y);
    const room = plan.rooms.find((r) => r.level === lvl.id && inPoly(r.polygon, wx, wy));
    return room ? `${room.label ?? room.id} · ${room.tag}${room.is_circulation ? ' (circulation)' : ''} · ${room.id}` : '';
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
        else this.legend.scale = drawHeatmap(ctx, v, g, w, L.field, m, key, L.smooth);
      }
    }
    if (s && g && L.field === 'los' && frame.length) this.legend.los = drawLos(ctx, v, g, this.mask(plan, lvl.id, g), frame, this.level, s.resolved ?? resolveConfig(s.config));
    if (L.field === 'vga') { const r = this.vga.get(lvl.id); if (r) this.legend.vga = drawVga(ctx, v, r); }

    if (this.movement.on && this.movement.show.heat) drawPresence(ctx, v, lvl.id, this.movement);
    // Room labels: rooms that carry a finding pin are placed first (P6 review round 1, V5).
    const pinned = new Set(this.design.findings.filter((f) => f.pin && f.pin.level === lvl.id).map((f) => plan.rooms.find((r) => r.level === lvl.id && inPoly(r.polygon, f.pin!.point[0], f.pin!.point[1]))?.id));
    drawWalls(ctx, v, plan, lvl.id, { ...L, labelPriority: (id) => (pinned.has(id) ? 1 : 0) });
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
    if (dm && D.q === 1) drawCore(ctx, v, dm, lvl.id);
    if (dm && D.q === 2) drawCirculation(ctx, v, dm, lvl.id, perRun(dm.config), (ts) => clockOf(dm.config, ts));
    if (dm && D.q === 3) drawAmenity(ctx, v, dm, lvl.id, D.amenityTag);
    if (dm && D.q === 4) this.legend.encMax = drawEncounters(ctx, v, dm, lvl.id, D.encKinds, D.encMax);
    if (this.movement.on) drawMovement(ctx, v, plan, this.level, this.movement);
    if (s && L.queues) drawQueues(ctx, v, plan, lvl.id, queuesAt(s.events, t));
    if (s && frame.length && L.livePairs) {
      drawLivePairs(ctx, v, frame, this.level, encountersIn(s.events, lvl.id, t, t), t);
      drawGroups(ctx, v, frame, this.level, snapshotAt(s.snapshots, t), t);
    }
    if (s?.trajectories && frame.length && L.trails && !this.movement.on) drawTrailsLayer(ctx, v, s.trajectories, this.level, t);
    if (frame.length && L.headings) drawHeadings(ctx, v, frame, this.level);
    if (frame.length && L.actors) drawActors(ctx, v, frame, this.level, this.highlight);
    this.hits = this.movement.on ? [...movementHits] : [];
    if (D.findings.length) this.hits.push(...drawPins(ctx, v, D.findings, lvl.id, D.selected, D.q, this.hover));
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
