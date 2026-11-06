// Merged static geometry of one level (3D view): every prism of one material goes into one non-indexed BufferGeometry,
// so a level costs a fixed handful of draw calls however many desks it has. Coordinates: plan metres, z-up, z relative
// to the level floor (the level group carries the elevation).
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import type { Pt } from '@behavior-sim/sim-core';
import { CEILING_M, SLAB_T_M, WALL_T_M, type LevelModel } from './model';

export type MeshKey = 'slab' | 'wall' | 'glass' | 'furniture' | 'structure' | 'core' | 'context';

class Acc {
  pos: number[] = []; nrm: number[] = [];
  private tri(a: number[], b: number[], c: number[], n: number[]) { this.pos.push(...a, ...b, ...c); this.nrm.push(...n, ...n, ...n); }
  /** Vertical prism over a simple polygon from z0 to z1 (caps + sides, outward normals). */
  prism(poly: Pt[], z0: number, z1: number) {
    let p = poly;
    if (p.length > 3 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p = p.slice(0, -1);
    if (p.length < 3 || !(z1 > z0)) return;
    if (ShapeUtils.isClockWise(p.map(([x, y]) => new Vector2(x, y)))) p = [...p].reverse();
    const faces = ShapeUtils.triangulateShape(p.map(([x, y]) => new Vector2(x, y)), []);
    for (const [i, j, k] of faces) {
      this.tri([p[i][0], p[i][1], z1], [p[j][0], p[j][1], z1], [p[k][0], p[k][1], z1], [0, 0, 1]);
      this.tri([p[i][0], p[i][1], z0], [p[k][0], p[k][1], z0], [p[j][0], p[j][1], z0], [0, 0, -1]);
    }
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey);
      if (l < 1e-9) continue;
      const n = [ey / l, -ex / l, 0]; // CCW polygon: outward normal is the right-hand side
      this.tri([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], n);
      this.tri([a[0], a[1], z0], [b[0], b[1], z1], [a[0], a[1], z1], n);
    }
  }
  /** Straight wall of thickness t centred on a → b. */
  wall(a: Pt, b: Pt, t: number, z0: number, z1: number) {
    const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey);
    if (l < 1e-6) return;
    const nx = (-ey / l) * (t / 2), ny = (ex / l) * (t / 2);
    this.prism([[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]], z0, z1);
  }
  geometry(): BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nrm, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** One geometry per material that has content (≤ 6 per level). */
export function buildLevelMeshes(m: LevelModel): { key: MeshKey; geometry: BufferGeometry }[] {
  const acc: Record<MeshKey, Acc> = { slab: new Acc(), wall: new Acc(), glass: new Acc(), furniture: new Acc(), structure: new Acc(), core: new Acc(), context: new Acc() };
  for (const r of m.rooms) acc.slab.prism(r.polygon, -SLAB_T_M, -0.01);
  // Residential (not simulated), spec §11.8 W11: slab under the hatched drape and light grey walls on the outlines.
  for (const r of m.context ?? []) {
    acc.slab.prism(r.polygon, -SLAB_T_M, -0.01);
    r.polygon.forEach((a, k) => acc.context.wall(a, r.polygon[(k + 1) % r.polygon.length], WALL_T_M, 0, CEILING_M));
  }
  for (const w of m.walls) (w.glass ? acc.glass : acc.wall).wall(w.a, w.b, w.glass ? WALL_T_M / 2 : WALL_T_M, 0, w.top ?? CEILING_M);
  for (const f of m.furniture) {
    const target=f.kind === 'glass' ? acc.glass : f.kind === 'structure' ? acc.structure : acc.furniture;
    // The supplied tabletop footprint and height remain exact; legs are drawing details only.
    const table=/desk|bench|table|pod|workstation/i.test(f.id) && f.z0===0 && f.z1<=1.1 && f.polygon.length===4;
    if(!table){target.prism(f.polygon,f.z0,f.z1);continue;}
    target.prism(f.polygon,Math.max(0,f.z1-.06),f.z1);
    const cx=f.polygon.reduce((s,p)=>s+p[0],0)/4,cy=f.polygon.reduce((s,p)=>s+p[1],0)/4;
    for(const p of f.polygon){
      const x=p[0]+(cx-p[0])*.12,y=p[1]+(cy-p[1])*.12,r=.025;
      target.prism([[x-r,y-r],[x+r,y-r],[x+r,y+r],[x-r,y+r]],0,f.z1-.06);
    }
  }
  for (const c of m.cores) acc.core.prism(c.polygon, c.z0, c.z1);
  const out: { key: MeshKey; geometry: BufferGeometry }[] = [];
  for (const key of Object.keys(acc) as MeshKey[]) { const g = acc[key].geometry(); if (g) out.push({ key, geometry: g }); }
  return out;
}

/** Floor of the level: room polygons with UVs mapping the level box onto the overlay texture (u → +x, v → +y). */
export function floorGeometry(m: LevelModel, box: { x0: number; y0: number; x1: number; y1: number }): BufferGeometry | null {
  const pos: number[] = [], uv: number[] = [], nrm: number[] = [];
  const W = box.x1 - box.x0 || 1, H = box.y1 - box.y0 || 1;
  for (const r of [...m.rooms, ...(m.context ?? [])]) {
    let p = r.polygon;
    if (p.length < 3) continue;
    if (ShapeUtils.isClockWise(p.map(([x, y]) => new Vector2(x, y)))) p = [...p].reverse();
    for (const tri of ShapeUtils.triangulateShape(p.map(([x, y]) => new Vector2(x, y)), [])) for (const i of tri) {
      pos.push(p[i][0], p[i][1], 0); nrm.push(0, 0, 1); uv.push((p[i][0] - box.x0) / W, (p[i][1] - box.y0) / H);
    }
  }
  if (!pos.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}
