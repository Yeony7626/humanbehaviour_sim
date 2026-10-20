// three.js scene of the plan (3D view): per level a group at its elevation with the draped floor, slab, walls, glass,
// furniture, structure, core blocks and chairs; one people layer for all levels; a true-scale scale bar, the plan "+y"
// arrow and level labels. Plan frame kept as is: metres, x / y in plan, z up (no axis swap anywhere).
import {
  AmbientLight, BoxGeometry, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, EdgesGeometry, Group,
  HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Object3D, Scene, Shape, ShapeGeometry, SRGBColorSpace, Sprite, SpriteMaterial, Box3, Vector3,
} from 'three';
import type { RunSession } from '../app/session';
import { CEILING_M, CHAIR_M, buildLevelModel, type LevelModel } from './model';
import { buildLevelMeshes, floorGeometry, type MeshKey } from './geometry';
import { FloorDrape } from './floorTexture';
import { People } from './people';
import { FlowPlane } from './flowOverlay';
import { INK, PLAN } from '../view/theme';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

function materials(): Record<MeshKey, Material> {
  return {
    slab: new MeshLambertMaterial({ color: 0xcfccc4 }),
    wall: new MeshLambertMaterial({ color: 0xeceae4 }),
    glass: new MeshLambertMaterial({ color: 0x9ec5f4, transparent: true, opacity: 0.32, depthWrite: false, side: DoubleSide }),
    furniture: new MeshLambertMaterial({ color: 0xb8b2a4 }),
    structure: new MeshLambertMaterial({ color: 0x8a877f }),
    core: new MeshLambertMaterial({ color: 0x7d7a72, transparent: true, opacity: 0.5, depthWrite: false }),
  };
}

/** Text sprite `h` metres tall (world units, so it scales with the plan in either projection). */
export function textSprite(lines: string[], h: number, colour = INK.primary, depthTest = false): Sprite {
  const px = 48, pad = 12, c = document.createElement('canvas'), ctx = c.getContext('2d')!;
  ctx.font = `600 ${px}px ${FONT}`;
  const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 2 * pad;
  c.width = w; c.height = lines.length * (px + 8) + 2 * pad;
  ctx.fillStyle = 'rgba(252,252,251,0.88)'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = `600 ${px}px ${FONT}`; ctx.fillStyle = colour; ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, pad, pad + i * (px + 8)));
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
  const s = new Sprite(new SpriteMaterial({ map: t, depthTest, transparent: true }));
  const hh = h * lines.length;
  s.scale.set((hh * c.width) / c.height, hh, 1);
  s.renderOrder = 10;
  // The base scale and line count: View3D keeps every annotation at ≥ 11 screen px a line (R3-FIX6e).
  s.userData.lines = lines.length; s.userData.base = [s.scale.x, s.scale.y];
  return s;
}

export interface Level3D { index: number; model: LevelModel; group: Group; drape: FloorDrape; flow: FlowPlane; /** Wall, glass and core meshes (and their edges): cut to CUT_M in the cutaway. */ tall: Object3D[] }

/** Cutaway wall height [m] on the Flow and question tabs (R2F9c) and the furniture opacity there. */
export const CUT_M = 1.1, CUT_FURNITURE_OPACITY = 0.28;

export class Plan3D {
  readonly scene = new Scene();
  readonly levels: Level3D[] = [];
  people: People | null = null;
  private mats = materials();
  private chairMat = new MeshLambertMaterial({ color: 0x6f6b62 });
  private furnEdge = new LineBasicMaterial({ color: PLAN.wall });
  cutaway = false;
  private markers = new Group();
  private disposables: { dispose(): void }[] = [];
  private session: RunSession;

