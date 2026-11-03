import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { drawPlan, drawPlanLabels, drawWalls } from '../../layers/plan';
import { drawElements } from '../../layers/elements';
import { fitView, levelBox, toScreen, type View } from '../../view/transform';
import { COLOUR_ROLES } from '../../view/theme';
import { actorsAt, decodeHeroRecording, elapsedTime, type HeroActor, type HeroRecording } from './recording';
import { drawPlanPerson } from './pixelPeople';
import type { Hero3D } from './Hero3D';
import recordingUrl from './record.json?url';

export interface HeroCanvasHandle { followPerson(): void; focusReplay(): void }
interface Controls { time: number; playing: boolean; speed: number; selected: number; paths: boolean; closer: boolean; mode: 'plan' | '3d' }
interface Engine { redraw(): void; follow(direction?: number): void }
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const initialControls = (): Controls => ({ time: 165, playing: !reducedMotion(), speed: 4, selected: -1, paths: false, closer: false, mode: 'plan' });

/** Real recorded positions on the real plan; this presentation never starts a live simulation. */
export const HeroCanvas = forwardRef<HeroCanvasHandle, { className?: string }>(function HeroCanvas({ className = '' }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null), threeCanvas = useRef<HTMLCanvasElement>(null), scrub = useRef<HTMLInputElement>(null);
  const three = useRef<Hero3D | null>(null), engine = useRef<Engine | null>(null), playback = useRef<Controls>(initialControls());
  const visibleActors = useRef<(HeroActor & { screen: [number, number] })[]>([]);
  const [controls, setControls] = useState<Controls>(() => ({ ...playback.current }));
  const [recording, setRecording] = useState<HeroRecording | null>(null), [error, setError] = useState<string | null>(null), [attempt, setAttempt] = useState(0);
  const [threeLoading, setThreeLoading] = useState(false), [threeError, setThreeError] = useState<string | null>(null);
  const [people, setPeople] = useState(0), [scale, setScale] = useState(70);
  const helpId = useId(), demoId = useId();
  const update = useCallback((patch: Partial<Controls>) => {
    Object.assign(playback.current, patch); setControls({ ...playback.current }); engine.current?.redraw();
  }, []);
  useImperativeHandle(ref, () => ({
    followPerson() { engine.current?.follow(); (playback.current.mode === 'plan' ? canvas.current : threeCanvas.current)?.focus({ preventScroll: true }); },
    focusReplay() { scrub.current?.focus(); scrub.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' }); },
  }), []);

  useEffect(() => {
    const abort = new AbortController(); setError(null); setRecording(null);
    void fetch(recordingUrl, { signal: abort.signal }).then(response => {
      if (!response.ok) throw new Error('The recorded example could not be downloaded.');
      return response.json() as Promise<unknown>;
    }).then(raw => {
      const loaded = decodeHeroRecording(raw);
      if (!abort.signal.aborted) setRecording(loaded);
    }).catch((failure: unknown) => { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : 'The recorded example could not be loaded.'); });
    return () => abort.abort();
  }, [attempt]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => { if (media.matches) update({ playing: false }); };
    media.addEventListener('change', changed); return () => media.removeEventListener('change', changed);
  }, [update]);

  useEffect(() => {
    const target = canvas.current, ctx = target?.getContext('2d');
    if (!recording || !target || !ctx) return;
    const base = document.createElement('canvas'), baseContext = base.getContext('2d');
    if (!baseContext) return;
    const level = recording.plan.levels[0].id, box = levelBox(recording.plan, level);
    let width = 0, height = 0, view: View | null = null, last = 0, publishedAt = 0, frameId = 0, dirty = true, lastCount = -1;
    let closer = playback.current.closer;
    function staticDraw() {
      if (!target || !ctx || !baseContext) return;
      const rect = target.getBoundingClientRect(); width = rect.width; height = rect.height;
      if (!(width > 0) || !(height > 0)) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      target.width = base.width = Math.round(width * dpr); target.height = base.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); baseContext.setTransform(dpr, 0, 0, dpr, 0, 0);
      view = fitView(box, width, Math.max(80, height - 55), 3); view.oy += 25 / view.scale;
      closer = playback.current.closer;
      if (closer) {
        const selected = visibleActors.current.find(actor => actor.id === playback.current.selected);
        const cx = selected?.x ?? (box.x0 + box.x1) / 2, cy = selected?.y ?? (box.y0 + box.y1) / 2;
        view.scale *= 1.5; view.ox = cx - width / 2 / view.scale; view.oy = cy + height / 2 / view.scale;
      }
      baseContext.fillStyle = '#fff'; baseContext.fillRect(0, 0, width, height);
      const options = { labels: false, targets: false, conventions: true };
      drawPlan(baseContext, view, recording!.plan, level, options); drawElements(baseContext, view, recording!.plan, level);
      drawWalls(baseContext, view, recording!.plan, level, options); drawPlanLabels(baseContext, view, recording!.plan, level, { halo: true, keyTiers: false });
      setScale(10 * view.scale); three.current?.resize(width, height); dirty = true;
    }
    function draw() {
      if (!ctx || !view || !width || !height) return;
      const current = playback.current;
      if (current.closer !== closer) { staticDraw(); three.current?.setCloser(current.closer); }
      ctx.clearRect(0, 0, width, height); ctx.drawImage(base, 0, 0, width, height);
      const actors = actorsAt(recording!, current.time), frameIndex = Math.min(recording!.frames.length - 1, Math.floor(current.time / recording!.frameInterval));
      if (current.paths || current.selected >= 0) {
        ctx.save(); ctx.lineWidth = current.selected >= 0 ? 1.5 : 1; ctx.strokeStyle = COLOUR_ROLES.flowLine.line; ctx.globalAlpha = current.selected >= 0 ? .75 : .42;
        for (const actor of actors) {
          if (current.selected >= 0 && actor.id !== current.selected) continue;
          ctx.beginPath(); let start = true;
          for (let i = Math.max(0, frameIndex - (current.selected >= 0 ? 120 : 36)); i <= frameIndex; i += 2) {
            const frame = recording!.frames[i], o = 2 + actor.id * 6;
            if (actor.id >= Number(frame[1]) || !frame[o + 5] || frame[o + 2] !== 0) { start = true; continue; }
            const point = toScreen(view, Number(frame[o]), Number(frame[o + 1]));
            if (start) { ctx.moveTo(...point); start = false; } else ctx.lineTo(...point);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
      visibleActors.current = actors.map(actor => ({ ...actor, screen: toScreen(view!, actor.x, actor.y) })).sort((a, b) => a.screen[1] - b.screen[1]);
      for (const actor of visibleActors.current) {
        if (actor.id === current.selected) { ctx.beginPath(); ctx.arc(...actor.screen, 11, 0, Math.PI * 2); ctx.strokeStyle = '#bf462d'; ctx.lineWidth = 1.5; ctx.stroke(); }
        drawPlanPerson(ctx, ...actor.screen, actor.id, actor.heading, actor.speed > .05 && actor.state <= 2, current.time, closer ? 1.25 : 1);
      }
      if (current.mode === '3d' && three.current) { three.current.update(actors, current.time, current.selected); three.current.render(); }
      if (actors.length !== lastCount) { lastCount = actors.length; setPeople(actors.length); }
    }
    engine.current = {
      redraw() { dirty = true; },
      follow(direction = 0) {
        const actors = visibleActors.current;
        if (!actors.length) return;
        const currentIndex = actors.findIndex(actor => actor.id === playback.current.selected);
        const actor = direction ? actors[(Math.max(0, currentIndex) + direction + actors.length) % actors.length]
          : actors.find(person => person.speed > .05 && person.state <= 2) ?? actors[0];
        update({ selected: actor.id });
      },
    };
    const observer = new ResizeObserver(staticDraw); observer.observe(target); staticDraw();
    function tick(now: number) {
      const current = playback.current;
      if (last && current.playing && !document.hidden) current.time = (current.time + Math.min(.08, (now - last) / 1000) * current.speed) % recording!.duration;
      last = now;
      if (!document.hidden && (current.playing || dirty)) { draw(); dirty = false; }
      if (current.playing && now - publishedAt >= 100 && !document.hidden) { setControls({ ...current }); publishedAt = now; }
      frameId = requestAnimationFrame(tick);
    }
    frameId = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frameId); observer.disconnect(); engine.current = null; visibleActors.current = []; three.current?.dispose(); three.current = null; };
  }, [recording, update]);

  useEffect(() => {
    if (controls.mode !== '3d' || !recording) { three.current?.setVisible(false); setThreeLoading(false); return; }
    let cancelled = false;
    if (three.current) { three.current.setVisible(true); engine.current?.redraw(); return; }
    setThreeLoading(true); setThreeError(null);
    void import('./Hero3D').then(({ createHero3D }) => {
      if (cancelled || !threeCanvas.current) return;
      const renderer = createHero3D(threeCanvas.current, recording.plan, recording.rawPlan, selected => update({ selected }), () => engine.current?.redraw());
      three.current = renderer;
      const rect = threeCanvas.current.getBoundingClientRect(); renderer.resize(rect.width, rect.height);
      renderer.setCloser(playback.current.closer); renderer.setVisible(true); engine.current?.redraw();
    }).catch(() => {
      if (cancelled) return;
      setThreeError('3D is unavailable on this device. You can still explore the plan and recording.'); update({ mode: 'plan' });
    }).finally(() => { if (!cancelled) setThreeLoading(false); });
    return () => { cancelled = true; };
  }, [controls.mode, recording, update]);

  const findPerson = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [...visibleActors.current].reverse().find(actor => Math.hypot(actor.screen[0] - (event.clientX - rect.left), actor.screen[1] - (event.clientY - rect.top)) < 14);
  };
  const keys = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); engine.current?.follow(); }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); engine.current?.follow(event.key === 'ArrowRight' ? 1 : -1); }
    if (event.key === 'Escape') update({ selected: -1 });
  };
  return <section className={`landing-demo ${className}`} id="hero-demo" aria-label="Recorded Seagram simulation">
    <div className="landing-demo-heading"><span><strong>Seagram</strong><span className="landing-dot-separator">/</span>ARCH540 · Option A</span>
      <div className="landing-view-switch" role="group" aria-label="View mode">{(['plan', '3d'] as const).map(mode => <button type="button" key={mode} disabled={!recording || threeLoading} aria-pressed={controls.mode === mode} onClick={() => update({ mode })}>{mode === 'plan' ? 'Plan' : '3D'}</button>)}</div>
    </div>
    <div className="landing-drawing" id={demoId}>
      <canvas ref={canvas} className="landing-plan-canvas" style={{ visibility: controls.mode === '3d' ? 'hidden' : undefined }} tabIndex={controls.mode === 'plan' ? 0 : -1} role="img" aria-label="Seagram floor plan with recorded people" aria-describedby={helpId} onClick={event => { const actor = findPerson(event); if (actor) update({ selected: actor.id }); }} onMouseMove={event => { event.currentTarget.style.cursor = findPerson(event) ? 'pointer' : 'default'; }} onKeyDown={keys} />
      <canvas ref={threeCanvas} className="landing-three-canvas" hidden={controls.mode !== '3d'} tabIndex={controls.mode === '3d' ? 0 : -1} role="img" aria-label="3D cutaway with full-body recorded people; drag to orbit and scroll to zoom" aria-describedby={helpId} onKeyDown={keys} />
      <span id={helpId} className="landing-sr-only">Press Enter to follow a moving person, left or right arrow to choose another, and Escape to stop following. Playback controls follow the drawing.</span>
      {(!recording || threeLoading) && <div className="landing-loading" role="status">{error ? <><p>{error}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button></> : threeLoading ? 'Opening the 3D model…' : 'Loading the recorded simulation…'}</div>}
      <div className="landing-canvas-tools"><button type="button" disabled={!recording} aria-pressed={controls.paths} hidden={controls.mode === '3d'} onClick={() => update({ paths: !controls.paths })}>{controls.paths ? 'Hide paths' : 'Show paths'}</button><button type="button" disabled={!recording} aria-pressed={controls.closer} onClick={() => update({ closer: !controls.closer })}>{controls.closer ? 'Whole floor' : 'Closer look'}</button></div>
      {controls.selected >= 0 && <div className="landing-person-note" aria-live="polite"><span><strong>Person {String(controls.selected + 1).padStart(2, '0')}</strong><small>Following a recorded journey</small></span><button type="button" onClick={() => update({ selected: -1 })} aria-label="Stop following person"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg></button></div>}
      <div className="landing-click-hint">{controls.mode === '3d' ? 'Drag to orbit · scroll to zoom' : controls.selected >= 0 ? 'The line traces their last minute.' : 'Pick a person. Follow their day.'}</div>
      {controls.mode === 'plan' && <div className="landing-scale"><span style={{ width: scale }} />10 m</div>}
    </div>
    {threeError && <p className="landing-view-error" role="status">{threeError}</p>}
    <div className="landing-replay"><button type="button" className="landing-play" disabled={!recording} onClick={() => update({ playing: !controls.playing })} aria-label={controls.playing ? 'Pause simulation' : 'Play simulation'}><svg viewBox="0 0 20 20" aria-hidden="true"><path d={controls.playing ? 'M7 5v10M13 5v10' : 'm7 4 8 6-8 6z'} /></svg></button>
      <output aria-label="Elapsed time">{elapsedTime(controls.time)}</output><input ref={scrub} type="range" min={0} max={480} step={.1} value={controls.time} disabled={!recording} aria-label="Simulation time" aria-valuetext={elapsedTime(controls.time)} aria-controls={demoId} onChange={event => update({ time: Number(event.target.value), playing: false })} /><span className="landing-duration">08:00</span>
      <button type="button" disabled={!recording} aria-label={`Playback speed ${controls.speed} times; change speed`} onClick={() => update({ speed: controls.speed === 4 ? 1 : controls.speed === 1 ? 8 : 4 })}>{controls.speed}×</button>
      <button type="button" disabled={!recording} aria-label="Restart simulation" onClick={() => update({ time: 0, playing: true })}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7a7 7 0 1 1-1 6M4 3v5h5" /></svg></button>
    </div>
    <div className="landing-demo-caption"><span><i aria-hidden="true" />{recording ? `${people} people on the floor` : 'Example scenario'}</span><span>Scripted 8-minute example · recorded simulation</span></div>
  </section>;
});
