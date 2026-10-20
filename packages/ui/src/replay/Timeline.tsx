// Timeline + replay controls (spec §3.2): scrub anywhere in the run (inside the 600 s ring = instant, outside = worker
// re-simulation from the nearest keyframe), play / pause at a chosen speed, step one frame. The track shows the ring
// (frames held in the UI), keyframes, and snapshot ticks.
import { useEffect, useRef, useState } from 'react';
import { hhmm } from '../charts/core';

const hhmmss = (s: number) => `${hhmm(s)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
import { INK, SERIES } from '../view/theme';
import type { Replay } from './Replay';

const SPEEDS = [1, 10, 60, 300, 1200];

export function Timeline({ replay, duration_s, start_s, snapshots, disabled }: { replay: Replay; duration_s: number; start_s: number; snapshots: number[]; disabled?: boolean }) {
  const [, force] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(60);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  useEffect(() => replay.onChange(() => force((n) => n + 1)), [replay]);
  useEffect(() => { if (disabled) setPlaying(false); }, [disabled]);

  // Playback loop: advance by speed × wall time ÷ frame interval, one request in flight at a time.
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), owed = 0, inFlight = false, stop = false;
    const tick = (now: number) => {
      if (stop) return;
      const fdt = replay.info().frame_dt_s || 0.5;
      owed += (speedRef.current * (now - last)) / 1000 / fdt; last = now;
      const n = Math.floor(owed);
      if (n > 0 && !inFlight) {
        owed -= n; inFlight = true;
        const before = replay.time();
        replay.advance(n).then(() => {
          inFlight = false;
          if (replay.time() === before && replay.info().ended) setPlaying(false); // end of the run
        }, () => { inFlight = false; setPlaying(false); });
      }
      if (inFlight) owed = Math.min(owed, 4 * speedRef.current); // do not pile up while the worker re-simulates
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { stop = true; cancelAnimationFrame(raf); };
  }, [playing, replay]);

  const t = replay.time(), ring = replay.ring(), kfs = replay.keyframes();
  const pct = (x: number) => `${(100 * Math.max(0, Math.min(1, x / Math.max(1e-9, duration_s))))}%`;

  const seekTo = async (ts: number) => {
    setPlaying(false);
    setBusy(true);
    try { await replay.seek(Math.max(0, Math.min(duration_s, ts))); } finally { setBusy(false); }
  };
  const timeAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(((clientX - r.left) / r.width) * duration_s * 2) / 2;
  };

  return (
    <div className={`timeline${disabled ? ' off' : ''}`}>
      <div className="tl-controls">
        <button className="primary" disabled={disabled} onClick={() => setPlaying(!playing)} aria-label={playing ? 'pause' : 'play'}>{playing ? '❚❚ pause' : '▶ play'}</button>
        <button disabled={disabled || playing} onClick={() => replay.advance(1)} title="one frame (0.5 s) forward">+1 frame</button>
        <label>speed <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>{SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}</select></label>
        <span className="clock">{Number.isFinite(t) ? hhmmss(start_s + t) : '--:--'}<small>{Number.isFinite(t) ? ` · t = ${t.toFixed(1)} s` : ''}</small></span>
        {busy && <span className="muted">re-simulating from keyframe…</span>}
        {drag !== null && !busy && <span className="muted">seeking…</span>}
      </div>
      <div ref={track} className="tl-track"
        onPointerDown={(e) => { if (disabled) return; (e.target as HTMLElement).setPointerCapture(e.pointerId); setDrag(timeAt(e.clientX)); }}
        onPointerMove={(e) => { if (drag !== null) setDrag(timeAt(e.clientX)); }}
        onPointerUp={(e) => { if (drag === null) return; const ts = timeAt(e.clientX); setDrag(null); void seekTo(ts); }}>
        <div className="tl-rail" />
        {Number.isFinite(ring.t0_s) && <div className="tl-ring" style={{ left: pct(ring.t0_s), width: `calc(${pct(ring.t1_s)} - ${pct(ring.t0_s)})` }} title="frames held in the replay ring (instant scrub)" />}
        {kfs.length <= 180 && kfs.map((k) => <div key={k.index} className="tl-kf" style={{ left: pct(k.t_s) }} />)}
        {snapshots.map((s) => <div key={s} className="tl-snap" style={{ left: pct(s), background: SERIES[1] }} title={`snapshot ${hhmm(start_s + s)}`} />)}
        <div className="tl-head" style={{ left: pct(drag ?? (Number.isFinite(t) ? t : 0)), background: INK.primary }} />
        <div className="tl-ticks">{Array.from({ length: Math.floor(duration_s / 3600) + 1 }, (_, h) => h * 3600).map((s) => <span key={s} style={{ left: pct(s) }}>{hhmm(start_s + s)}</span>)}</div>
      </div>
      <div className="tl-key"><span><i className="k-ring" />in-memory ring (600 s)</span>{kfs.length <= 180 && <span><i className="k-kf" />keyframes (60 s)</span>}<span><i className="k-snap" style={{ background: SERIES[1] }} />observer snapshots</span></div>
    </div>
  );
}