  constructor(session: RunSession, anisotropy: number) {
    this.session = session;
    this.scene.background = new Color(PLAN.background);
    this.scene.add(new HemisphereLight(0xffffff, 0xd8d4ca, 1.9), new AmbientLight(0xffffff, 0.6));
    const sun = new DirectionalLight(0xffffff, 1.3); sun.position.set(-0.6, -1, 1.6); this.scene.add(sun);
    const plan = session.plan;
    const edgeMat = new LineBasicMaterial({ color: PLAN.wall });
    const chairGeom = new BoxGeometry(CHAIR_M, CHAIR_M, CHAIR_M).translate(0, 0, CHAIR_M / 2);
    const chairMat = this.chairMat;
    this.disposables.push(edgeMat, chairGeom, chairMat, this.furnEdge, ...Object.values(this.mats));
    plan.levels.forEach((_, i) => {
      const model = buildLevelModel(plan, session.rawPlan, i);
      const group = new Group(); group.position.z = model.z; group.name = model.id;
      const drape = new FloorDrape(session, i, model.bbox, anisotropy);
      const tall: Object3D[] = [];
      const fg = floorGeometry(model, drape.box);
      if (fg) {
        const fm = new MeshBasicMaterial({ map: drape.texture }); // unlit: the drape keeps the 2D colours; slab top sits 1 cm below
        group.add(new Mesh(fg, fm)); this.disposables.push(fg, fm);
      }
      for (const { key, geometry } of buildLevelMeshes(model)) {
        const mesh = new Mesh(geometry, this.mats[key]); mesh.name = `${model.id}:${key}`;
        group.add(mesh); this.disposables.push(geometry);
        if (key === 'wall' || key === 'glass' || key === 'core') tall.push(mesh);
        if (key === 'wall' || key === 'core' || key === 'furniture' || key === 'structure') {
          const eg = new EdgesGeometry(geometry, 30);
          const lines = new LineSegments(eg, key === 'furniture' ? this.furnEdge : edgeMat); lines.renderOrder = 1;
          group.add(lines); this.disposables.push(eg);
          if (key !== 'furniture' && key !== 'structure') tall.push(lines);
        }
      }
      if (model.chairs.length) {
        const chairs = new InstancedMesh(chairGeom, chairMat, model.chairs.length);
        const m = new Matrix4();
        model.chairs.forEach((p, k) => chairs.setMatrixAt(k, m.makeTranslation(p[0], p[1], 0)));
        chairs.name = `${model.id}:chairs`;
        group.add(chairs); this.disposables.push(chairs);
      }
      const label = textSprite([`${model.id}${model.name !== model.id ? ` · ${model.name}` : ''}`, `floor +${model.z.toFixed(2)} m · ${model.ftf.toFixed(2)} m floor to floor`], Math.min(1.5, Math.max(0.5, Math.max(model.bbox.x1 - model.bbox.x0, model.bbox.y1 - model.bbox.y0) / 45)), INK.primary, true); // hidden behind upper floors like the plan it names
      label.center.set(0, 0); label.position.set(model.bbox.x0, model.bbox.y1 + 0.8, CEILING_M + 0.3); // above this level's walls, under the next slab
      group.add(label); this.disposables.push(label.material.map!, label.material);
      const flow = new FlowPlane(drape.box); group.add(flow.mesh);
      this.scene.add(group);
      this.levels.push({ index: i, model, group, drape, flow, tall });
    });
    this.scene.add(this.markers);
  }

  /** Cutaway (R2F9c): walls, glass and cores cut at CUT_M, furniture and chairs at CUT_FURNITURE_OPACITY, so the
   *  evidence on the floor reads from above. */
  setCutaway(on: boolean) {
    this.cutaway = on;
    for (const l of this.levels) for (const o of l.tall) o.scale.z = on ? CUT_M / CEILING_M : 1;
    for (const m of [this.mats.furniture, this.chairMat, this.furnEdge] as Material[]) { m.transparent = on; m.opacity = on ? CUT_FURNITURE_OPACITY : 1; m.depthWrite = !on; m.needsUpdate = true; }
  }

  /** Show only these level indices; markers move to the lowest shown level. */
  show(indices: number[]) {
    for (const l of this.levels) l.group.visible = indices.includes(l.index);
    this.buildMarkers(indices);
  }

  /** Floor elevation by level index for the shown levels (undefined = hidden). */
  shownZ(): (number | undefined)[] { return this.levels.map((l) => (l.group.visible ? l.model.z : undefined)); }

  bounds(): Box3 {
    const b = new Box3();
    for (const l of this.levels) if (l.group.visible) {
      const { x0, y0, x1, y1 } = l.model.bbox;
      b.expandByPoint(new Vector3(x0, y0, l.model.z)); b.expandByPoint(new Vector3(x1, y1, l.model.z + l.model.ftf));
    }
    if (b.isEmpty()) b.set(new Vector3(0, 0, 0), new Vector3(1, 1, 1));
    else b.min.y -= 3.5; // room for the scale bar and +y arrow south of the plate
    return b;
  }

