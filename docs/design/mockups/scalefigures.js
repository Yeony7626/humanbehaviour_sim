// Original 3D scale figures for the axo diagram, generated from code (no third-party model). A posed skeleton
// gives the joint positions; the body, clothing and hair are lofted as smooth continuous surfaces around it, then
// drawn like architectural scale figures: white skin, flat grey clothing, dark hair, black outline (outline pass).
// Model space: metres, y up, facing +z, the figure's left at +x.

// Pose angles in degrees. Limbs: fwd = swing forward, out = away from the body, bend = knee (back) / elbow (forward).
// spine: lean forward; head: nod down, yaw: turn to the figure's left.
export const POSES = {
  stand: { arm: [[4, 6, 10], [2, 6, 8]], leg: [[0, 3, 0], [0, 2, 0]] },
  walkA: { spine: 3, arm: [[-18, 5, 12], [20, 5, 24]], leg: [[24, 2, 6], [-16, 2, 26]] },
  walkB: { spine: 3, arm: [[20, 5, 24], [-18, 5, 12]], leg: [[-16, 2, 26], [24, 2, 6]] },
  talk: { arm: [[4, 6, 8], [30, 12, 75]], leg: [[2, 4, 0], [-3, 3, 0]], yaw: 10, head: -4 },
  cup: { arm: [[3, 6, 8], [14, 8, 112]], leg: [[0, 2, 0], [5, 3, 3]], head: 6 },
  phone: { arm: [[4, 6, 10], [8, 18, 145]], leg: [[0, 3, 0], [3, 2, 2]], head: 8, yaw: -6 },
  sit: { seated: true, spine: -6, head: 8, arm: [[10, 8, 60], [8, 8, 64]], leg: [[88, 6, 90], [86, 5, 92]] },
  type: { seated: true, spine: 4, head: 14, arm: [[36, 6, 52], [36, 6, 52]], leg: [[88, 5, 86], [87, 5, 92]] },
};
export const SEATED = new Set(['sit', 'type']);

// Region codes in the mesh; the material maps them to greys.
const SKIN = 0, TOP = 1, BOTTOM = 2, SHOES = 3, HAIR = 4;
const D2R = Math.PI / 180;

