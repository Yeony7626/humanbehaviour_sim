// First-person view of the gaze maps (spec §11.1 UI; owner 2026-10-20): the camera at a chosen person's eye (1.60 m
// standing / walking, 1.20 m seated), level (head pitch 0), along the frame heading (the azimuth centre the replay
// frame carries; the route lead point is not in frames, A), horizontal FOV 90° (mockup). Walls shaded by height bin
// (G, all viewers, look-s per m² per 100 person-h), the floor tinted by the floor heat, ceilings by theirs, furniture
// and structure from the 3D view model, full-body people at the Replay clock, the person's own gaze-kernel
// outline (± cut, μ_v ± 2σ_v in its current mode) and a small plan inset. Pick a person from the list or click the inset.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AmbientLight, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, Float32BufferAttribute,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, Scene, Shape, ShapeGeometry, Sprite, SpriteMaterial, SRGBColorSpace, WebGLRenderer,
} from 'three';
import { exposureRows, signWalls } from '../gaze/derive';
import { labelAnchor } from '../layers/plan';
import { openToBelow } from '../view/contextRegistry';
import { deskLabel, displayName } from '../app/names';
import { defaultGaze, gazeFaceSpan, type GazeLevel, type Plan } from '@behavior-sim/sim-core';
import type { RunSession } from '../app/session';
import { hhmm } from '../charts/core';
import { fmt } from '../charts/format';
import { drawPlan, drawWalls } from '../layers/plan';
import { faceNormal } from '../layers/gaze';
import { ceilingOf, facePerM2, floorPerM2, p98 } from '../gaze/derive';
import { GAZE_REF, INK, PLAN, RAMPS, rampAt, STATE_NAME } from '../view/theme';
import { fitView, levelBox, toScreen } from '../view/transform';
import { buildLevelModel } from './model';
import { buildLevelMeshes, floorGeometry } from './geometry';
import { People } from './people';

const HFOV = 90;
const K = defaultGaze();
/** The kernel of a frame state, as the gaze pass reads it (§2.7; walk shown for states 1–2, the seeking kernel is a window). */
const kernelOf = (state: number) => (state === 6 ? { name: 'seated look-up', ...K.seat, mu: K.seat.elev_deg } : state === 1 || state === 2 ? { name: 'walking', ...K.walk, mu: K.walk.elev_deg + K.head_pitch_deg } : { name: 'standing', ...K.stand, mu: K.stand.elev_deg + K.head_pitch_deg });

interface Person { id: number; x: number; y: number; heading: number; state: number }

function peopleAt(frame: ArrayLike<number>, level: number): Person[] {
  const out: Person[] = [];
  for (let i = 0, o = 2; o + 5 < frame.length; i++, o += 6) {
    const st = frame[o + 5];
    if (!(st > 0) || st === 4 || st === 5 || frame[o + 2] !== level || !Number.isFinite(frame[o])) continue;
    out.push({ id: i, x: frame[o], y: frame[o + 1], heading: frame[o + 4], state: st });
  }
  return out;
}

const col = (v: number, max: number) => { const c = rampAt(RAMPS.gaze, max > 0 ? Math.sqrt(Math.min(1, v / max)) : 0); return new Color(c[0] / 255, c[1] / 255, c[2] / 255); };

