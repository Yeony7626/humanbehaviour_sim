// Rigged 3D people drawn like architectural scale figures. Mockup only: the body is three.js's example character
// "Michelle" (a Mixamo rig), loaded at runtime from the three.js repo. Poses are set on her own skeleton, so no
// motion is retargeted between rigs. A licensed people set (several bodies, native clips) replaces this before
// anything goes into packages/ui.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const SRC = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/models/gltf/Michelle.glb';

// Model space: y up, facing +z, the figure's left at +x; the rest pose is a T-pose.
// Each step rotates one bone about a model-space axis, in degrees, applied in order (parents first).
// x: legs/arms hanging down swing forward with negative angles; knees bend with positive; spine/head lean forward
// with positive. z: from the T, the left arm comes down with negative, the right with positive.
const ARMS_DOWN = [['LeftArm', 'z', -76], ['RightArm', 'z', 76]];
export const POSES = {
  stand: [...ARMS_DOWN, ['LeftArm', 'x', -4], ['RightArm', 'x', 2], ['LeftForeArm', 'x', -10], ['RightForeArm', 'x', -6], ['LeftUpLeg', 'z', 3], ['RightUpLeg', 'z', -2]],
  walkA: [['Spine', 'x', 3], ...ARMS_DOWN, ['LeftArm', 'x', 18], ['RightArm', 'x', -20], ['LeftForeArm', 'x', -12], ['RightForeArm', 'x', -24],
    ['LeftUpLeg', 'x', -24], ['LeftLeg', 'x', 6], ['RightUpLeg', 'x', 16], ['RightLeg', 'x', 26], ['RightFoot', 'x', -12]],
  walkB: [['Spine', 'x', 3], ...ARMS_DOWN, ['LeftArm', 'x', -20], ['RightArm', 'x', 18], ['LeftForeArm', 'x', -24], ['RightForeArm', 'x', -12],
    ['RightUpLeg', 'x', -24], ['RightLeg', 'x', 6], ['LeftUpLeg', 'x', 16], ['LeftLeg', 'x', 26], ['LeftFoot', 'x', -12]],
  talk: [...ARMS_DOWN, ['LeftArm', 'x', -4], ['LeftForeArm', 'x', -8], ['RightArm', 'x', -28], ['RightArm', 'z', 8], ['RightForeArm', 'x', -72], ['Head', 'y', 8], ['RightUpLeg', 'z', -4]],
  cup: [...ARMS_DOWN, ['LeftArm', 'x', -2], ['LeftForeArm', 'x', -8], ['RightArm', 'x', -14], ['RightForeArm', 'x', -108], ['Head', 'x', 6], ['LeftUpLeg', 'x', -4]],
  sit: [['Spine', 'x', -6], ...ARMS_DOWN, ['LeftArm', 'x', -10], ['RightArm', 'x', -8], ['LeftForeArm', 'x', -62], ['RightForeArm', 'x', -58],
    ['LeftUpLeg', 'x', -86], ['RightUpLeg', 'x', -88], ['LeftLeg', 'x', 88], ['RightLeg', 'x', 92], ['Head', 'x', 8]],
  type: [['Spine', 'x', 4], ...ARMS_DOWN, ['LeftArm', 'x', -38], ['RightArm', 'x', -38], ['LeftForeArm', 'x', -50], ['RightForeArm', 'x', -50],
    ['LeftUpLeg', 'x', -88], ['RightUpLeg', 'x', -86], ['LeftLeg', 'x', 92], ['RightLeg', 'x', 84], ['Head', 'x', 14]],
};
export const SEATED = new Set(['sit', 'type']);

// Greys per tone (top, trousers, shoes, hair), from the scale-figure sheets; skin stays white.
const TONES = [[0.72, 0.36, 0.24, 0.3], [0.48, 0.8, 0.3, 0.22], [0.9, 0.5, 0.28, 0.36], [0.3, 0.62, 0.24, 0.26]];

export async function loadPeople(THREE) {
  const body = await new GLTFLoader().loadAsync(SRC);
  const map = findMap(body.scene);
  const mats = TONES.map((t) => scaleFigureMaterial(THREE, map, t));
  const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  const qa = new THREE.Quaternion(), qp = new THREE.Quaternion(), qi = new THREE.Quaternion();

  function pose(inner, bones, steps) {
    inner.updateMatrixWorld(true);
    const rootInv = inner.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const [name, axis, deg] of steps) {
      const b = bones[name]; if (!b) continue;
      b.parent.getWorldQuaternion(qp).premultiply(rootInv);            // parent orientation in model space
      qa.setFromAxisAngle(AX[axis], (deg * Math.PI) / 180);
      qi.copy(qp).invert();
      b.quaternion.premultiply(qp).premultiply(qa).premultiply(qi);   // local = inv(P) * A * P * local
      b.updateMatrixWorld(true);
    }
  }

  function make(name, o = {}) {
    const tone = o.tone ?? 0, h = o.h ?? 1;
    const inner = SkeletonUtils.clone(body.scene);
    inner.traverse((m) => { if (m.isMesh) { m.material = mats[tone % mats.length]; m.frustumCulled = false; } });
    const bones = {}; inner.traverse((b) => { if (b.isBone) bones[b.name.replace('mixamorig', '')] = b; });
    pose(inner, bones, POSES[name]);
    inner.scale.multiplyScalar(h * (1.7 / 1.59)); // rest height 1.59 m head-top to floor; adults here 1.7 m
    const wrap = new THREE.Group(); wrap.add(inner); wrap.rotation.x = Math.PI / 2; // y-up model into the z-up plan
    const root = new THREE.Group(); root.add(wrap);
    const drop = SEATED.has(name) ? 0.5 * h : 0; // pelvis comes down from standing hip height onto a 0.45 m seat
    return {
      root,
      // at (x, y) facing world angle a (radians, 0 = east); the model's +z forward becomes -y, then turns onto a
      place(x, y, a) { root.position.set(x, y, -drop); root.rotation.z = a + Math.PI / 2; return this; },
      update() {},
    };
  }
  return { make };
}

function findMap(scene) { let map = null; scene.traverse((m) => { if (m.isMesh && m.material.map && !map) map = m.material.map; }); return map; }

// Flat fills like the scale-figure sheets, no lighting; the outline pass draws the line. Clothing is banded by
// height on the bind pose (top, trousers, shoes, in metres), skin stays white, hair is the texture's dark parts.
// The texture is sampled blurred (mip bias) so fabric detail does not speckle. Tones are perceptual greys.
function scaleFigureMaterial(THREE, map, tone) {
  const m = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTone = { value: new THREE.Vector4(...tone) };
    sh.vertexShader = 'varying vec3 vRest;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = position;');
    sh.fragmentShader = 'uniform vec4 uTone;\nvarying vec3 vRest;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
      vec3 c = texture2D(map, vMapUv, 2.0).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      bool skin = c.r > c.g * 1.08 && c.g > c.b && c.r > 0.12;
      float y = vRest.y, ax = abs(vRest.x), g;
      if (y > 1.43) g = l < 0.06 ? uTone.w : 1.0;          // head: hair or face
      else if (y > 0.93 || ax > 0.2) g = skin ? 1.0 : uTone.x; // top and sleeves
      else if (y > 0.09) g = uTone.y;                        // trousers
      else g = uTone.z;                                      // shoes
      diffuseColor.rgb = pow(vec3(g), vec3(2.2));`);
  };
  m.customProgramCacheKey = () => 'sf' + tone.join();
  return m;
}
