// First-person view of the gaze maps (spec §11.1 UI; owner 2026-10-20): the camera at a chosen person's eye (1.60 m
// standing / walking, 1.20 m seated), level (head pitch 0), along the frame heading (the azimuth centre the replay
// frame carries; the route lead point is not in frames, A), horizontal FOV 90° (mockup). Walls shaded by height bin
// (G, all viewers, look-s per m² per 100 person-h), the floor tinted by the floor heat, ceilings by theirs, furniture
// and structure from the 3D view model, other people at the Replay clock as cylinders, the person's own gaze-kernel
// outline (± cut, μ_v ± 2σ_v in its current mode) and a small plan inset. Pick a person from the list or click the inset.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AmbientLight, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, Scene, Shape, ShapeGeometry, SRGBColorSpace, WebGLRenderer,
} from 'three';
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
  const [pick, setPick] = useState<number | null>(null);
  const me = people.find((p) => p.id === pick) ?? walkers[0] ?? people[0] ?? null;
  const [w, setW] = useState(900);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.floor(e.contentRect.width)))); ro.observe(el); return () => ro.disconnect(); }, []);

  // Static scene of the level (walls shaded by height bin, floor and ceiling tints, furniture); rebuilt per level / output.
  const sceneRef = useRef<{ scene: Scene; people: Group; dispose: () => void } | null>(null);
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
    const ppl = new Group(); scene.add(ppl);
    sceneRef.current = { scene, people: ppl, dispose: () => { for (const d of disposables) d.dispose(); } };
    return () => { sceneRef.current?.dispose(); sceneRef.current = null; };
  }, [plan, level, li, session]);

  // Render: people at the Replay clock, the camera at the chosen person's eye.
  const rendererRef = useRef<WebGLRenderer | null>(null);
  useEffect(() => () => { rendererRef.current?.dispose(); rendererRef.current = null; }, []);
  useEffect(() => {
    const c = cv.current, s = sceneRef.current;
    if (!c || !s || !level || !me) return;
    const H = height - 40;
    const r = rendererRef.current ?? new WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true });
    rendererRef.current = r;
    r.setPixelRatio(window.devicePixelRatio || 1); r.setSize(w, H, true);
    const z0 = buildLevelModel(plan, session.rawPlan, li).z;
    for (const ch of [...s.people.children]) { s.people.remove(ch); (ch as Mesh).geometry.dispose(); }
    const pm = new MeshLambertMaterial({ color: 0x5b5a56 });
    for (const p of people) {
      if (p.id === me.id) continue;
      const hgt = p.state === 6 ? 1.3 : 1.7, g = new CylinderGeometry(0.22, 0.22, hgt, 16);
      const m = new Mesh(g, pm); m.rotation.x = Math.PI / 2; m.position.set(p.x, p.y, z0 + hgt / 2); s.people.add(m);
    }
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
      ctx.fillText(`gaze kernel (${kn.name}): ±${kn.cut_deg}° across, ${fmt(lo, 0)}° to ${fmt(hi, 0)}° up/down (μ ${fmt(kn.mu, 0)}° ± 2σ)`, 12, H - 12);
    }
    // Plan inset: the level, the person, the 90° view and the kernel's ± cut.
    const ic = inset.current;
    if (ic) {
      const iw = 240, ih = 170; ic.width = iw; ic.height = ih;
      const ctx = ic.getContext('2d')!, v = fitView(levelBox(plan, level.id), iw, ih, 1);
      ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, iw, ih);
      drawPlan(ctx, v, plan, level.id, { labels: false, targets: false, conventions: true });
      drawWalls(ctx, v, plan, level.id, { labels: false, targets: false, conventions: true });
      for (const p of people) { const [x, y] = toScreen(v, p.x, p.y); ctx.fillStyle = p.id === me.id ? GAZE_REF.cone : INK.secondary; ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
      const [mx, my] = toScreen(v, me.x, me.y), L = 40;
      for (const [d, dash] of [[HFOV / 2, []], [-HFOV / 2, []], [kernelOf(me.state).cut_deg, [3, 3]], [-kernelOf(me.state).cut_deg, [3, 3]]] as [number, number[]][]) {
        const a = me.heading + (d * Math.PI) / 180;
        ctx.strokeStyle = GAZE_REF.cone; ctx.lineWidth = 1.2; ctx.setLineDash(dash);
        ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + L * Math.cos(a), my - L * Math.sin(a)); ctx.stroke();
      }
      ctx.setLineDash([]); ctx.strokeStyle = INK.primary; ctx.strokeRect(0.5, 0.5, iw - 1, ih - 1);
      ic.onclick = (e) => {
        const rect = ic.getBoundingClientRect(), px = e.clientX - rect.left, py = e.clientY - rect.top;
        let best: Person | null = null, bd = 12;
        for (const p of people) { const [x, y] = toScreen(v, p.x, p.y), d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = p; } }
        if (best) setPick(best.id);
      };
    }
  }, [w, height, level, me, people, plan, li, session]);

  const start = session.resolved?.scenario.window.start_s ?? 0;
  if (!level) return <p className="muted pad">No gaze data for this level.</p>;
  return (
    <div className="firstperson" ref={box}>
      <div className="layerbar">
        <label>person at {Number.isFinite(t) ? hhmm(start + t) : '--:--'} (Replay clock):{' '}
          <select value={me?.id ?? ''} onChange={(e) => setPick(Number(e.target.value))}>
            {[...walkers, ...people.filter((p) => !walkers.includes(p))].map((p) => <option key={p.id} value={p.id}>#{p.id} · {STATE_NAME[p.state]}</option>)}
          </select>
        </label>
        {byLevel.length > 1 && <select value={level?.id ?? ''} onChange={(e) => { setLvPick(e.target.value); setPick(null); }}>{byLevel.map((x) => <option key={x.l.id} value={x.l.id}>{x.l.id} ({x.people.length} people)</option>)}</select>}
        <span className="muted">{walkers.length} walking, {people.length} on {level.id} · eye {me?.state === 6 ? '1.20' : '1.60'} m, level head, horizontal FOV {HFOV}° · move the Replay clock below to change the moment</span>
      </div>
      {!me ? <p className="muted pad">Nobody on {level.id} at this moment: move the Replay clock.</p> : (
        <div className="fp-stage" style={{ position: 'relative' }}>
          <canvas ref={cv} data-testid="gaze-first-person" />
          <canvas ref={over} className="fp-over" style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }} />
          <canvas ref={inset} className="fp-inset" title="click a person to look through their eyes" style={{ position: 'absolute', right: 8, top: 8, cursor: 'pointer' }} />
        </div>
      )}
      <p className="sub">Walls shaded by where eyes land at each 0.1 m height (all viewers, look-s per m² per 100 person-h, green ramp; floor and ceilings the same way). Dashed outline = this person's gaze kernel in its current mode.</p>
    </div>
  );
}