  /** People at the replay frame; created on first use with the run's actor capacity. */
  updatePeople(frame: ArrayLike<number>, visible: boolean, colourOf?: (id: number, state: number) => Color) {
    const n = Math.floor((frame.length - 2) / 6);
    if (!this.people || this.people.mesh.instanceMatrix.count < n) {
      if (this.people) { this.scene.remove(this.people.mesh); this.people.dispose(); }
      this.people = new People(Math.max(n, this.session.ready?.max_actors ?? 0, 1));
      this.scene.add(this.people.mesh);
    }
    this.people.mesh.visible = visible;
    if (visible) this.people.update(frame, this.shownZ(), colourOf);
  }

  /** Scale bar (round length ≈ 1/5 of the plate width, alternating 1/5 ticks) and the plan "+y" arrow south of the plate. */
  private buildMarkers(indices: number[]) {
    for (const c of [...this.markers.children]) { this.markers.remove(c); disposeTree(c); }
    const shown = this.levels.filter((l) => indices.includes(l.index));
    if (!shown.length) return;
    const low = shown.reduce((a, b) => (b.model.z < a.model.z ? b : a));
    const x0 = Math.min(...shown.map((l) => l.model.bbox.x0)), x1 = Math.max(...shown.map((l) => l.model.bbox.x1));
    const y0 = Math.min(...shown.map((l) => l.model.bbox.y0));
    const steps = [1, 2, 5, 10, 20, 50, 100], target = (x1 - x0) / 5, L = steps.reduce((b, s) => (s <= target ? s : b), 1);
    const z = low.model.z + 0.02, y = y0 - 2.2, w = Math.max(0.2, L / 40);
    const black = new MeshBasicMaterial({ color: INK.primary }), white = new MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 5; i++) {
      const seg = new Mesh(new BoxGeometry(L / 5, w, 0.04), i % 2 ? white : black);
      seg.position.set(x0 + (i + 0.5) * (L / 5), y, z); this.markers.add(seg);
    }
    const frame = new LineSegments(new EdgesGeometry(new BoxGeometry(L, w, 0.04)), new LineBasicMaterial({ color: INK.primary }));
    frame.position.set(x0 + L / 2, y, z); this.markers.add(frame);
    const lab = textSprite([`${L} m (true scale)`], Math.max(0.6, L / 8)); lab.center.set(0, 0.5); lab.position.set(x0 + L + 0.6, y, z + 0.05); this.markers.add(lab);
    // +y arrow (plan frame, spec §1.1; north is not part of contract 1).
    const al = Math.max(2, L / 3), ax = x0 + L + Math.max(6, L * 0.9), sh = new Shape();
    sh.moveTo(-al * 0.06, -al / 2); sh.lineTo(al * 0.06, -al / 2); sh.lineTo(al * 0.06, al * 0.2); sh.lineTo(al * 0.2, al * 0.2);
    sh.lineTo(0, al / 2); sh.lineTo(-al * 0.2, al * 0.2); sh.lineTo(-al * 0.06, al * 0.2); sh.closePath();
    const arrow = new Mesh(new ShapeGeometry(sh), black); arrow.position.set(ax, y, z); this.markers.add(arrow);
    const yl = textSprite(['plan +y (true north not set)'], Math.max(0.6, L / 8)); yl.center.set(0, 0.5); yl.position.set(ax + al * 0.3, y + al * 0.3, z + 0.05); this.markers.add(yl);
  }

  dispose() {
    for (const c of [...this.markers.children]) disposeTree(c);
    for (const l of this.levels) { l.drape.dispose(); l.flow.dispose(); }
    for (const d of this.disposables) d.dispose();
    this.people?.dispose();
  }
}

function disposeTree(o: Object3D) {
  o.traverse((x) => {
    const m = x as Mesh;
    if (m.geometry instanceof BufferGeometry) m.geometry.dispose();
    const mat = m.material as Material | Material[] | undefined;
    for (const mm of Array.isArray(mat) ? mat : mat ? [mat] : []) { (mm as SpriteMaterial).map?.dispose(); mm.dispose(); }
  });
}
