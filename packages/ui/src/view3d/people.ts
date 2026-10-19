// People in the 3D view: one instanced, point-symmetric capsule per active actor at its frame position (spec §3.1
// frame layout [x, y, level_index, speed, heading, state]), coloured by state as in 2D. Standing figure 1.7 m; seated
// actors (state 6) 1.3 m (A: seated eye-level body height). The capsule axis is the actor's position, so the drawn
// centre is the logged position, as for the 2D discs.
import { CapsuleGeometry, Color, InstancedMesh, Matrix4, MeshLambertMaterial } from 'three';
import { STATE_COLOUR } from '../view/theme';

export const FIGURE_H_M = 1.7;
export const SEATED_H_M = 1.3;
export const FIGURE_R_M = 0.22;

export class People {
  readonly mesh: InstancedMesh;
  private colours: Color[];
  private m = new Matrix4();

  constructor(maxActors: number) {
    const g = new CapsuleGeometry(FIGURE_R_M, FIGURE_H_M - 2 * FIGURE_R_M, 4, 12);
    g.rotateX(Math.PI / 2); // three's capsule runs along y; the scene is z-up
    g.translate(0, 0, FIGURE_H_M / 2); // base at z = 0
    this.mesh = new InstancedMesh(g, new MeshLambertMaterial({ color: 0xffffff }), Math.max(1, maxActors));
    this.mesh.frustumCulled = false;
    this.colours = STATE_COLOUR.map((c) => new Color(c));
    for (let i = 0; i < this.mesh.count; i++) this.mesh.setColorAt(i, this.colours[0]); // creates instanceColor
    this.mesh.count = 0;
  }

  /** Place the active actors of the shown levels; `z[levelIndex]` is the level floor elevation (undefined = hidden). */
  /** `colourOf` (flow view): colour per actor, overriding the state colour. */
  update(frame: ArrayLike<number>, z: (number | undefined)[], colourOf?: (id: number, state: number) => Color) {
    const n = Math.floor((frame.length - 2) / 6), cap = this.mesh.instanceMatrix.count;
    let k = 0;
    for (let id = 0; id < n && k < cap; id++) {
      const o = 2 + 6 * id, state = frame[o + 5];
      if (!(state > 0)) continue;
      const lz = z[frame[o + 2]];
      if (lz === undefined) continue;
      const s = state === 6 ? SEATED_H_M / FIGURE_H_M : 1;
      this.m.makeScale(1, 1, s).setPosition(frame[o], frame[o + 1], lz);
      this.mesh.setMatrixAt(k, this.m);
      this.mesh.setColorAt(k, colourOf?.(id, state) ?? this.colours[state] ?? this.colours[0]);
      k++;
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as MeshLambertMaterial).dispose(); this.mesh.dispose(); }
}