export default function FirstPerson({ session, plan, levels, height }: { session: RunSession; plan: Plan; levels: GazeLevel[]; height: number }) {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null), inset = useRef<HTMLCanvasElement>(null);
  const [t, setT] = useState(session.replay.time());
  useEffect(() => session.replay.onChange(() => setT(session.replay.time())), [session]);
  // The level: the user's pick, else the shown level with the most people walking at the Replay clock.
  const [lvPick, setLvPick] = useState<string | null>(null);
  const byLevel = useMemo(() => levels.map((l) => ({ l, li: plan.levels.findIndex((x) => x.id === l.id) })).map((x) => ({ ...x, people: x.li >= 0 ? peopleAt(session.replay.frame(), x.li) : [] })), [levels, plan, session, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = byLevel.find((x) => x.l.id === lvPick) ?? [...byLevel].sort((a, b) => b.people.filter((p) => p.state <= 2).length - a.people.filter((p) => p.state <= 2).length || b.people.length - a.people.length)[0];
  const level = cur?.l, li = cur?.li ?? -1, people = cur?.people ?? [];
  const walkers = people.filter((p) => p.state === 1 || p.state === 2);
  const [pick, setPick] = useState<Pick | null>(null);
  const [deskQuery, setDeskQuery] = useState('');
  const [kernelInfo, setKernelInfo] = useState(false);
  const signs = useMemo(() => (level ? signWalls(level, plan) : []), [level, plan]);
  const desks = useMemo(() => (level ? plan.targets.filter((t) => t.level === level.id && t.type === 'desk').map((t) => ({ id: t.id, name: deskLabel(plan, t.id), point: t.point as [number, number] })) : []), [level, plan]);
  const exposed = useMemo(() => (level ? exposureRows(level, plan).find((r) => r.kind === 'desk') : undefined), [level, plan]);
  const reception = useMemo(() => (level ? plan.rooms.find((r) => r.level === level.id && r.tag === 'reception') : undefined), [level, plan]);
  /** The default (R13d): in front of the top signage wall, else the first person walking. */
  const chosen: Pick | null = pick ?? (signs.length ? { kind: 'sign', rank: 1 } : null);
  const me: View | null = useMemo(() => viewpointOf(chosen, { people, walkers, signs, desks, exposed, reception, plan }), [chosen, people, walkers, signs, desks, exposed, reception, plan]);
  const [w, setW] = useState(900);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.floor(e.contentRect.width)))); ro.observe(el); return () => ro.disconnect(); }, []);

  // Static scene of the level (walls shaded by height bin, floor and ceiling tints, furniture); rebuilt per level / output.
  const sceneRef = useRef<{ scene: Scene; people: People; dispose: () => void } | null>(null);
  useEffect(() => {
    if (!level || li < 0) return;
    const scene = new Scene();
    scene.background = new Color(PLAN.background);
    scene.add(new AmbientLight(0xffffff, 0.75));
    const sun = new DirectionalLight(0xffffff, 0.6); sun.position.set(30, -40, 60); scene.add(sun);
    const disposables: { dispose(): void }[] = [];
    const model = buildLevelModel(plan, session.rawPlan, li);
    const z0 = model.z, ceil = ceilingOf(level), zb = level.G.z_bin_m, k = level.per_100_person_h;
    // Walls: one quad per face × height bin, vertex colours on the gaze ramp (shared wall max = p98 of the bins).
    const binVals: number[] = [];
    for (const f of level.G.faces) for (let b = 0; b < level.G.n_z; b++) binVals.push((f.z_bins[b] / (f.len * zb)) * k);
    const wMax = p98(Float64Array.from(binVals));
    const pos: number[] = [], cols: number[] = [];
    for (const f of level.G.faces) {
      // An element face (half wall, partition, screen) is drawn over its own height span only (owner 2026-10-20, elements).
      const [s0, s1] = gazeFaceSpan(plan, f.id, ceil);
      const [nx, ny] = faceNormal(plan, f), e = 0.01;
      const ax = f.a[0] + nx * e, ay = f.a[1] + ny * e, bx = f.b[0] + nx * e, by = f.b[1] + ny * e;
      for (let b = 0; b < level.G.n_z; b++) {
        if ((b + 1) * zb <= s0 + 1e-9 || b * zb >= s1 - 1e-9) continue;
        const c = col((f.z_bins[b] / (f.len * zb)) * k, wMax), zl = z0 + Math.max(b * zb, s0), zh = z0 + Math.min((b + 1) * zb, s1);
        pos.push(ax, ay, zl, bx, by, zl, bx, by, zh, ax, ay, zl, bx, by, zh, ax, ay, zh);
        for (let i = 0; i < 6; i++) cols.push(c.r, c.g, c.b);
      }
    }
    const wg = new BufferGeometry();
    wg.setAttribute('position', new Float32BufferAttribute(pos, 3)); wg.setAttribute('color', new Float32BufferAttribute(cols, 3));
    const wm = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
    scene.add(new Mesh(wg, wm)); disposables.push(wg, wm);
    // Floor: the floor heat as a texture over the room polygons.
    const f = level.G.floor, fv = floorPerM2(level), fMax = p98(fv);
    const tc = document.createElement('canvas'); tc.width = f.cols; tc.height = f.rows;
    const tx = tc.getContext('2d')!, img = tx.createImageData(f.cols, f.rows);
    for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
      const v = fv[r * f.cols + c], [R, G, B] = v > 0 ? rampAt(RAMPS.gaze, Math.sqrt(Math.min(1, v / fMax))) : [236, 234, 228];
      const p = ((f.rows - 1 - r) * f.cols + c) * 4; img.data[p] = R; img.data[p + 1] = G; img.data[p + 2] = B; img.data[p + 3] = 255;
    }
    tx.putImageData(img, 0, 0);
    const tex = new CanvasTexture(tc); tex.colorSpace = SRGBColorSpace;
    const fg = floorGeometry(model, { x0: f.x0, y0: f.y0, x1: f.x0 + f.cols * f.cell_m, y1: f.y0 + f.rows * f.cell_m });
    if (fg) { const fm = new MeshBasicMaterial({ map: tex }); const mesh = new Mesh(fg, fm); mesh.position.z = z0 + 0.002; scene.add(mesh); disposables.push(fg, fm, tex); }
    // Ceilings: per room, tinted by its look-s per m² (same wall scale).
    for (const r of plan.rooms.filter((x) => x.level === level.id)) {
      const v = ((level.G.ceiling[r.id] ?? 0) / Math.max(1e-9, r.area_m2)) * k;
      const sg = new ShapeGeometry(new Shape(r.polygon.map(([x, y]) => ({ x, y }) as never)));
      const sm = new MeshBasicMaterial({ color: v > 0 ? col(v, wMax) : new Color(0xf4f3ef), side: DoubleSide });
      const mesh = new Mesh(sg, sm); mesh.position.z = z0 + ceil; scene.add(mesh); disposables.push(sg, sm);
    }
    // Furniture, structure and cores from the 3D view model (walls come from the gaze faces above).
    const fmat = new MeshLambertMaterial({ color: 0xb8b2a4 }), smat = new MeshLambertMaterial({ color: 0x8a877f });
    disposables.push(fmat, smat);
    for (const { key, geometry } of buildLevelMeshes(model)) {
      if (key !== 'furniture' && key !== 'structure' && key !== 'core') { geometry.dispose(); continue; }
      const m = new Mesh(geometry, key === 'furniture' ? fmat : smat); m.position.z = z0; scene.add(m); disposables.push(geometry);
    }
    // Floating room labels (R13a): a sprite over each named room, 2.4 m up.
    const voids = openToBelow(plan); // open to below: no room name floating over the void
    for (const r of plan.rooms.filter((x) => x.level === level.id && !x.is_circulation && !voids.has(x.id))) {
      const name = displayName(r, ''); if (!name) continue;
      const lc = document.createElement('canvas'), lx = lc.getContext('2d')!; lx.font = '600 28px system-ui, sans-serif';
      const tw = Math.ceil(lx.measureText(name).width) + 20; lc.width = tw; lc.height = 44;
      lx.font = '600 28px system-ui, sans-serif'; lx.fillStyle = 'rgba(252,252,251,0.92)'; lx.fillRect(0, 0, tw, 44); lx.fillStyle = '#0b0b0b'; lx.fillText(name, 10, 31);
      const lt = new CanvasTexture(lc); lt.colorSpace = SRGBColorSpace;
      const sm = new SpriteMaterial({ map: lt, depthTest: false }); const sp = new Sprite(sm);
      const [ax, ay] = labelAnchor(r.polygon); sp.position.set(ax, ay, z0 + Math.min(ceil - 0.2, 2.4)); sp.scale.set(tw / 44 * 0.35, 0.35, 1); sp.renderOrder = 10;
      scene.add(sp); disposables.push(lt, sm);
    }
    // The recommended signage band on the top signage walls (R13a): a translucent strip at the 50 % peak band.
    const bandMat = new MeshBasicMaterial({ color: new Color(GAZE_REF.cone), transparent: true, opacity: 0.45, side: DoubleSide, depthTest: true });
    disposables.push(bandMat);
    for (const sw of signWalls(level, plan).slice(0, 3)) {
      if (!sw.band) continue;
      const [nx, ny] = faceNormal(plan, sw.face), e2 = 0.03;
      const ax = sw.face.a[0] + nx * e2, ay = sw.face.a[1] + ny * e2, bx = sw.face.b[0] + nx * e2, by = sw.face.b[1] + ny * e2, zl = z0 + sw.band[0], zh = z0 + sw.band[1];
      const bg = new BufferGeometry(); bg.setAttribute('position', new Float32BufferAttribute([ax, ay, zl, bx, by, zl, bx, by, zh, ax, ay, zl, bx, by, zh, ax, ay, zh], 3));
      scene.add(new Mesh(bg, bandMat)); disposables.push(bg);
    }
    const ppl = new People(session.ready?.max_actors ?? 1); scene.add(ppl.mesh);
    const state = { scene, people: ppl, dispose: () => { state.people.dispose(); for (const d of disposables) d.dispose(); } };
    sceneRef.current = state;
    return () => { sceneRef.current?.dispose(); sceneRef.current = null; };
  }, [plan, level, li, session]);

  // Render: people at the Replay clock, the camera at the chosen person's eye.
  const rendererRef = useRef<WebGLRenderer | null>(null);
  // Leaving the view frees the WebGL context and its textures (R1e).
  useEffect(() => () => { const r = rendererRef.current; if (r) { r.dispose(); r.forceContextLoss(); } rendererRef.current = null; }, []);
  useEffect(() => {
    const c = cv.current, s = sceneRef.current;
    if (!c || !s || !level || !me) return;
    const H = height - 40;
    const r = rendererRef.current ?? new WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true });
    rendererRef.current = r;
    r.setPixelRatio(window.devicePixelRatio || 1); r.setSize(w, H, true);
    const z0 = buildLevelModel(plan, session.rawPlan, li).z;
    const frame = Float32Array.from(session.replay.frame()), count = Math.max(1, Math.floor((frame.length - 2) / 6));
    if (s.people.mesh.instanceMatrix.count < count) {
      s.scene.remove(s.people.mesh); s.people.dispose(); s.people = new People(count); s.scene.add(s.people.mesh);
    }
    // Preserve the first-person view's exclusions without changing the stored replay frame.
    for (let id = 0, o = 2; o + 5 < frame.length; id++, o += 6) {
      if (id === me.personId || frame[o + 5] === 4 || frame[o + 5] === 5 || !Number.isFinite(frame[o])) frame[o + 5] = 0;
    }
    const elevations: (number | undefined)[] = []; elevations[li] = z0;
    s.people.update(frame, elevations);
    const eye = me.state === 6 ? 1.2 : 1.6, aspect = w / H;
    const vfov = (2 * Math.atan(Math.tan((HFOV / 2) * (Math.PI / 180)) / aspect) * 180) / Math.PI;
    const cam = new PerspectiveCamera(vfov, aspect, 0.05, 200);
    cam.up.set(0, 0, 1); cam.position.set(me.x, me.y, z0 + eye);
    cam.lookAt(me.x + Math.cos(me.heading), me.y + Math.sin(me.heading), z0 + eye);
    r.render(s.scene, cam);
    // Gaze-kernel outline: azimuth ± cut, elevation μ ± 2σ_v, projected (x ∝ −tan az, y ∝ tan el / cos az).
    const o = over.current;
    if (o) {
      o.width = w; o.height = H; const ctx = o.getContext('2d')!;
      ctx.clearRect(0, 0, w, H);
      const kn = kernelOf(me.state), f = (w / 2) / Math.tan((HFOV / 2) * (Math.PI / 180));
      const P = (az: number, el: number): [number, number] => { const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180; return [w / 2 - f * Math.tan(a), H / 2 - (f * Math.tan(e)) / Math.cos(a)]; };
      const lo = Math.max(kn.mu - 2 * kn.sigma_v_deg, K.elev_window_deg[0]), hi = Math.min(kn.mu + 2 * kn.sigma_v_deg, K.elev_window_deg[1]), cut = Math.min(kn.cut_deg, 80);
      ctx.strokeStyle = GAZE_REF.cone; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.beginPath();
      for (let a = -cut; a <= cut; a += 2) { const [x, y] = P(a, hi); if (a === -cut) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      for (let a = cut; a >= -cut; a -= 2) { const [x, y] = P(a, lo); ctx.lineTo(x, y); }
      ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
      const [cx, cy] = P(0, kn.mu);
      ctx.beginPath(); ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy); ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8); ctx.stroke();
      ctx.font = '600 12px system-ui, sans-serif'; ctx.fillStyle = GAZE_REF.cone;
      // A plain caption (R13c); the kernel numbers sit behind the "i" toggle.
      ctx.fillText(kernelInfo ? `gaze kernel (${kn.name}): ±${kn.cut_deg}° across, ${fmt(lo, 0)}° to ${fmt(hi, 0)}° up/down (μ ${fmt(kn.mu, 0)}° ± 2σ)` : 'dashed outline: roughly where this person is looking', 12, H - 12);
    }
    // Plan inset: the level, the person, the 90° view and the kernel's ± cut.
    const ic = inset.current;
    if (ic) {
      const iw = 240, ih = 170; ic.width = iw; ic.height = ih;
      const ctx = ic.getContext('2d')!, v = fitView(levelBox(plan, level.id), iw, ih, 1);
      ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, iw, ih);
      drawPlan(ctx, v, plan, level.id, { labels: false, targets: false, conventions: true });
      drawWalls(ctx, v, plan, level.id, { labels: false, targets: false, conventions: true });
      for (const d of desks) { const [x, y] = toScreen(v, d.point[0], d.point[1]); ctx.strokeStyle = INK.muted; ctx.strokeRect(x - 1.5, y - 1.5, 3, 3); }
      for (const p of people) { const [x, y] = toScreen(v, p.x, p.y); ctx.fillStyle = p.id === me.personId ? GAZE_REF.cone : INK.secondary; ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
      const [mx, my] = toScreen(v, me.x, me.y), L = 40;
      for (const [d, dash] of [[HFOV / 2, []], [-HFOV / 2, []], [kernelOf(me.state).cut_deg, [3, 3]], [-kernelOf(me.state).cut_deg, [3, 3]]] as [number, number[]][]) {
        const a = me.heading + (d * Math.PI) / 180;
        ctx.strokeStyle = GAZE_REF.cone; ctx.lineWidth = 1.2; ctx.setLineDash(dash);
        ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + L * Math.cos(a), my - L * Math.sin(a)); ctx.stroke();
      }
      ctx.setLineDash([]); ctx.strokeStyle = INK.primary; ctx.strokeRect(0.5, 0.5, iw - 1, ih - 1);
      ic.onclick = (e) => {
        const rect = ic.getBoundingClientRect(), px = e.clientX - rect.left, py = e.clientY - rect.top;
        // A click on the inset picks the nearest person, else the nearest desk (R13b).
        let best: Person | null = null, bd = 12;
        for (const p of people) { const [x, y] = toScreen(v, p.x, p.y), d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = p; } }
        if (best) { setPick({ kind: 'person', id: best.id }); return; }
        let bdk: string | null = null, dd = 10;
        for (const k of desks) { const [x, y] = toScreen(v, k.point[0], k.point[1]), d = Math.hypot(x - px, y - py); if (d < dd) { dd = d; bdk = k.id; } }
        if (bdk) setPick({ kind: 'desk', id: bdk });
      };
    }
  }, [w, height, level, me, people, plan, li, session, kernelInfo, desks]);

  const start = session.resolved?.scenario.window.start_s ?? 0;
  if (!level) return <p className="muted pad">No gaze data for this level.</p>;
  return (
    <div className="firstperson" ref={box}>
      <div className="layerbar">
        <label>stand at:{' '}
          <select aria-label="viewpoint" value={pickKey(chosen)} onChange={(e) => { const k = e.target.value; setPick(k.startsWith('person:') ? { kind: 'person', id: Number(k.slice(7)) } : k.startsWith('sign:') ? { kind: 'sign', rank: Number(k.slice(5)) } : k === 'exposed' ? { kind: 'exposed' } : k === 'reception' ? { kind: 'reception' } : k.startsWith('desk:') ? { kind: 'desk', id: k.slice(5) } : null); }}>
            <optgroup label="Places">
              {signs.slice(0, 5).map((sw) => <option key={sw.rank} value={`sign:${sw.rank}`}>Stand at signage wall #{sw.rank} ({sw.name})</option>)}
              {exposed && <option value="exposed">Most exposed desk ({exposed.name})</option>}
              {reception && <option value="reception">Visitor arriving at reception</option>}
              {chosen?.kind === 'desk' && <option value={`desk:${chosen.id}`}>Sit at {deskLabel(plan, chosen.id)}</option>}
            </optgroup>
            <optgroup label={`People at ${Number.isFinite(t) ? hhmm(start + t) : '--:--'} (Replay clock)`}>
              {[...walkers, ...people.filter((p) => !walkers.includes(p))].slice(0, 60).map((p) => <option key={p.id} value={`person:${p.id}`}>Person {p.id} · {STATE_NAME[p.state]}</option>)}
            </optgroup>
          </select>
        </label>
        <label>sit at a desk… <input list="fp-desks" value={deskQuery} placeholder="type a room or desk" onChange={(e) => { setDeskQuery(e.target.value); const d = desks.find((x) => x.name === e.target.value); if (d) setPick({ kind: 'desk', id: d.id }); }} /></label>
        <datalist id="fp-desks">{desks.map((d) => <option key={d.id} value={d.name} />)}</datalist>
        <button className="ghost inline kernel-i" aria-pressed={kernelInfo} title="show the gaze kernel numbers" onClick={() => setKernelInfo((k) => !k)}>i</button>
        {byLevel.length > 1 && <select value={level?.id ?? ''} onChange={(e) => { setLvPick(e.target.value); setPick(null); }}>{byLevel.map((x) => <option key={x.l.id} value={x.l.id}>{x.l.id} ({x.people.length} people)</option>)}</select>}
        <span className="muted">{me?.label ?? ''} · eye {me?.state === 6 ? '1.20' : '1.60'} m · {people.length} people on {level.id} at the Replay clock</span>
      </div>
      {!me ? <p className="muted pad">Nobody on {level.id} at this moment: move the Replay clock.</p> : (
        <div className="fp-stage" style={{ position: 'relative' }}>
          <canvas ref={cv} data-testid="gaze-first-person" />
          <canvas ref={over} className="fp-over" style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }} />
          <canvas ref={inset} className="fp-inset" title="click a person to look through their eyes" style={{ position: 'absolute', right: 8, top: 8, cursor: 'pointer' }} />
        </div>
      )}
      <p className="sub">Walls shaded by where eyes land at each height (green = looked at more); grey blocks = furniture and other people; the blue strips = the recommended signage band on the top signage walls. Pick a place or a person above, or click the small plan.</p>
    </div>
  );
}