export function figureKit(THREE, mergeGeometries) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---------- skeleton: joint positions for a pose and body ----------
  function skeleton(pose, b) {
    const P = POSES[pose], s = b.h;
    const root = new THREE.Object3D();
    const node = (parent, at, rx = 0, rz = 0, ry = 0) => { const n = new THREE.Object3D(); n.position.set(...at); n.rotation.set(rx, ry, rz, 'YZX'); parent.add(n); return n; };
    const mark = (parent, at) => node(parent, at);
    const pelvis = node(root, [0, P.seated ? 0.56 : 0.92 * s, 0]); // seated: thighs rest on a 0.45 m seat
    const spine = node(pelvis, [0, 0.03, 0], (P.spine ?? 0) * D2R);
    const neck = node(spine, [0, 0.53 * s, 0.005], (P.head ?? 0) * D2R, 0, (P.yaw ?? 0) * D2R);
    const J = {
      pelvis, spine, neck,
      crotch: mark(pelvis, [0, -0.085 * s, 0.005]), hips: mark(pelvis, [0, 0.0, 0]),
      waist: mark(spine, [0, 0.14 * s, 0]), chest: mark(spine, [0, 0.33 * s, 0.006]), shoulders: mark(spine, [0, 0.47 * s, 0]),
      neckBase: mark(spine, [0, 0.53 * s, 0.0]), chin: mark(neck, [0, 0.075 * s, 0.01]), head: mark(neck, [0, 0.165 * s, 0.012]),
    };
    for (const [i, sg] of [[0, 1], [1, -1]]) { // 0 = left (+x)
      const [af, ao, ae] = P.arm[i], [lf, lo, lk] = P.leg[i];
      const sh = node(spine, [sg * b.sw, 0.465 * s, -0.005], -af * D2R, sg * ao * D2R);
      const el = node(sh, [0, -0.29 * s, 0], -ae * D2R);
      const wr = mark(el, [0, -0.25 * s, 0]);
      const hand = mark(el, [0, -0.25 * s - 0.17, 0.0]);
      const hp = node(pelvis, [sg * b.hw * 0.5, -0.03, 0], -lf * D2R, sg * lo * D2R);
      const kn = node(hp, [0, -0.43 * s, 0], lk * D2R);
      const an = mark(kn, [0, -0.42 * s, 0]);
      Object.assign(J, { [`sh${i}`]: sh, [`el${i}`]: el, [`wr${i}`]: wr, [`hand${i}`]: hand, [`hip${i}`]: hp, [`kn${i}`]: kn, [`an${i}`]: an });
    }
    root.updateMatrixWorld(true);
    const p = (n) => n.getWorldPosition(V(0, 0, 0));
    const xAxis = (n) => V(1, 0, 0).applyQuaternion(n.getWorldQuaternion(new THREE.Quaternion()));
    return { J, p, xAxis, P };
  }

  // ---------- loft: a smooth tube through keys, each key with half-width rx, half-depth rz, region ----------
  // `side` gives the width direction per key (the bone's x axis), so sections stay oriented as limbs bend.
  function loft(keys, { seg = 6, radial = 18, n = 2.0, capA = true, capB = true } = {}) {
    const curve = new THREE.CatmullRomCurve3(keys.map((k) => k.p), false, 'centripetal');
    const N = (keys.length - 1) * seg, pos = [], reg = [], idx = [];
    const ring = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, span = Math.min(keys.length - 2, Math.floor(t * (keys.length - 1))), u = t * (keys.length - 1) - span;
      const a = keys[span], b = keys[span + 1], e = 0.5 - 0.5 * Math.cos(Math.PI * u);
      const c = curve.getPoint(t), T = curve.getTangent(t).normalize();
      const sideRef = a.side.clone().lerp(b.side, e);
      const S = sideRef.sub(T.clone().multiplyScalar(T.dot(sideRef))).normalize();
      const F = new THREE.Vector3().crossVectors(S, T).normalize();
      const rx = a.rx + (b.rx - a.rx) * e, rz = a.rz + (b.rz - a.rz) * e, fz = (a.fz ?? 0) + ((b.fz ?? 0) - (a.fz ?? 0)) * e;
      const region = u < 0.5 ? a.region : (b.regionIn ?? b.region);
      const r0 = pos.length / 3; ring.push(r0);
      for (let j = 0; j < radial; j++) {
        const th = (j / radial) * Math.PI * 2, co = Math.cos(th), si = Math.sin(th);
        const se = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2 / n); // superellipse: boxier for n > 2
        const x = rx * se(co), z = rz * se(si) + (si > 0 ? fz * si : 0);
        pos.push(c.x + S.x * x + F.x * z, c.y + S.y * x + F.y * z, c.z + S.z * x + F.z * z); reg.push(region);
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < radial; j++) {
      const a = ring[i] + j, b = ring[i] + ((j + 1) % radial), c = ring[i + 1] + j, d = ring[i + 1] + ((j + 1) % radial);
      idx.push(a, c, b, b, c, d);
    }
    const cap = (ri, k, flip) => {
      const ci = pos.length / 3, p = keys[k].p; pos.push(p.x, p.y, p.z); reg.push(keys[k].region);
      for (let j = 0; j < radial; j++) { const a = ring[ri] + j, b = ring[ri] + ((j + 1) % radial); flip ? idx.push(ci, b, a) : idx.push(ci, a, b); }
    };
    if (capA) cap(0, 0, false);
    if (capB) cap(N, keys.length - 1, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('region', new THREE.Float32BufferAttribute(reg, 1));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  // an ellipsoid in a node's frame, optionally reshaped per vertex (hair)
  function blob(node, center, r, region, shape, seg = [20, 14]) {
    const g = new THREE.SphereGeometry(1, seg[0], seg[1]);
    const a = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i);
      const k = shape ? shape(v.x, v.y, v.z) : 1;
      a.setXYZ(i, v.x * r[0] * (k.x ?? k), v.y * r[1] * (k.y ?? k), v.z * r[2] * (k.z ?? k));
    }
    g.translate(...center);
    node.updateMatrixWorld(true); g.applyMatrix4(node.matrixWorld);
    g.setAttribute('region', new THREE.Float32BufferAttribute(new Array(a.count).fill(region), 1));
    g.deleteAttribute('uv'); g.computeVertexNormals();
    return g;
  }

  // ---------- one person ----------
  function build(pose, b) {
    const { J, p, xAxis } = skeleton(pose, b), parts = [], s = b.h, f = b.female;
    const X = (n) => xAxis(n);
    const top = b.top, bot = b.bottom;
    const jacket = top === 'jacket';
    // torso: crotch to neck base
    const torsoHip = jacket ? TOP : BOTTOM;
    parts.push(loft([
      { p: p(J.crotch), rx: 0.11, rz: 0.09, region: torsoHip, side: X(J.pelvis) },
      { p: p(J.hips), rx: b.hw * 0.5 + 0.075, rz: 0.115 + (f ? 0.01 : 0), region: torsoHip, side: X(J.pelvis) },
      { p: p(J.waist), rx: b.waist, rz: 0.1, region: jacket ? TOP : TOP, regionIn: jacket ? TOP : BOTTOM, side: X(J.spine) },
      { p: p(J.chest), rx: b.chest, rz: f ? 0.12 : 0.115, fz: f ? 0.025 : 0, region: TOP, side: X(J.spine) },
      { p: p(J.shoulders), rx: b.sw + 0.025, rz: 0.1, region: TOP, side: X(J.spine) },
      { p: p(J.neckBase), rx: 0.06, rz: 0.055, region: top === 'tank' || top === 'tee' ? SKIN : TOP, side: X(J.spine) },
    ], { seg: 7, n: 2.4, radial: 22 }));
    // neck and head
    parts.push(loft([{ p: p(J.neckBase), rx: 0.05, rz: 0.05, region: SKIN, side: X(J.neck) }, { p: p(J.chin), rx: 0.046, rz: 0.048, region: SKIN, side: X(J.neck) }], { seg: 3, capA: false }));
    parts.push(blob(J.neck, [0, 0.165 * s, 0.012], [0.084, 0.108, 0.097], SKIN, (x, y, z) => (y < 0 ? 1 - 0.22 * -y : 1))); // narrower jaw
    parts.push(...hair(J, b, s));
    // arms and hands
    for (const i of [0, 1]) {
      const sleeve = top === 'tank' ? 0 : top === 'tee' ? 1 : 3; // how far down the arm the top goes
      const ks = [
        { p: p(J[`sh${i}`]).add(V(0, 0.01, 0)), rx: 0.05 + (jacket ? 0.008 : 0), rz: 0.052, region: sleeve > 0 ? TOP : SKIN, side: X(J[`sh${i}`]) },
        { p: p(J[`sh${i}`]).lerp(p(J[`el${i}`]), 0.45), rx: 0.046, rz: 0.046, region: sleeve > 1 ? TOP : SKIN, regionIn: sleeve > 0 ? TOP : SKIN, side: X(J[`sh${i}`]) },
        { p: p(J[`el${i}`]), rx: 0.04, rz: 0.04, region: sleeve > 1 ? TOP : SKIN, side: X(J[`el${i}`]) },
        { p: p(J[`wr${i}`]), rx: 0.033, rz: 0.03, region: sleeve > 2 ? TOP : SKIN, regionIn: sleeve > 2 ? TOP : SKIN, side: X(J[`el${i}`]) },
      ];
      parts.push(loft(ks, { seg: 5, radial: 14 }));
      const w = p(J[`wr${i}`]), h = p(J[`hand${i}`]);
      parts.push(loft([
        { p: w, rx: 0.03, rz: 0.018, region: SKIN, side: X(J[`el${i}`]) },
        { p: w.clone().lerp(h, 0.55), rx: 0.04, rz: 0.019, region: SKIN, side: X(J[`el${i}`]) },
        { p: h, rx: 0.026, rz: 0.014, region: SKIN, side: X(J[`el${i}`]) },
      ], { seg: 3, radial: 12 }));
    }
    // legs, skirt and shoes
    for (const i of [0, 1]) {
      const legReg = bot === 'skirt' ? SKIN : BOTTOM, shinReg = bot === 'shorts' || bot === 'skirt' ? SKIN : BOTTOM;
      const hp = p(J[`hip${i}`]), kn = p(J[`kn${i}`]), an = p(J[`an${i}`]);
      const flare = bot === 'trousers' ? 0.008 : 0;
      parts.push(loft([
        { p: hp.clone().add(V(0, 0.04, 0)), rx: 0.09, rz: 0.095, region: legReg, side: X(J[`hip${i}`]) },
        { p: hp.clone().lerp(kn, 0.4), rx: 0.078, rz: 0.08, region: legReg, side: X(J[`hip${i}`]) },
        { p: kn, rx: 0.058, rz: 0.06, region: bot === 'shorts' ? SKIN : legReg, side: X(J[`kn${i}`]) },
        { p: kn.clone().lerp(an, 0.35), rx: 0.056 + flare, rz: 0.062 + flare, region: shinReg, side: X(J[`kn${i}`]) },
        { p: an, rx: 0.042 + flare * 1.6, rz: 0.044 + flare * 1.6, region: shinReg, side: X(J[`kn${i}`]) },
      ], { seg: 5, radial: 16 }));
      // shoe: level with the floor, pointing where the figure faces
      const heel = an.clone().add(V(0, -0.045, -0.04)), toe = an.clone().add(V(0, -0.055, 0.16));
      parts.push(loft([
        { p: heel, rx: 0.038, rz: 0.03, region: SHOES, side: V(1, 0, 0) },
        { p: heel.clone().lerp(toe, 0.5), rx: 0.044, rz: 0.03, region: SHOES, side: V(1, 0, 0) },
        { p: toe, rx: 0.034, rz: 0.018, region: SHOES, side: V(1, 0, 0) },
      ], { seg: 3, radial: 12, n: 2.6 }));
    }
    if (bot === 'skirt' && !POSES[pose].seated) {
      const w = p(J.waist), hips = p(J.hips), kn = p(J.kn0).lerp(p(J.kn1), 0.5);
      parts.push(loft([
        { p: w, rx: b.waist + 0.005, rz: 0.102, region: BOTTOM, side: X(J.pelvis) },
        { p: hips, rx: b.hw * 0.5 + 0.085, rz: 0.13, region: BOTTOM, side: X(J.pelvis) },
        { p: kn.clone().add(V(0, 0.05, 0)), rx: b.hw * 0.5 + 0.11, rz: 0.15, region: BOTTOM, side: X(J.pelvis) },
      ], { seg: 5, radial: 22 }));
    }
    const g = mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x)));
    if (!POSES[pose].seated) { g.computeBoundingBox(); g.translate(0, -g.boundingBox.min.y, 0); }
    return g;
  }

  // Hair: a shell over the head; where there is no hair the shell sinks inside the head, so the outline stays clean.
  function hair(J, b, s) {
    const c = [0, 0.165 * s + 0.004, 0.006], R = [0.084 * 1.12, 0.108 * 1.08, 0.097 * 1.12];
    const line = (lowBack, front) => (x, y, z) => {
      const th = lowBack + (front - lowBack) * Math.min(1, Math.max(0, (z + 0.55) / 1.25));
      return y > th ? 1 : 0.8;
    };
    const out = [];
    const st = b.hair;
    if (st === 'short') out.push(blob(J.neck, c, R, HAIR, line(-0.45, 0.35)));
    if (st === 'buzz') out.push(blob(J.neck, c, [R[0] * 0.95, R[1] * 0.96, R[2] * 0.95], HAIR, line(-0.35, 0.45)));
    if (st === 'bob' || st === 'long') {
      out.push(blob(J.neck, c, R, HAIR, (x, y, z) => {
        const keep = y > (z > 0.35 ? 0.3 : st === 'long' ? -1 : -0.75);
        if (!keep) return 0.8;
        const flare = y < 0 ? 1 + 0.18 * -y : 1;
        return st === 'long' && z < 0.2 && y < 0 ? { x: flare, y: 1 + 1.4 * -y, z: flare } : flare;
      }));
    }
    if (st === 'curly') out.push(blob(J.neck, c, R.map((r) => r * 1.18), HAIR, (x, y, z) => {
      if (y < (z > 0.3 ? 0.28 : -0.6)) return 0.7;
      return 1 + 0.09 * Math.sin(11 * x) * Math.sin(11 * y + 1) * Math.sin(11 * z + 2);
    }, [36, 26]));
    if (st === 'bun') { out.push(blob(J.neck, c, R, HAIR, line(-0.5, 0.35))); out.push(blob(J.neck, [0, c[1] + 0.06, -0.085], [0.045, 0.045, 0.045], HAIR)); }
    if (st === 'pony') {
      out.push(blob(J.neck, c, R, HAIR, line(-0.5, 0.35)));
      J.neck.updateMatrixWorld(true);
      const m = J.neck.matrixWorld, q = (x, y, z) => V(x, y, z).applyMatrix4(m), side = V(1, 0, 0).applyQuaternion(J.neck.getWorldQuaternion(new THREE.Quaternion()));
      out.push(loft([
        { p: q(0, c[1] + 0.03, -0.1), rx: 0.025, rz: 0.025, region: HAIR, side },
        { p: q(0, c[1] - 0.06, -0.13), rx: 0.03, rz: 0.028, region: HAIR, side },
        { p: q(0, c[1] - 0.17, -0.11), rx: 0.012, rz: 0.012, region: HAIR, side },
      ], { seg: 4, radial: 10 }));
    }
    return out;
  }

  const cache = new Map();
  const geometry = (pose, b) => { const k = pose + JSON.stringify(b); if (!cache.has(k)) cache.set(k, build(pose, b)); return cache.get(k); };

  // A person for index i: body, clothes and hair vary deterministically.
  function variant(i) {
    const r = (k) => (((Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453) % 1) + 1) % 1;
    const female = r(1) < 0.5;
    const h = (female ? [0.93, 0.96, 0.99] : [0.99, 1.02, 1.05])[Math.floor(r(2) * 3)];
    const pick = (a, k) => a[Math.floor(r(k) * a.length)];
    return {
      female, h,
      sw: female ? 0.165 : 0.19, hw: female ? 0.2 : 0.175, waist: female ? 0.125 : 0.145, chest: female ? 0.155 : 0.17,
      top: pick(female ? ['shirt', 'tee', 'jacket', 'tank', 'shirt'] : ['shirt', 'tee', 'jacket', 'shirt'], 3),
      bottom: female ? pick(['trousers', 'skirt', 'trousers', 'skirt'], 4) : pick(['trousers', 'trousers', 'shorts'], 4),
      hair: female ? pick(['bob', 'long', 'bun', 'pony', 'curly'], 5) : pick(['short', 'short', 'buzz', 'curly'], 5),
      tone: Math.floor(r(6) * 4),
    };
  }

  // Greys per tone: top, bottom, shoes, hair (perceptual); skin is white.
  const TONES = [[0.82, 0.56, 0.42, 0.44], [0.62, 0.86, 0.46, 0.38], [0.92, 0.66, 0.44, 0.5], [0.52, 0.74, 0.42, 0.4]]; // one value below the linework
  const mats = TONES.map((t) => {
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTone = { value: new THREE.Vector4(...t) };
      sh.vertexShader = 'attribute float region;\nvarying float vRegion;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRegion = region;');
      sh.fragmentShader = 'uniform vec4 uTone;\nvarying float vRegion;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
        float r = floor(vRegion + 0.5);
        float g = r < 0.5 ? 1.0 : r < 1.5 ? uTone.x : r < 2.5 ? uTone.y : r < 3.5 ? uTone.z : uTone.w;
        diffuseColor.rgb = pow(vec3(g), vec3(2.2));`);
    };
    m.customProgramCacheKey = () => 'fig' + t.join();
    return m;
  });

  // place a person: at (x, y) in the z-up plan, facing world angle a (radians, 0 = east)
  function make(pose, i) {
    const b = variant(i), { tone, ...body } = b;
    const mesh = new THREE.Mesh(geometry(pose, body), mats[tone]);
    mesh.rotation.x = Math.PI / 2; // y-up model into the z-up plan; model +z forward becomes -y
    const root = new THREE.Group(); root.add(mesh);
    return { root, place(x, y, a) { root.position.set(x, y, 0); root.rotation.z = a + Math.PI / 2; return this; } };
  }
  return { make, variant, POSES };
}
