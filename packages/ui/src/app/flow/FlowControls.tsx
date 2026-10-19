// Controls, big clock and legend of the animated flow views (P6 legibility fix, owner 2026-10-19).
import { useEffect, useRef, useState } from 'react';
import { hhmm } from '../../charts/core';
import { fmt } from '../../charts/format';
import { DASH_MPS, LINE_MAX_SHARE, MIN_SHARE, PURPOSE_KEYS, RIBBON_MAX_M, TRAIL_S } from '../../layers/movement';
import { FLOW_INK, RAMP } from '../../view/theme';
import { zoneTile } from '@behavior-sim/sim-core';
import { LAPSE_SPEEDS } from './clock';
import { downloadBlob } from '../../export/download';
import type { FlowController, FlowMode } from './controller';

/** Re-render on control / data changes of the controller (not on animation ticks). */
export function useFlowState(c: FlowController | null) {
  const [, force] = useState(0);
  useEffect(() => c?.onState(() => force((n) => n + 1)), [c]);
}

const winLabel = (c: FlowController, start_s: number, m: FlowMode) => {
  if (m === 'peak') return c.set ? `peak hour ${hhmm(start_s + c.set.peak.t0)}–${hhmm(start_s + c.set.peak.t1)}` : 'peak hour';
  if (m === 'day') return 'whole day';
  return `so far (seed ${c.clockFlow?.seed ?? '–'})`;
};