type Pick = { kind: 'person'; id: number } | { kind: 'desk'; id: string } | { kind: 'exposed' } | { kind: 'sign'; rank: number } | { kind: 'reception' };
/** Where the camera stands (R13b): a point, a heading, an eye height (via the state) and a plain label. */
interface View { x: number; y: number; heading: number; state: number; label: string; personId?: number }
const pickKey = (p: Pick | null) => (!p ? '' : p.kind === 'person' ? `person:${p.id}` : p.kind === 'sign' ? `sign:${p.rank}` : p.kind === 'desk' ? `desk:${p.id}` : p.kind);

function viewpointOf(p: Pick | null, c: { people: Person[]; walkers: Person[]; signs: ReturnType<typeof signWalls>; desks: { id: string; name: string; point: [number, number] }[]; exposed?: { id: string; name: string; point: [number, number]; room: string }; reception?: Plan['rooms'][number]; plan: Plan }): View | null {
  const asPerson = (q: Person | undefined): View | null => (q ? { x: q.x, y: q.y, heading: q.heading, state: q.state, label: `person ${q.id} (${STATE_NAME[q.state]})`, personId: q.id } : null);
  const centreOf = (poly: readonly (readonly [number, number])[]) => labelAnchor(poly);
  const seatAt = (pt: [number, number], room: string | undefined, label: string): View => {
    const r = c.plan.rooms.find((x) => x.id === room) ?? c.plan.rooms.find((x) => inPoly(x.polygon, pt));
    const [cx, cy] = r ? centreOf(r.polygon) : [pt[0] + 1, pt[1]];
    const h = Math.hypot(cx - pt[0], cy - pt[1]) > 0.3 ? Math.atan2(cy - pt[1], cx - pt[0]) : 0;
    return { x: pt[0], y: pt[1], heading: h, state: 6, label };
  };
  if (!p) return asPerson(c.walkers[0] ?? c.people[0]);
  if (p.kind === 'person') return asPerson(c.people.find((q) => q.id === p.id)) ?? asPerson(c.walkers[0] ?? c.people[0]);
  if (p.kind === 'desk') { const d = c.desks.find((x) => x.id === p.id); return d ? seatAt(d.point, undefined, `sitting at ${d.name}`) : null; }
  if (p.kind === 'exposed') return c.exposed ? seatAt(c.exposed.point, c.exposed.room, `sitting at the most exposed desk, ${c.exposed.name}`) : null;
  if (p.kind === 'sign') {
    const sw = c.signs.find((x) => x.rank === p.rank); if (!sw) return null;
    const [nx, ny] = faceNormal(c.plan, sw.face), back = 4;
    return { x: sw.mid[0] + nx * back, y: sw.mid[1] + ny * back, heading: Math.atan2(-ny, -nx), state: 3, label: `standing ${back} m in front of signage wall #${sw.rank} (${sw.name})` };
  }
  const r = c.reception; if (!r) return null;
  const [cx, cy] = centreOf(r.polygon), door = c.plan.doors.find((d) => d.rooms.includes(r.id));
  if (!door) return { x: cx, y: cy, heading: 0, state: 3, label: 'standing in reception' };
  const mx = (door.segment[0][0] + door.segment[1][0]) / 2, my = (door.segment[0][1] + door.segment[1][1]) / 2, L = Math.hypot(cx - mx, cy - my) || 1;
  return { x: mx + ((cx - mx) / L) * 1.5, y: my + ((cy - my) / L) * 1.5, heading: Math.atan2(cy - my, cx - mx), state: 3, label: 'a visitor just through the reception door' };
}
function inPoly(p: readonly (readonly [number, number])[], [x, y]: readonly [number, number]): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
