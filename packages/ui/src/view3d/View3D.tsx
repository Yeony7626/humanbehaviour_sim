import {nativeGroundTriangles} from './nativeGround';
// 3D view of the current plan (P6 scope addition "3D browser view"; decisions rows "Real plan supplied" (3D "Both") and
// "ARCH540 3D model"): levels stacked at their elevations, walls to the 2.75 m ceiling with door openings, glass,
// furniture blocks, chairs, full-height cores, people at the replay playhead, and the 2D evidence draped on the floor.
// Orbit / pan / zoom; plan and axon presets; parallel or perspective projection; the App's level selector isolates a
// level. Renders on demand (camera change, playhead change, layer change), so an idle view costs nothing.
import { holdVisible } from '../app/flow/clock';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Color, OrthographicCamera, PerspectiveCamera, Vector3, WebGLRenderer, type Sprite } from 'three';
import { frameAt, purposeAt, type Plan } from '@behavior-sim/sim-core';
import { referenceCores } from '../drawing/referenceCores';
import type { FlowController } from '../app/flow/controller';
import { PURPOSE_COLOUR, STAYING } from '../view/theme';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { RunSession } from '../app/session';
import type { DesignOverlay, LayerState, Legend } from '../view/PlanRenderer';
import type { Focus } from '../view/PlanView';
import type { VgaResult } from '../layers/syntaxOverlay';
import { downloadCanvasPng } from '../export/download';
import { timeDependent } from './floorTexture';
import { Plan3D } from './scene';

type Preset = 'plan' | 'axon';
type Projection = 'parallel' | 'perspective';
const FOV = 35;
/** Isometric view from the south-west (azimuth 225°, elevation 35.26°). */
const AXON_DIR = new Vector3(-1, -1, 1).normalize();
const PLAN_DIR = new Vector3(0, -1e-4, 1).normalize(); // straight down, +y up the screen
const DRAPE_THROTTLE_MS = 300;
/** Fit padding of the in-canvas overlay (flow clock card / window badge), top and bottom [px] (R3-FIX6e). */
const OVERLAY_PAD_PX = 72;

export interface View3DProps {
  /** Diagnosis may display the partner plan; never borrow its geometry from the replay session. */
  plan?: Plan;
  session: RunSession; levels: number[]; layers: LayerState; design?: DesignOverlay; vga: Map<string, VgaResult>;
  version: number; focus?: Focus | null; height: number; onLegend?: (l: Legend) => void;
  /** Animated flow layers on a plane above each floor, people from the trajectory store at the flow clock. */
  flow?: FlowController; flowOn?: boolean;
  /** Drawn inside the 3D canvas box (top-right, 8 px inset), never over the toolbar: the flow clock / window badge. */
  overlay?: ReactNode;
  /** The App's tab: a change resets the camera to that tab's preset (R2F9b). */
  tabKey?: string;
  /** Cutaway walls and faded furniture (Flow and question tabs, R2F9c). */
  cutaway?: boolean;
}

/** The camera must never be mirrored (R2F9a): a right-handed view (det of the view matrix > 0), +z up on screen and the
 *  eye above the target. Returns the failed check, or an empty string when the camera is fine. */
export function cameraCheck(cam: { matrixWorldInverse: { determinant(): number }; up: { z: number }; position: { z: number } }, target: { z: number }): string {
  if (!(cam.matrixWorldInverse.determinant() > 0)) return 'view matrix determinant <= 0 (mirrored)';
  if (!(cam.up.z > 0)) return 'camera up is not +z';
  if (!(cam.position.z > target.z)) return 'eye below the target';
  return '';
}

interface Ctx {
  renderer: WebGLRenderer; plan: Plan3D; persp: PerspectiveCamera; ortho: OrthographicCamera; controls: OrbitControls;
  projection: Projection; halfH: number; request: () => void;
}

