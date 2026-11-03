// Full-body block figures at recorded frame positions (x / y plan coordinates, z up).
// Shirts retain the state / flow-purpose key. Skin and hair have no data meaning.
// Five instanced meshes cover every actor; draw calls do not grow per person.
import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STATE_COLOUR } from '../view/theme';

export const FIGURE_H_M = 1.7;
export const SEATED_H_M = 1.3;
export const FIGURE_R_M = 0.22;

type Block = [x: number, y: number, z: number, width: number, depth: number, height: number];

function blocks(parts: Block[], capacity: number, colour: number) {
  const pieces = parts.map(([x, y, z, w, d, h]) => new BoxGeometry(w, d, h).translate(x, y, z));
  const geometry = mergeGeometries(pieces); pieces.forEach((piece) => piece.dispose());
  const mesh = new InstancedMesh(geometry, new MeshLambertMaterial({ color: colour }), capacity);
  mesh.frustumCulled = false;
  return mesh;
}

export class People {
  readonly mesh: InstancedMesh;
  private readonly skin: InstancedMesh;
  private readonly hair: InstancedMesh;
  private readonly legs: [InstancedMesh, InstancedMesh];
  private readonly parts: InstancedMesh[];
  private readonly colours = STATE_COLOUR.map((colour) => new Color(colour));
  private readonly skins = [0xd7ac83, 0xa87050, 0xedc8a3, 0x83513b].map((colour) => new Color(colour));
  private readonly body = new Matrix4();
  private readonly limb = new Matrix4();
  private readonly turn = new Matrix4();
  private readonly scale = new Vector3(1, 1, 1);

  constructor(maxActors: number) {
    const capacity = Math.max(1, maxActors);
    this.mesh = blocks([
      [0, 0, 1.1, 0.38, 0.24, 0.5],
      [-0.25, 0, 1.16, 0.14, 0.17, 0.28], [0.25, 0, 1.16, 0.14, 0.17, 0.28],
    ], capacity, 0xffffff);
    this.skin = blocks([
      [0, 0, 1.4, 0.13, 0.13, 0.12], [0, 0.015, 1.55, 0.27, 0.25, 0.26],
      [-0.25, 0, 0.89, 0.11, 0.13, 0.28], [0.25, 0, 0.89, 0.11, 0.13, 0.28],
    ], capacity, 0xffffff);
    this.hair = blocks([
      [0, -0.015, 1.66, 0.29, 0.26, 0.08], [0, -0.12, 1.56, 0.28, 0.055, 0.2],
    ], capacity, 0x302e29);
    // Geometry is local to the hip so a replay-time stride rotates each full leg about its joint.
    const leg: Block[] = [[0, 0, -0.2, 0.16, 0.19, 0.4], [0, 0, -0.59, 0.14, 0.16, 0.38], [0, 0.045, -0.8, 0.17, 0.29, 0.1]];
    this.legs = [blocks(leg, capacity, 0x343b36), blocks(leg, capacity, 0x343b36)];
    this.parts = [this.mesh, this.skin, this.hair, ...this.legs];
    // The existing scene owns one root. Its visibility and lifecycle also control every body part.
    this.mesh.add(this.skin, this.hair, ...this.legs);
    for (let i = 0; i < capacity; i++) {
      this.mesh.setColorAt(i, this.colours[0]);
      this.skin.setColorAt(i, this.skins[0]);
    }
    for (const part of this.parts) part.count = 0;
  }

  /** z[levelIndex] is the floor elevation (undefined = hidden); flow can override each shirt's colour. */
  update(frame: ArrayLike<number>, z: (number | undefined)[], colourOf?: (id: number, state: number) => Color, rampPoint?: (id:number)=>[number,number,number]|null) {
    const n = Math.floor((frame.length - 2) / 6), cap = this.mesh.instanceMatrix.count;
    let k = 0;
    for (let id = 0; id < n && k < cap; id++) {
      const o = 2 + 6 * id, state = frame[o + 5];
      if (!(state > 0)) continue;
      const ramp = state===8 ? rampPoint?.(id) : null;
      const lz = ramp?.[2] ?? z[frame[o + 2]];
      if (lz === undefined) continue;
      const height = state === 6 ? SEATED_H_M / FIGURE_H_M : 1;
      // Local +y is forward. No illustrative motion changes the logged actor's x / y.
      this.body.makeRotationZ(frame[o + 4] - Math.PI / 2).scale(this.scale.set(1, 1, height)).setPosition(ramp?.[0] ?? frame[o], ramp?.[1] ?? frame[o + 1], lz);
      this.mesh.setMatrixAt(k, this.body); this.skin.setMatrixAt(k, this.body); this.hair.setMatrixAt(k, this.body);
      this.mesh.setColorAt(k, colourOf?.(id, state) ?? this.colours[state] ?? this.colours[0]);
      this.skin.setColorAt(k, this.skins[id % this.skins.length]);
      const walking = frame[o + 3] > 0.05 && (state === 1 || state === 2 || state === 5 || state === 8);
      const stride = walking ? Math.sin(frame[0] * 7 + id * 1.9) * Math.min(0.38, frame[o + 3] * 0.25) : 0;
      for (let side = 0; side < 2; side++) {
        const sign = side ? 1 : -1;
        this.limb.makeTranslation(sign * 0.105, 0, 0.85).multiply(this.turn.makeRotationX(sign * stride));
        this.legs[side].setMatrixAt(k, this.limb.premultiply(this.body));
      }
      k++;
    }
    for (const part of this.parts) {
      part.count = k; part.instanceMatrix.needsUpdate = true;
      if (part.instanceColor) part.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const part of this.parts) {
      part.geometry.dispose(); (part.material as MeshLambertMaterial).dispose(); part.dispose();
    }
  }
}