export function FlowBar({ c, start_s, compact, scope }: { c: FlowController; start_s: number; compact?: boolean; /** CSS selector of the element whose first canvas a video records. */ scope?: string }) {
  useFlowState(c);
  const ck = c.clock, S = c.show;
  const [, tick] = useState(0);
  // The scrubber follows the clock at ≤ 4 Hz (no per-frame React work).
  useEffect(() => { let last = 0; return ck.onChange(() => { const n = performance.now(); if (n - last > 250) { last = n; tick((x) => x + 1); } }); }, [ck]);
  const modes: FlowMode[] = ['peak', 'day', 'clock'];
  c.startS = start_s;
  const rec = useRef<MediaRecorder | null>(null);
  const [recOn, setRecOn] = useState(false);
  const record = () => {
    if (rec.current) { rec.current.stop(); return; }
    const cv = document.querySelector(`${scope ?? '.planwrap'} canvas`) as HTMLCanvasElement | null;
    if (!cv || typeof MediaRecorder === 'undefined') return;
    const chunks: Blob[] = [], mr = new MediaRecorder(cv.captureStream(30), { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm' });
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = () => { rec.current = null; c.recording = false; setRecOn(false); c.emit(); downloadBlob(`flow-time-lapse-${hhmm(start_s + ck.t).replace(':', '')}.webm`, new Blob(chunks, { type: 'video/webm' })); };
    rec.current = mr; c.recording = true; setRecOn(true); c.emit(); mr.start(500);
    if (!ck.playing) c.play(true);
  };
  return (
    <div className="flowbar">
      <div className="seg small" aria-label="flow window">
        {modes.map((m) => (
          <button key={m} className={c.mode === m ? 'on' : ''} disabled={m === 'clock' ? !c.clockFlow : !c.set}
            title={m === 'peak' ? 'busiest 60 min of walking (same clock hour for every seed): people per hour' : m === 'day' ? 'whole run window: people per day' : 'cumulative from the start of the day to the clock (replay seed): builds up as the time-lapse plays'}
            onClick={() => c.update({ mode: m })}>{winLabel(c, start_s, m)}</button>
        ))}
      </div>
      <div className="checks">
        {([['lines', 'flow lines'], ['doors', 'doors (arrows + counts)'], ['ribbons', 'destination ribbons'], ['trails', `walker trails (${TRAIL_S} s)`], ['heat', 'presence heat']] as const).map(([k, l]) => (
          <label key={k}><input type="checkbox" checked={S[k]} onChange={(e) => c.setShow({ [k]: e.target.checked })} />{l}</label>
        ))}
        <label title="dashes move in the direction of travel at a constant 1.34 m/s of plan; off = still lines (for PNGs)"><input type="checkbox" checked={ck.dashes} onChange={(e) => ck.set({ dashes: e.target.checked })} />moving dashes</label>
      </div>
      <div className="lapse">
        <button className="primary" disabled={!c.store} onClick={() => c.play(!ck.playing)}>{ck.playing ? '❚❚ pause' : '▶ day time-lapse'}</button>
        <label>speed <select value={ck.speed} onChange={(e) => ck.set({ speed: Number(e.target.value) })}>{LAPSE_SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}</select></label>
        <label><input type="checkbox" checked={ck.loop} onChange={(e) => ck.set({ loop: e.target.checked })} />loop</label>
        {!compact && <input className="scrub" type="range" min={0} max={ck.duration || 1} step={10} value={ck.t} disabled={!c.store} onChange={(e) => ck.set({ t: Number(e.target.value) })} aria-label="time-lapse clock" />}
        {!compact && <span className="muted">{hhmm(start_s + ck.t)}</span>}
        <button onClick={record} title="Record the plan canvas while the time-lapse plays (WebM video, clock stamped on the frame); click again to stop and save">{recOn ? '■ stop & save video' : '● record video'}</button>
      </div>
    </div>
  );
}

/** Large clock over the plan; updates its text directly on every tick. */
export function FlowClock({ c, start_s, note }: { c: FlowController; start_s: number; note?: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const upd = () => { if (el.current) el.current.firstChild!.textContent = hhmm(start_s + c.clock.t); };
    upd();
    return c.clock.onChange(upd);
  }, [c, start_s]);
  return <div className="flowclock" ref={el}><span>--:--</span>{note && <small>{note}</small>}</div>;
}

export function FlowLegend({ c, start_s }: { c: FlowController; start_s: number }) {
  useFlowState(c);
  const v = c.view(), sc = c.scale(v), S = c.show;
  if (!v && !c.store) return <div className="legendbar"><span className="lg muted">Flow appears when the run set is done (peak hour / whole day) and the replay seed is done (time-lapse, trails).</span></div>;
  const unit = v?.per === 'hour' ? 'people / h' : v?.per === 'day' ? 'people / day' : 'people so far';
  const src = !v ? '' : v.window === 'clock' ? `seed ${c.clockFlow?.seed}, from ${hhmm(start_s)} to the clock (lines: completed 5-min bins; doors and ribbons exact to the second); widths on that seed's whole-day scale, so they grow as the day plays`
    : `mean of ${v.n} seed${v.n > 1 ? 's' : ''} [${v.seeds.join(', ')}]${v.n > 1 ? ', door and ribbon numbers mean ± 95 % CI' : ' (single seed, no CI)'}, ${v.window === 'peak' ? `${hhmm(start_s + v.t0)}–${hhmm(start_s + v.t1)}, busiest 60 min of walking` : `${hhmm(start_s + v.t0)}–${hhmm(start_s + v.t1)}`}`;
  const sample = (u: number) => <span key={u}><i className="wline" style={{ height: Math.max(1, u * 9), background: FLOW_INK[Math.min(FLOW_INK.length - 1, Math.floor(Math.sqrt(u) * FLOW_INK.length))] }} />{fmt(u * sc.flowMax, 0)}</span>;
  return (
    <div className="legendbar flowlegend">
      {v && (S.lines || S.doors) && sc.flowMax > 0 && (
        <span className="lg">{unit}: {[0.25, 0.5, 1].map(sample)}<span className="muted">width ∝ people (linear; the top is {fmt(LINE_MAX_SHARE * 2, 2)} m wide on the plan); lines = people entering each 2 m cell per heading (45° sectors, drawn along the measured mean heading, keep-right: the two directions sit side by side); door arrows = exact door crossings; under {MIN_SHARE * 100} % of the top ({fmt(MIN_SHARE * sc.flowMax, 1)}) not drawn; dashes show direction at a constant {DASH_MPS} m/s, not volume</span></span>
      )}
      {v && S.ribbons && sc.ribbonMax > 0 && <span className="lg">ribbons: trips from desk zones (○, desks grouped in squares of ≈ {c.plan ? fmt(zoneTile(c.plan), 0) : '–'} m) to the room reached; width ∝ trips (top {fmt(sc.ribbonMax, 0)} = {RIBBON_MAX_M} m); colour = destination</span>}
      {(S.trails || S.ribbons) && <span className="lg">{PURPOSE_KEYS.map((p) => <span key={p.p}><i className="dot" style={{ background: p.colour }} />{p.label}</span>)}<span><i className="dot" style={{ background: '#a8a69f' }} />staying (sitting / standing)</span></span>}
      {S.heat && c.clockFlow && <span className="lg">presence so far <i className="ramp" style={{ background: `linear-gradient(90deg, ${RAMP.blue.join(',')})` }} />≥ {fmt(c.clockFlow.presenceMax / 3600, 2)} person-h per m² (fixed: 98th pct of the whole day, seed {c.clockFlow.seed}, 1 m cells)</span>}
      {src && <span className="lg muted">{src}</span>}
      {S.trails && c.store && <span className="lg muted">trails: last {TRAIL_S} s of each walk at the clock, replay seed {c.clockFlow?.seed} (1 s samples, linear between)</span>}
    </div>
  );
}
