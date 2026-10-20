// Controls, big clock and legend of the animated flow views (P6 legibility fix, owner 2026-10-19; visual review round 2:
// R2F2 disabled until the data exists, R2F3 time controls that visibly do something, R2F4 legend widths = plan widths).
import { useEffect, useRef, useState } from 'react';
import { hhmm } from '../../charts/core';
import { fmt } from '../../charts/format';
import { DASH_MPS, MIN_SHARE, MIN_SHARE_ALL, PURPOSE_KEYS, RIBBON_MAX_M, WORKSPACE_SHARE, lineAlpha, lineWidthPx, minShareOf } from '../../layers/movement';
import { FLOW_INK, FLOW_LINE, RAMP } from '../../view/theme';
import { zoneTile } from '@behavior-sim/sim-core';
import { LAPSE_SPEEDS } from './clock';
import { downloadBlob } from '../../export/download';
import { toast } from '../toast';
import type { FlowController, FlowMode } from './controller';

/** Re-render on control / data changes of the controller (not on animation ticks). */
export function useFlowState(c: FlowController | null) {
  const [, force] = useState(0);
  useEffect(() => c?.onState(() => force((n) => n + 1)), [c]);
}

const winLabel = (c: FlowController, start_s: number, m: FlowMode) => {
  if (m === 'peak') return c.set ? `peak hour ${hhmm(start_s + c.set.peak.t0)}–${hhmm(start_s + c.set.peak.t1)}` : 'peak hour';
  if (m === 'day') return 'whole day (per-hour mean)';
  return `so far (seed ${c.clockFlow?.seed ?? '–'})`;
};

/** "7.5 min", "20 s". */
export const durText = (s: number) => (s >= 90 ? `${fmt(s / 60, s % 60 ? 1 : 0)} min` : `${fmt(s, 0)} s`);
const READY_RUNSET = 'available when the run set finishes';
const READY_LAPSE = 'time-lapse ready when the replay seed finishes';

/** Toast text when the window switches to "so far" (R3-FIX1d). */
export const soFarToast = (c: FlowController, _start_s?: number) => `Now showing seed ${c.clockFlow?.seed ?? 1} counts so far, not the ${c.set?.n ?? 5}-seed mean`;

/** Peak ↔ day toggle chip (R3-FIX5c): "busiest link 41 → 35 /h (−15 %) · peak hour carries 11 % of the day vs 8.3 %
 *  for an average hour". */
export function toggleChip(c: FlowController, from: FlowMode, to: FlowMode): string {
  const pv = c.peakVsDay();
  if (!pv || from === 'clock' || to === 'clock' || from === to) return '';
  const [a, b] = from === 'peak' ? [pv.peak, pv.dayBest] : [pv.dayBest, pv.peak];
  const d = a > 0 ? (100 * (b - a)) / a : NaN;
  return `busiest link ${fmt(a, a < 10 ? 1 : 0)} → ${fmt(b, b < 10 ? 1 : 0)} /h${Number.isFinite(d) ? ` (${d >= 0 ? '+' : '−'}${fmt(Math.abs(d), 0)} %)` : ''} · peak hour carries ${fmt(100 * pv.share, 0)} % of the day vs ${fmt(100 * pv.hourShare, 1)} % for an average hour`;
}

/** Record the canvas(es) under `scope`: one canvas is captured directly; two or more (A|B) are composited side by side
 *  into one offscreen canvas first (R2F8d). Returns the stream and a stop function. */
function captureCanvases(scope: string): { stream: MediaStream; stop: () => void } | null {
  const cvs = [...document.querySelectorAll(`${scope} canvas`)] as HTMLCanvasElement[];
  if (!cvs.length) return null;
  if (cvs.length === 1) return { stream: cvs[0].captureStream(30), stop: () => {} };
  const out = document.createElement('canvas'), gap = 8;
  out.width = cvs.reduce((s, c) => s + c.width, 0) + gap * (cvs.length - 1); out.height = Math.max(...cvs.map((c) => c.height));
  const ctx = out.getContext('2d')!;
  let raf = 0;
  const draw = () => {
    ctx.fillStyle = '#fcfcfb'; ctx.fillRect(0, 0, out.width, out.height);
    let x = 0;
    for (const c of cvs) { ctx.drawImage(c, x, 0); x += c.width + gap; }
    raf = requestAnimationFrame(draw);
  };
  draw();
  return { stream: out.captureStream(30), stop: () => cancelAnimationFrame(raf) };
}

