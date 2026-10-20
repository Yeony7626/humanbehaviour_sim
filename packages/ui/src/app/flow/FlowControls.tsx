// Controls, big clock and legend of the animated flow views (P6 legibility fix, owner 2026-10-19).
import { useEffect, useRef, useState } from 'react';
import { hhmm } from '../../charts/core';
import { fmt } from '../../charts/format';
import { DASH_MPS, LINE_MAX_M, MIN_SHARE, MIN_SHARE_ALL, PURPOSE_KEYS, RIBBON_MAX_M, TRAIL_S, minShareOf } from '../../layers/movement';
import { FLOW_INK, FLOW_LINE, RAMP } from '../../view/theme';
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
        <label title={`draw down to ${MIN_SHARE_ALL * 100} % of the scale top in the peak-hour and whole-day views (default ${MIN_SHARE * 100} %)`}><input type="checkbox" checked={!!S.all} onChange={(e) => c.setShow({ all: e.target.checked })} />all (≥ {MIN_SHARE_ALL * 100} %)</label>
        {/* The state lives on the (shared) clock: emit so every bar on this controller re-renders, A/B included. */}
        <label title="dashes move in the direction of travel at a constant 1.34 m/s of plan; off = still lines (for PNGs); the chevrons show direction either way"><input type="checkbox" checked={ck.dashes} onChange={(e) => { ck.set({ dashes: e.target.checked }); c.emit(); }} />moving dashes</label>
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

/**
 * Clock of the flow views (P6 review round 1, V4 / A11): the big clock only while something on the plan is at the clock
 * (the time-lapse "so far", or walker trails); a peak-hour or whole-day map is a time average, so it gets a 12 px window
 * badge instead. `inline` puts it in a toolbar (A|B: one shared stamp) rather than over the plan's top-right corner.
 */
export function FlowClock({ c, start_s, note, inline }: { c: FlowController; start_s: number; note?: string; inline?: boolean }) {
  useFlowState(c);
  const el = useRef<HTMLDivElement>(null), big = c.bigClock();
  c.startS = start_s;
  useEffect(() => {
    if (!big) return;
    const upd = () => { if (el.current?.firstChild) el.current.firstChild.textContent = hhmm(start_s + c.clock.t); };
    upd();
    return c.clock.onChange(upd);
  }, [c, start_s, big]);
  if (!big) return <div className={`flowbadge${inline ? ' inline' : ''}`}>{c.windowBadge()}</div>;
  return <div className={`flowclock${inline ? ' inline' : ''}`} ref={el}><span>--:--</span>{note && <small>{note}</small>}</div>;
}

export function FlowLegend({ c, start_s }: { c: FlowController; start_s: number }) {
  useFlowState(c);
  const v = c.view(), sc = c.scale(v), S = c.show;
  if (!v && !c.store) return <div className="legendbar"><span className="lg muted">Flow appears when the run set is done (peak hour / whole day) and the replay seed is done (time-lapse, trails).</span></div>;
  const unit = v?.per === 'hour' ? 'people / h' : v?.per === 'day' ? 'people / day' : 'people so far', ms = minShareOf(v, S);
  const src = !v ? '' : v.window === 'clock' ? `seed ${c.clockFlow?.seed}, from ${hhmm(start_s)} to the clock (lines: completed 5-min bins; doors and ribbons exact to the second); widths on that seed's whole-day scale, so they grow as the day plays`
    : `mean of ${v.n} seed${v.n > 1 ? 's' : ''} [${v.seeds.join(', ')}]${v.n > 1 ? ', door and ribbon numbers mean ± 95 % CI' : ' (single seed, no CI)'}, ${v.window === 'peak' ? `${hhmm(start_s + v.t0)}–${hhmm(start_s + v.t1)}, busiest 60 min of walking` : `${hhmm(start_s + v.t0)}–${hhmm(start_s + v.t1)}`}`;
  const sample = (u: number) => <span key={u}><i className="wline" style={{ height: Math.max(1, u * 9), background: FLOW_LINE, opacity: 0.35 + 0.6 * Math.sqrt(u) }} />{fmt(u * sc.flowMax, 0)}</span>;
  return (
    <div className="legendbar flowlegend">
      {v && (S.lines || S.doors) && sc.flowMax > 0 && (<>
        <span className="lg"><span className="dirkey"><i className="wline" style={{ height: 4, background: FLOW_LINE }} /><b style={{ color: FLOW_LINE }}>▶</b></span>direction of travel · <b style={{ color: FLOW_LINE }}>⇉</b> two directions side by side (keep right)</span>
        <span className="lg">{unit}: {[0.25, 0.5, 1].map(sample)}<span className="muted">width ∝ people (linear; the top is {fmt(LINE_MAX_M, 2)} m wide on the plan, under the wall weight); darker = more; lines = people entering each 2 m cell per heading (45° sectors, along the measured mean heading, clipped at walls); under {fmt(ms * 100, 0)} % of the top ({fmt(ms * sc.flowMax, 1)}) not drawn{ms > MIN_SHARE_ALL ? ' (tick “all” for 3 %)' : ''}; dashes move at a constant {DASH_MPS} m/s, not volume</span></span>
        {S.doors && <span className="lg"><i className="wline" style={{ height: 4, background: FLOW_INK[3] }} />door arrows: one in, one out of the named room, exact door crossings ({v?.per === 'hour' ? 'crossings/h, with p/min per m of clear width' : v?.per === 'day' ? 'crossings/day' : 'crossings so far'}); labels: door code · clear width · room, side in the plan frame; the 6 busiest drawn doors, at most 4 per 200 px area; hover any door for the rest</span>}
      </>)}
      {v && S.ribbons && sc.ribbonMax > 0 && <span className="lg">ribbons: trips by room reached (includes open edges), from desk zones (○, desks grouped in squares of ≈ {c.plan ? fmt(zoneTile(c.plan), 0) : '–'} m); width ∝ trips (top {fmt(sc.ribbonMax, 0)} = {RIBBON_MAX_M} m); colour = destination</span>}
      {(S.trails || S.ribbons) && <span className="lg">{PURPOSE_KEYS.map((p) => <span key={p.p}><i className="dot" style={{ background: p.colour }} />{p.label}</span>)}<span><i className="dot" style={{ background: '#a8a69f' }} />staying (sitting / standing)</span></span>}
      {S.heat && c.clockFlow && <span className="lg chip">presence heat <span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${RAMP.blue.join(',')})`, opacity: S.lines ? 0.6 : 1 }} /><span>≥ {fmt(c.clockFlow.presenceMax / 3600, 2)} person-h/m² so far</span><span className="muted">fixed top = 98th percentile of the whole day (seed {c.clockFlow.seed}, 1 m cells); cells above it take the end colour (≥ max); {S.lines ? 'drawn at 35 % under the flow lines' : 'square-root scale'}</span></span>}
      {src && <span className="lg muted">{src}</span>}
      {S.trails && c.store && <span className="lg"><b>trails: seed {c.clockFlow?.seed}, live · lines: {v && v.window !== 'clock' ? `${v.n}-seed mean` : `seed ${c.clockFlow?.seed}, so far`}</b><span className="muted">trails = the last {c.clock.speed >= 60 ? `${fmt(1.5 * c.clock.speed, 0)} s (≈ 1.5 s of play at ${c.clock.speed}×)` : `${TRAIL_S} s`} of each walk at the clock, fading; lines and door arrows step back while trails are on</span></span>}
    </div>
  );
}
