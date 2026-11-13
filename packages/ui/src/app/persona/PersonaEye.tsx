import { useEffect, useRef, useState } from 'react';
import { AmbientLight, CanvasTexture, Color, DirectionalLight, Mesh, MeshLambertMaterial, NearestFilter, PerspectiveCamera, Scene, Sprite, SpriteMaterial, SRGBColorSpace, WebGLRenderer } from 'three';
import type { RunSession } from '../session';
import { buildLevelModel } from '../../view3d/model';
import { buildLevelMeshes } from '../../view3d/geometry';
import { drawPixelPerson } from '../landing/pixelPeople';
import { poseAt, type Pose } from './data';
import { useReducedMotion } from './useReducedMotion';

/** Geometry and recorded camera pose only; no gaze analysis required. */
export default function PersonaEye({ session, pose, time }: { session: RunSession; pose: Pose | null; time: number }) {
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600), [error, setError] = useState('');
  const draw = useRef<((p: Pose) => void) | null>(null);
  const reducedMotion = useReducedMotion(), reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const level = pose?.level ?? -1;
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(box.current); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const canvas = cv.current;
    if (!canvas || level < 0 || !session.plan.levels[level]) return;
    let renderer: WebGLRenderer;
    try { renderer = new WebGLRenderer({ canvas, antialias: true }); setError(''); }
    catch { setError('The eye-level view is unavailable on this device. You can still follow the person on the plan.'); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new Scene(); scene.background = new Color('#f5f4ef');
    scene.add(new AmbientLight(0xffffff, 2));
    const sun = new DirectionalLight(0xffffff, 2); sun.position.set(30, -40, 60); scene.add(sun);
    const model = buildLevelModel(session.plan, session.rawPlan, level), resources: { dispose(): void }[] = [];
    for (const part of buildLevelMeshes(model)) {
      const material = new MeshLambertMaterial({ color: part.key === 'furniture' ? '#c7c5b9' : part.key === 'slab' ? '#e7e4db' : '#f3f1eb', transparent: part.key === 'glass', opacity: part.key === 'glass' ? 0.28 : 1 });
      const mesh = new Mesh(part.geometry, material); scene.add(mesh); resources.push(part.geometry, material);
    }
    const sprites = new Map<number, { sprite: Sprite; texture: CanvasTexture; ctx: CanvasRenderingContext2D }>();
    draw.current = p => {
      if (p.level !== level) return;
      const w = Math.max(240, box.current?.clientWidth ?? 600), h = 420;
      renderer.setSize(w, h, false);
      const camera = new PerspectiveCamera(2 * Math.atan(Math.tan(Math.PI / 4) / (w / h)) * 180 / Math.PI, w / h, 0.04, 300);
      camera.up.set(0, 0, 1);
      const eye = p.state === 6 ? 1.2 : 1.6;
      camera.position.set(p.x, p.y, eye); camera.lookAt(p.x + Math.cos(p.heading), p.y + Math.sin(p.heading), eye);
      for (const item of sprites.values()) item.sprite.visible = false;
      const frame = session.replay.frame();
      for (let id = 0; 2 + id * 6 + 5 < frame.length; id++) {
        const other = poseAt(frame, id);
        if (!other || id === p.id || other.level !== level) continue;
        let item = sprites.get(id);
        if (!item) {
          const c = document.createElement('canvas'); c.width = 32; c.height = 40;
          const ctx = c.getContext('2d')!, texture = new CanvasTexture(c); texture.colorSpace = SRGBColorSpace; texture.magFilter = NearestFilter; texture.minFilter = NearestFilter;
          const material = new SpriteMaterial({ map: texture, transparent: true, alphaTest: 0.1 });
          const sprite = new Sprite(material); scene.add(sprite); resources.push(texture, material);
          item = { sprite, texture, ctx }; sprites.set(id, item);
        }
        item.ctx.clearRect(0, 0, 32, 40); drawPixelPerson(item.ctx, 16, 34, id, session.replay.time(), !reducedMotionRef.current && (other.state === 1 || other.state === 2), 1.8);
        item.texture.needsUpdate = true; item.sprite.visible = true;
        const h = other.state === 6 ? 1.2 : 1.7;
        item.sprite.position.set(other.x, other.y, h / 2); item.sprite.scale.set(h * 0.8, h, 1);
      }
      renderer.render(scene, camera);
    };
    // React reuses this canvas across floors and effect retries. Dispose GPU resources,
    // but do not deliberately lose its context: a replacement renderer would inherit that loss.
    return () => { draw.current = null; for (const r of resources) r.dispose(); renderer.dispose(); };
  }, [session, level]);
  useEffect(() => { if (pose) draw.current?.(pose); }, [pose, time, width, reducedMotion]);
  return <figure className="persona-eye" ref={box}><canvas ref={cv} style={{ display: pose && !error ? 'block' : 'none', width: '100%', height: 420 }} role="img" aria-label="Replay from the selected person's eye level" />
    {(!pose || error) && <p className="persona-unavailable">{error || 'This person is outside the plan or travelling between floors at this moment.'}</p>}
    <figcaption>Through their eyes · recorded heading · illustrative pixel characters</figcaption></figure>;
}