const ONLY_2D = 'shown in 2D only';

export function FlowBar({ c, start_s, compact, scope, dim3d, onNeed2d }: { c: FlowController; start_s: number; compact?: boolean; /** CSS selector of the element whose canvases a video records (all of them, side by side). */ scope?: string; /** 3D view: layers with no readable 3D renderer are greyed (R2F9d). */ dim3d?: boolean; /** Switch the App to the 2D plan (a click on a 2D-only layer in 3D, R3-FIX1b). */ onNeed2d?: () => void }) {
  useFlowState(c);
  const ck = c.clock, S = c.show;
  const [, tick] = useState(0);
  // The scrubber follows the clock at ≤ 4 Hz (no per-frame React work).
  useEffect(() => { let last = 0; return ck.onChange(() => { const n = performance.now(); if (n - last > 250) { last = n; tick((x) => x + 1); } }); }, [ck]);
  const modes: FlowMode[] = ['peak', 'day', 'clock'];
  c.startS = start_s;
  const rec = useRef<{ mr: MediaRecorder; stop: () => void; startedPlay: boolean } | null>(null);
  const [recOn, setRecOn] = useState(false);
  const record = () => {
    if (rec.current) { rec.current.mr.stop(); return; }
    if (!c.store || typeof MediaRecorder === 'undefined') return; // no store: no empty WebM, no stuck pause button
    const cap = captureCanvases(scope ?? '.planwrap');
    if (!cap) return;
    const chunks: Blob[] = [], mr = new MediaRecorder(cap.stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm' });
    const startedPlay = !ck.playing;
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      const r = rec.current; rec.current = null; r?.stop(); c.recording = false; setRecOn(false);
      if (r?.startedPlay) c.play(false); else c.emit();
      downloadBlob(`flow-time-lapse-${hhmm(start_s + ck.t).replace(':', '')}.webm`, new Blob(chunks, { type: 'video/webm' }));
    };
    rec.current = { mr, stop: cap.stop, startedPlay }; c.recording = true; setRecOn(true); c.emit(); mr.start(500);
    if (startedPlay && c.play(true)) toast(soFarToast(c, start_s));
  };
  const timeControls = c.mode === 'clock' || S.trails;
  const trailLabel = `walker trails: last ${durText(c.trailS())} of sim`;
  return (
    <div className="flowbar">
      <div className="seg small" aria-label="flow window">
        {modes.map((m) => (
          <button key={m} className={c.mode === m ? 'on' : ''} disabled={m === 'clock' ? !c.clockFlow : !c.set}
            title={(m === 'clock' ? !c.clockFlow : !c.set) ? (m === 'clock' ? READY_LAPSE : READY_RUNSET)
              : m === 'peak' ? 'busiest 60 min of walking (same clock hour for every seed): people per hour' : m === 'day' ? 'whole run window as the mean people per hour (day ÷ hours), on the same scale as the peak hour' : 'cumulative from the start of the day to the clock (replay seed): builds up as the time-lapse plays'}
            onClick={() => { const from = c.mode; c.update({ mode: m }); const t = toggleChip(c, from, m); if (t) c.flashChip(t); }}>{winLabel(c, start_s, m)}</button>
        ))}
      </div>
      <div className="checks">
        {([['lines', 'flow lines'], ['doors', dim3d ? 'door arrows (counts in 2D)' : 'doors (arrows + counts)'], ['ribbons', 'destination ribbons (desire lines)'], ['trails', trailLabel]] as const).map(([k, l]) => {
          const only2d = dim3d && k === 'trails';
          const notReady = k === 'trails' ? !c.store : !c.set, off = only2d || notReady;
          // An inactive control says why on screen (R3-FIX1b); a click on a 2D-only layer in 3D goes to 2D and turns it on.
          const why = only2d ? ' (2D only)' : notReady ? (k === 'trails' ? ' (after the replay seed)' : ' (after the run set)') : '';
          const wake = () => { if (only2d && !notReady && onNeed2d) { onNeed2d(); c.setShow({ [k]: true }); toast('Switched to the 2D plan: walker trails are drawn in 2D only'); } };
          return <label key={k} className={off ? 'off' : ''} title={only2d ? `${ONLY_2D}: click to switch to 2D` : off ? (k === 'trails' ? READY_LAPSE : READY_RUNSET) : undefined} onClick={off ? wake : undefined}><input type="checkbox" disabled={off} checked={S[k] && !only2d} onChange={(e) => c.setShow({ [k]: e.target.checked })} />{l}{why && <span className="why">{why}</span>}</label>;
        })}
        {(() => {
          const off = c.mode !== 'clock' || !c.clockFlow, can = !!c.clockFlow && !!c.store;
          // Presence heat lives in the time-lapse only: a click elsewhere switches there and turns it on (R3-FIX1b).
          const wake = () => { if (off && can) { c.update({ mode: 'clock' }); c.setShow({ heat: true }); toast(`Switched to the time-lapse: presence heat is seed ${c.clockFlow?.seed ?? 1} so far`); } };
          return <label className={off ? 'off' : ''} title={off ? (can ? 'click to switch to the time-lapse and show it' : READY_LAPSE) : 'time spent on each 1 m cell so far (seed 1)'} onClick={off ? wake : undefined}><input type="checkbox" disabled={off} checked={S.heat && !off} onChange={(e) => c.setShow({ heat: e.target.checked })} />presence heat{off && <span className="why"> (time-lapse only)</span>}</label>;
        })()}
        <label className={!c.set ? 'off' : ''} title={!c.set ? READY_RUNSET : `draw down to ${MIN_SHARE_ALL * 100} % of the scale top in the peak-hour and whole-day views (default ${MIN_SHARE * 100} %)`}><input type="checkbox" disabled={!c.set} checked={!!S.all} onChange={(e) => c.setShow({ all: e.target.checked })} />all (≥ {MIN_SHARE_ALL * 100} %)</label>
        {/* The state lives on the (shared) clock: emit so every bar on this controller re-renders, A/B included. */}
        <label title="dashes move in the direction of travel at a constant 1.34 m/s of plan; off = solid lines (for PNGs); the chevrons show direction either way"><input type="checkbox" checked={ck.dashes} onChange={(e) => { ck.set({ dashes: e.target.checked }); c.emit(); }} />moving dashes</label>
      </div>
      <div className="lapse">
        <button className="primary" disabled={!c.store} title={!c.store ? READY_LAPSE : undefined}
          onClick={() => { if (!c.store) return; if (c.play(!ck.playing)) toast(soFarToast(c, start_s)); }}>{ck.playing ? '❚❚ pause' : `▶ Play time-lapse (seed ${c.clockFlow?.seed ?? 1}, cumulative)`}</button>
        {timeControls ? <>
          <label>speed <select value={ck.speed} onChange={(e) => { ck.set({ speed: Number(e.target.value) }); c.emit(); }}>{LAPSE_SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}</select></label>
          <label><input type="checkbox" checked={ck.loop} onChange={(e) => ck.set({ loop: e.target.checked })} />loop</label>
          {!compact && <input className="scrub" type="range" min={0} max={ck.duration || 1} step={10} value={ck.t} disabled={!c.store} title={!c.store ? READY_LAPSE : undefined}
            onChange={(e) => { if (c.scrub(Number(e.target.value))) toast(soFarToast(c, start_s)); }} aria-label="time-lapse clock" />}
          {!compact && <span className="muted">{hhmm(start_s + ck.t)}</span>}
        </> : <span className="muted">time-averaged map, press ▶ to animate the day</span>}
        <button onClick={record} disabled={!c.store} title={!c.store ? READY_LAPSE : 'Record the plan canvas while the time-lapse plays (WebM video, clock stamped on the frame); click again to stop and save'}>{recOn ? '■ stop & save video' : '● record video'}</button>
      </div>
    </div>
  );
}