export default function View3D(props: View3DProps) {
  const hasNativeGround=useMemo(()=>nativeGroundTriangles(props.plan??props.session.rawPlan).length>0,[props.plan,props.session.rawPlan]);
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const propsRef = useRef(props); propsRef.current = props;
  const [projection, setProjection] = useState<Projection>('parallel');
  const [wallCut, setWallCut] = useState(!!props.cutaway);
  const [info, setInfo] = useState('');
  const [flash, setFlash] = useState(0);
  const { session } = props;
  const lastLegend = useRef('');
  const flowActive = useRef(false);
  const layersKey = JSON.stringify(props.layers);

  const cam = (c: Ctx) => (c.projection === 'parallel' ? c.ortho : c.persp);

  /** Paint the drapes of the shown levels from the current props, report a changed legend (first shown level, as the
   *  first 2D level does), place the people and render. */
  const labelsHidden = useRef(false);
  const repaint = (c: Ctx) => {
    const q = propsRef.current, shown = c.plan.levels.filter((l) => q.levels.includes(l.index));
    // Room labels on the drape only while they read at ≥ 9 screen px (R3-FIX6e).
    for (const l of shown) l.drape.draw(labelsHidden.current ? { ...q.layers, labels: false } : q.layers, q.design, q.vga);
    // Report only a changed legend: the App re-renders on it and passes a fresh layers object each render.
    const lg = shown[0]?.drape.renderer.legend, key = lg ? JSON.stringify(lg) : '';
    if (lg && key !== lastLegend.current) { lastLegend.current = key; q.onLegend?.(lg); }
    if (!flowActive.current) c.plan.updatePeople(session.replay.frame(), q.layers.actors && !q.plan);
    c.request();
  };

  const setOrtho = (c: Ctx, halfH: number) => {
    const el = box.current!, aspect = Math.max(1, el.clientWidth) / Math.max(1, el.clientHeight);
    c.halfH = halfH;
    Object.assign(c.ortho, { left: -halfH * aspect, right: halfH * aspect, top: halfH, bottom: -halfH });
    c.ortho.updateProjectionMatrix();
  };

  /** Screen px per metre at the orbit target now. */
  const screenPpm = (c: Ctx) => {
    const hpx = Math.max(1, box.current?.clientHeight ?? 600);
    return c.projection === 'parallel' ? hpx / (2 * c.halfH / c.ortho.zoom) : hpx / (2 * c.persp.position.distanceTo(c.controls.target) * Math.tan(((FOV / 2) * Math.PI) / 180));
  };
  /** After a camera change (R3-FIX6e): annotations (level labels, scale bar, +y) grow to ≥ 11 px glyphs; drape room labels
   *  are hidden while their largest size (11 px caps on a DRAPE_PPM texture) would read under 9 px. */
  const adjustText = (c: Ctx) => {
    const ppm = screenPpm(c);
    if (!(ppm > 0)) return;
    c.plan.scene.traverse((o) => {
      const sp = o as Sprite, base = sp.userData?.base as [number, number] | undefined, lines = sp.userData?.lines as number | undefined;
      if (!sp.isSprite || !base || !lines) return;
      // textSprite draws 48 px glyphs on 56 px lines with 12 px padding: 11 px glyphs need this sprite height on screen.
      const k = Math.max(1, (11 * (lines * 56 + 24)) / 48 / (base[1] * ppm));
      sp.scale.set(base[0] * k, base[1] * k, 1);
    });
    // The level title blocks stay 16 px inside the canvas (R5-FIX10): a block that would hang off an edge slides in
    // along the screen axes from its home position.
    const el = box.current, W = el?.clientWidth ?? 0, H = el?.clientHeight ?? 0, camNow = cam(c);
    if (W > 0 && H > 0) {
      camNow.updateMatrixWorld();
      const right = new Vector3().setFromMatrixColumn(camNow.matrixWorld, 0).normalize(), up = new Vector3().setFromMatrixColumn(camNow.matrixWorld, 1).normalize();
      c.plan.scene.traverse((o) => {
        const sp = o as Sprite, home = sp.userData?.home as Vector3 | undefined;
        if (!sp.isSprite || !sp.userData?.inset || !home) return;
        sp.position.copy(home);
        const p = home.clone().applyMatrix4(sp.parent?.matrixWorld ?? sp.matrixWorld).project(camNow);
        const sx = ((p.x + 1) / 2) * W, sy = ((1 - p.y) / 2) * H, wpx = sp.scale.x * ppm, hpx = sp.scale.y * ppm, PAD = 16;
        // The block hangs left of and below its anchor (centre (1, 1)): [sx − w, sx] × [sy, sy + h].
        const dx = sx - wpx < PAD ? PAD - (sx - wpx) : sx > W - PAD ? W - PAD - sx : 0;
        const dy = sy < PAD ? PAD - sy : sy + hpx > H - PAD ? H - PAD - (sy + hpx) : 0;
        if (dx || dy) sp.position.addScaledVector(right, dx / ppm).addScaledVector(up, -dy / ppm);
      });
    }
    const tex = c.plan.levels[0]?.drape.renderer.view.scale ?? 22, hide = (11 * ppm) / tex < 9;
    if (hide !== labelsHidden.current) { labelsHidden.current = hide; repaint(c); }
  };

  /** Fit the shown levels from a direction (keeps the current direction when none is given). */
  const fit = (c: Ctx, dir?: Vector3) => {
    const b = c.plan.bounds(), centre = b.getCenter(new Vector3());
    const cur = cam(c);
    const d = (dir ?? cur.position.clone().sub(c.controls.target).normalize()).clone().normalize();
    // Project the box corners on the view axes: the tightest frame from this direction (+ 8 % margin).
    const right = new Vector3().crossVectors(d.clone().negate(), new Vector3(0, 0, 1));
    if (right.lengthSq() < 1e-12) right.set(1, 0, 0);
    right.normalize();
    const upv = new Vector3().crossVectors(right, d.clone().negate()).normalize();
    let ex = 0, ey = 0, ez = 0;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const p = new Vector3(x, y, z).sub(centre);
      ex = Math.max(ex, Math.abs(p.dot(right))); ey = Math.max(ey, Math.abs(p.dot(upv))); ez = Math.max(ez, Math.abs(p.dot(d)));
    }
    const el = box.current!, aspect = Math.max(1, el.clientWidth) / Math.max(1, el.clientHeight);
    // The overlay (clock card / window badge, top right) is padding of the fit, top and bottom (R3-FIX6e), so it never
    // covers the plan.
    const pad = propsRef.current.overlay ? OVERLAY_PAD_PX : 0, hpx = Math.max(1, el.clientHeight), padK = hpx / Math.max(1, hpx - 2 * pad);
    const halfH = Math.max(1, ey, ex / aspect) * 1.08 * padK;
    const dist = halfH / Math.tan(((FOV / 2) * Math.PI) / 180) + ez;
    for (const camera of [c.persp, c.ortho]) { camera.up.set(0, 0, 1); camera.position.copy(centre).addScaledVector(d, dist); camera.lookAt(centre); }
    c.ortho.zoom = 1; setOrtho(c, halfH);
    c.controls.target.copy(centre); c.controls.update(); c.request();
    adjustText(c);
  };

  useEffect(() => {
    const canvas = cv.current!, el = box.current!;
    const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); // PNG export reads the buffer
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const plan = new Plan3D(session, renderer.capabilities.getMaxAnisotropy(), props.plan);
    const persp = new PerspectiveCamera(FOV, 1, 0.1, 5000), ortho = new OrthographicCamera(-1, 1, 1, -1, -5000, 5000);
    persp.up.set(0, 0, 1); ortho.up.set(0, 0, 1);
    const controls = new OrbitControls(projection === 'parallel' ? ortho : persp, canvas);
    controls.enableDamping = false; controls.screenSpacePanning = true; controls.zoomToCursor = true;
    let raf = 0;
    const c: Ctx = {
      renderer, plan, persp, ortho, controls, projection, halfH: 10,
      request: () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => renderer.render(plan.scene, cam(c))); },
    };
    ctx.current = c;
    (window as unknown as { __view3d?: Ctx }).__view3d = c; // console inspection (draw calls, frame time)
    controls.addEventListener('change', c.request);
    let adj = 0;
    controls.addEventListener('change', () => { cancelAnimationFrame(adj); adj = requestAnimationFrame(() => adjustText(c)); });

    const size = () => {
      const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
      renderer.setSize(w, h, false); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      persp.aspect = w / h; persp.updateProjectionMatrix(); setOrtho(c, c.halfH); c.request();
    };
    const ro = new ResizeObserver(size); ro.observe(el); size();

    plan.show(propsRef.current.levels);
    plan.setCutaway(wallCut);
    repaint(c);
    fit(c, propsRef.current.tabKey !== undefined && propsRef.current.tabKey !== 'replay' ? PLAN_DIR : AXON_DIR);
    const m = plan.levels.reduce((a, l) => a + l.model.furniture.length, 0), ch = plan.levels.reduce((a, l) => a + l.model.chairs.length, 0);
    setInfo(`${plan.levels.length} level${plan.levels.length > 1 ? 's' : ''} · ${m} furniture elements · ${ch} seats`);

    // Playhead: move the people; repaint the drapes at most every DRAPE_THROTTLE_MS when a layer follows the playhead.
    // Session data (analysis pass, run done): always repaint, throttled the same way.
    let lastDrape = 0, drapeTimer = 0;
    const drapeNow = () => { lastDrape = performance.now(); drapeTimer = 0; repaint(c); };
    const scheduleDrape = () => {
      if (drapeTimer) return;
      const wait = DRAPE_THROTTLE_MS - (performance.now() - lastDrape);
      if (wait <= 0) drapeNow(); else drapeTimer = window.setTimeout(drapeNow, wait);
    };
    const onReplay = () => {
      if (!flowActive.current) plan.updatePeople(session.replay.frame(), propsRef.current.layers.actors && !propsRef.current.plan);
      if (timeDependent(propsRef.current.layers)) scheduleDrape();
      c.request();
    };
    const offR = session.replay.onChange(onReplay);
    const offS = session.onChange(scheduleDrape);
    return () => {
      offR(); offS(); ro.disconnect(); cancelAnimationFrame(raf); cancelAnimationFrame(adj); clearTimeout(drapeTimer);
      controls.removeEventListener('change', c.request); controls.dispose();
      plan.dispose(); renderer.dispose(); renderer.forceContextLoss();
      ctx.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, props.plan]);

  // Layer / overlay change: repaint the drapes, report the legend (as the first 2D level does), move people.
  useEffect(() => {
    const c = ctx.current;
    if (c) repaint(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layersKey, props.design, props.vga, props.version]);

  // Animated flow: paint the flow planes and place people from the trajectory store on every tick (≤ 30 Hz).
  useEffect(() => {
    const c = ctx.current, f = props.flow;
    if (!c) return;
    if (!f || !props.flowOn) {
      flowActive.current = false;
      for (const l of c.plan.levels) l.flow.mesh.visible = false;
      c.plan.updatePeople(session.replay.frame(), propsRef.current.layers.actors); c.request();
      return;
    }
    flowActive.current = true;
    const grey = new Color(STAYING), pc = PURPOSE_COLOUR.map((x) => new Color(x));
    let last = 0;
    const sync = (force = false) => {
      const now = performance.now();
      if (!force && now - last < 33) return;
      last = now;
      const ov = f.overlay(), shown = propsRef.current.levels;
      // Screen px per metre now: flow lines keep at least 2 screen px however far the camera is (R2F9c).
      const el = box.current, hpx = Math.max(1, el?.clientHeight ?? 600);
      const ppm = c.projection === 'parallel' ? hpx / (2 * c.halfH / c.ortho.zoom) : hpx / (2 * c.persp.position.distanceTo(c.controls.target) * Math.tan(((FOV / 2) * Math.PI) / 180));
      for (const l of c.plan.levels) if (shown.includes(l.index)) l.flow.paint(session.plan, l.index, ov, ppm); else l.flow.mesh.visible = false;
      const st = f.store;
      if (st) c.plan.updatePeople(frameAt(st, f.clock.t), true, (id, s) => (s >= 1 && s <= 5 ? pc[purposeAt(st, f.clock.t, id)] ?? grey : grey));
      else c.plan.updatePeople(session.replay.frame(), false);
      c.request();
    };
    sync(true);
    const off = f.onTick(() => sync()), release = holdVisible(f.clock, box.current);
    return () => { off(); release(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.flow, props.flowOn, session, props.levels.join(',')]);

  // Level isolate / stack.
  const levelKey = props.levels.join(',');
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.plan.show(props.levels);
    repaint(c);
    fit(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelKey]);

  // Projection switch: carry the view over (same target and direction, same visible height).
  useEffect(() => {
    const c = ctx.current;
    if (!c || c.projection === projection) return;
    const from = cam(c), dir = from.position.clone().sub(c.controls.target), dist = dir.length();
    const t = Math.tan(((FOV / 2) * Math.PI) / 180);
    if (projection === 'parallel') {
      c.ortho.position.copy(from.position); c.ortho.zoom = 1; setOrtho(c, dist * t);
    } else {
      const halfH = c.halfH / c.ortho.zoom;
      c.persp.position.copy(c.controls.target).addScaledVector(dir.normalize(), halfH / t);
    }
    c.projection = projection;
    c.controls.object = cam(c);
    cam(c).lookAt(c.controls.target);
    c.controls.update(); c.request();
  }, [projection]);

  // Finding pin: centre on it, closer in.
  useEffect(() => {
    const c = ctx.current, f = props.focus;
    if (!c || !f) return;
    const lv = c.plan.levels.find((l) => l.model.id === f.level);
    if (!lv) return;
    // Translate only (R2F9a): eye and target move by the same vector, so the view direction and the +z up-vector stay
    // exactly as the preset left them; closer in by zoom (parallel) or by sliding along the same direction (perspective).
    const target = new Vector3(f.point[0], f.point[1], lv.model.z), delta = target.clone().sub(c.controls.target);
    c.persp.position.add(delta); c.ortho.position.add(delta);
    const pd = c.persp.position.clone().sub(target), dist = Math.min(pd.length(), 30);
    c.persp.position.copy(target).addScaledVector(pd.normalize(), dist);
    c.ortho.zoom = Math.max(c.ortho.zoom, c.halfH / 12);
    c.ortho.updateProjectionMatrix();
    c.controls.target.copy(target); c.controls.update();
    const camNow = cam(c); camNow.updateMatrixWorld();
    const bad = cameraCheck(camNow, target);
    if (bad) { console.warn(`3D focus: ${bad}; refitting`); fit(c, AXON_DIR); }
    c.request();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus?.key]);

  const preset = (p: Preset) => { const c = ctx.current; if (c) fit(c, p === 'plan' ? PLAN_DIR : AXON_DIR); };
  // Tab change: the tab's own preset (question and Flow tabs read the floor from above; Replay is axon) (R2F9b).
  useEffect(() => { if (props.tabKey !== undefined) preset(props.tabKey === 'replay' ? 'axon' : 'plan'); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [props.tabKey]);
  useEffect(() => { setWallCut(!!props.cutaway); }, [props.cutaway]);
  useEffect(() => { const c = ctx.current; if (!c) return; c.plan.setCutaway(wallCut); c.request(); }, [wallCut]);
  const png = () => {
    const c = ctx.current; if (!c) return;
    c.renderer.render(c.plan.scene, cam(c));
    downloadCanvasPng(`${(props.plan ?? session.plan).id}-3d.png`, c.renderer.domElement);
  };

  return (
    <div className="view3d" style={{ height: props.height }}>
      <div className="view3d-bar">
        <div className="seg small" aria-label="camera preset">
          <button onClick={() => preset('plan')} title="Top-down, +y up the screen">plan</button>
          <button onClick={() => preset('axon')} title="Isometric from the south-west">axon</button>
          <button onClick={() => { const c = ctx.current; if (c) { fit(c); setFlash((n) => n + 1); } }} title="Fit the shown levels, same direction">fit</button>
        </div>
        <div className="seg small" aria-label="projection">
          <button className={projection === 'parallel' ? 'on' : ''} onClick={() => setProjection('parallel')} title="Parallel projection: lengths read true at any depth">parallel</button>
          <button className={projection === 'perspective' ? 'on' : ''} onClick={() => setProjection('perspective')}>perspective</button>
        </div>
        <button onClick={png}>3D PNG</button>
          <label><input type="checkbox" checked={wallCut} onChange={e=>setWallCut(e.target.checked)} /> Cutaway walls</label>
        <span className="muted">{info} · drag = orbit · right-drag = pan · wheel = zoom</span>
        <span className="caption3d">{hasNativeGround ? 'Green translucent native surfaces retain actual source Z within the ground review band; room drapes are datum references, not proof of walkability. ' : ''}{referenceCores(props.plan ?? session.plan, (props.plan ?? session.plan).levels[0]?.id ?? '') ? 'Core locations traced from the source plan; stair treads schematic.' : 'Core footprints without source geometry are schematic.'}{(props.plan ?? session.plan).levels.length>1 ? ' Stair preference counts the represented levels only.' : ''}</span>
      </div>
      <div ref={box} className={`view3d-box${flash ? ' flash' : ''}`} onAnimationEnd={() => setFlash(0)}><canvas ref={cv} />{props.overlay}</div>
    </div>
  );
}