/**
 * Clock of the flow views (P6 review round 1, V4 / A11): the big clock only while something on the plan is at the clock
 * (the time-lapse "so far", or walker trails); a peak-hour or whole-day map is a time average, so it gets a 12 px window
 * badge instead, which pulses when the window changes (R2F3d). With trails over a time-averaged map the badge stays
 * next to the big clock (R2F3g). `inline` puts it in a toolbar (A|B: one shared stamp).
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
  const [, re] = useState(0);
  const flash = c.flash && c.flash.until > Date.now() ? c.flash.text : '';
  useEffect(() => { if (!flash) return; const id = setTimeout(() => re((n) => n + 1), Math.max(0, (c.flash?.until ?? 0) - Date.now()) + 20); return () => clearTimeout(id); }, [flash, c]);
  const chip = flash ? <div key={c.flash!.until} className={`flowflash${inline ? ' inline' : ''}`}>{flash}</div> : null;
  if (!big) return <><div key={c.mode} className={`flowbadge pulse${inline ? ' inline' : ''}`}>{c.windowBadge()}</div>{chip}</>;
  const lines = c.linesNote();
  return <><div className={`flowclock${inline ? ' inline' : ''}`} ref={el}><span>--:--</span>{(note || lines) && <small>{lines || note}</small>}</div>{chip}</>;
}

export function FlowLegend({ c, start_s }: { c: FlowController; start_s: number }) {
  useFlowState(c);
  const v = c.view(), sc = c.scale(v), S = c.show;
  if (!v && !c.store) return <div className="legendbar"><span className="lg muted">Flow appears when the run set is done (peak hour / whole day) and the replay seed is done (time-lapse, trails).</span></div>;
  const unit = c.unit(), ms = minShareOf(v, S);
  const src = !v ? '' : v.window === 'clock' ? `seed ${c.clockFlow?.seed}, from ${hhmm(start_s)} to the clock (lines: completed 5-min bins; doors and ribbons exact to the second); widths on that seed's whole-day scale, so they grow as the day plays`
    : `mean of ${v.n} seed${v.n > 1 ? 's' : ''} [${v.seeds.join(', ')}]${v.n > 1 ? ', door and ribbon numbers mean ± 95 % CI' : ' (single seed, no CI)'}, ${v.window === 'peak' ? `${hhmm(start_s + v.t0)}–${hhmm(start_s + v.t1)}, busiest 60 min of walking` : `${hhmm(start_s + v.t0)}–${hhmm(start_s + v.t1)} as the mean per hour (day ÷ ${fmt((v.t1 - v.t0) / 3600, 0)} h)`}`;
  const sample = (u: number) => <span key={u}><i className="wline" style={{ height: lineWidthPx(u), background: FLOW_LINE, opacity: lineAlpha(u) }} />{fmt(u * sc.flowMax, 0)}</span>;
  const doorSample = (u: number) => <span key={u}><i className="wline" style={{ height: lineWidthPx(u), background: FLOW_INK[Math.min(3, 1 + Math.floor(Math.sqrt(u) * 3))], opacity: 0.6 }} />{fmt(u * sc.flowMax, 0)}</span>;
  const pv = c.mode !== 'clock' ? c.peakVsDay() : null;
  const floor = c.floor, thr = floor ?? ms * sc.flowMax;
  const heatTo = c.clockFlow ? hhmm(start_s + c.clock.t) : '';
  return (
    <div className="legendbar flowlegend">
      {v && S.lines && sc.flowMax > 0 && (<>
        <span className="lg"><span className="dirkey"><i className="wline" style={{ height: 4, background: FLOW_LINE }} /><b style={{ color: FLOW_LINE }}>▶</b></span>which way people walk · <b style={{ color: FLOW_LINE }}>⇉</b> two directions side by side (keep right)</span>
        <span className="lg">line width, {unit}: {[0.1, 0.25, 0.5, 1].map(sample)}<span className="muted">thicker and darker = more people; {floor !== null ? <>lines under {fmt(thr, thr < 10 ? 1 : 0)} (3 % of the shared top) are left out</> : <>thin lines under {fmt(ms * 100, 0)} % of the top ({fmt(ms * sc.flowMax, 1)}) are left out{ms > MIN_SHARE_ALL ? ' (tick “all” for 3 %)' : ''}</>}; inside desk areas only lines above {fmt(WORKSPACE_SHARE * 100, 0)} % of the top; ▶ one chevron per ≈ 3 m of route</span></span>
        {c.ghostTop && <span className="lg muted">reference: {c.ghostTop.label} top = {fmt(c.ghostTop.flowMax, 0)}/h (widths here use this plan's own top {fmt(sc.flowMax, 0)})</span>}
      </>)}
      {v && S.doors && sc.flowMax > 0 && <span className="lg">door arrows, crossings: {[0.1, 0.5, 1].map(doorSample)}<span className="muted">into and out of the named room (grey, not the line colour); callouts on the busiest doors in the right-hand gutter; click any door for its numbers</span></span>}
      {pv && Number.isFinite(pv.share) && <span className="lg"><b>{pv.name ? `${pv.name[0].toUpperCase()}${pv.name.slice(1)} link` : 'busiest link'}: {fmt(pv.peak, 0)} /h at peak vs {fmt(pv.dayMean, 1)} /h day mean (same link) · peak hour carries {fmt(100 * pv.share, 0)} % of the day's door crossings</b></span>}
      {v && S.ribbons && sc.ribbonMax > 0 && <span className="lg"><i className="wline dashed" />desire lines (origin → destination, not the walked route): trips/day from desk zones (○) to the room reached, whole day; width ∝ trips; colour = destination; drawn ≥ {fmt(ms * sc.ribbonMax, 1)} trips/day · door counts include all crossings</span>}
      {(S.trails || S.ribbons) && <span className="lg">{PURPOSE_KEYS.map((p) => <span key={p.p}><i className="dot" style={{ background: p.colour }} />{p.label}</span>)}<span><i className="dot" style={{ background: '#a8a69f' }} />staying (sitting / standing)</span></span>}
      {S.heat && c.mode === 'clock' && c.clockFlow && <span className="lg">presence heat <span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${RAMP.blue.join(',')})`, opacity: S.lines ? 0.6 : 1 }} /><span>≥ {fmt(c.clockFlow.presenceMax / 3600, 2)} person-h/m² (seed {c.clockFlow.seed}, {hhmm(start_s)} → {heatTo})</span></span>}
      {S.trails && c.store && <span className="lg"><b>trails: seed {c.clockFlow?.seed}, live · lines: {v && v.window !== 'clock' ? `${v.n}-seed mean` : `seed ${c.clockFlow?.seed}, so far`}</b><span className="muted">each coloured line is one person's last {durText(c.trailS())} of walking, coloured by where they are going</span></span>}
      <details className="how"><summary>how computed</summary>
        {src && <p>{src}.</p>}
        <p>Lines = people entering each 2 m cell per heading (45° sectors, along the measured mean heading, clipped at walls); width {fmt(lineWidthPx(0), 1)}–{fmt(lineWidthPx(1), 0)} px on a square-root scale of the top; dashes move at a constant {DASH_MPS} m/s, not volume. Door arrows: exact door crossings; p/min per m of clear width in the per-hour windows; openings over 3 m are open edges (E-). Ribbons: desks grouped in squares of ≈ {c.plan ? fmt(zoneTile(c.plan), 0) : '–'} m, width ∝ trips (top {fmt(sc.ribbonMax, 0)} = {RIBBON_MAX_M} m). Presence heat: fixed top = 98th percentile of the whole day (seed {c.clockFlow?.seed ?? 1}, 1 m cells), square-root scale, drawn at 35 % under the flow lines.</p>
      </details>
    </div>
  );
}
