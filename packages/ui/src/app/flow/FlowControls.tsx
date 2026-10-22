// Controls, big clock and legend of the animated flow views (P6 legibility fix, owner 2026-10-19; visual review round 2:
// R2F2 disabled until the data exists, R2F3 time controls that visibly do something, R2F4 legend widths = plan widths).
import { useEffect, useRef, useState } from 'react';
import { hhmm } from '../../charts/core';
import { fmt } from '../../charts/format';
import { busyText } from './links';
import { DASH_MPS, LINE_ALPHA_MAX, MIN_SHARE, MIN_SHARE_ALL, PURPOSE_KEYS, RIBBON_MAX_M, SMOOTH_DP_M, WORKSPACE_SHARE, doorArrowInk, doorArrowPx, drawnAlpha, lineWidthPx, minShareOf, walkingAt } from '../../layers/movement';
import { FLOW_LINE, HALO, INK, RAMPS, STAYING } from '../../view/theme';
import { WakeLabel } from '../WakeLabel';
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
  return `so far (day ${c.clockFlow?.seed ?? '–'})`;
};

/** "7.5 min", "20 s". */
export const durText = (s: number) => (s >= 90 ? `${fmt(s / 60, s % 60 ? 1 : 0)} min` : `${fmt(s, 0)} s`);
const READY_RUNSET = 'available when the simulation finishes';
const READY_LAPSE = 'time-lapse ready when the replay day finishes';

/** Toast text when the window switches to "so far" (R3-FIX1d). */
export const soFarToast = (c: FlowController, _start_s?: number) => `Now showing day ${c.clockFlow?.seed ?? 1} counts so far, not the ${c.set?.n ?? 5}-day average`;

/** Peak ↔ day toggle chip (R3-FIX5c): "busiest link 41 → 35 /h (−15 %) · peak hour carries 11 % of the day vs 8.3 %
 *  for an average hour". */
export function toggleChip(c: FlowController, from: FlowMode, to: FlowMode): string {
  const pv = c.peakVsDay();
  if (!pv || from === 'clock' || to === 'clock' || from === to) return '';
  const [a, b] = from === 'peak' ? [pv.peak, pv.dayBest] : [pv.dayBest, pv.peak];
  const d = a > 0 ? (100 * (b - a)) / a : NaN;
  return `busiest link ${fmt(a, a < 10 ? 1 : 0)} → ${fmt(b, b < 10 ? 1 : 0)} /h${c.normLabel}${Number.isFinite(d) ? ` (${d >= 0 ? '+' : '−'}${fmt(Math.abs(d), 0)} %)` : ''} · peak hour carries ${fmt(100 * pv.share, 0)} % of the day vs ${fmt(100 * pv.hourShare, 1)} % for an average hour`;
}

/** Record the canvas(es) under `scope`, always composited into one offscreen canvas (R4-FIX8c): the title strip on top,
 *  the plan canvas(es) side by side (A|B), the legend strip of the active layers and the mode line under them, redrawn
 *  every frame. Returns the stream and a stop function. */
function captureCanvases(scope: string, header: () => string, footer: () => string[]): { stream: MediaStream; stop: () => void } | null {
  const cvs = [...document.querySelectorAll(`${scope} canvas`)] as HTMLCanvasElement[];
  if (!cvs.length) return null;
  const out = document.createElement('canvas'), gap = 8, k = cvs[0].width / (cvs[0].clientWidth || cvs[0].width), lh = Math.round(16 * k);
  // The legend wraps to the frame width (R5-FIX10): up to FOOT_LINES lines, never cut at the frame edge.
  const FOOT_LINES = 6, top = lh + Math.round(8 * k), foot = lh * FOOT_LINES + Math.round(8 * k);
  out.width = cvs.reduce((s, c) => s + c.width, 0) + gap * (cvs.length - 1); out.height = Math.max(...cvs.map((c) => c.height)) + top + foot;
  const ctx = out.getContext('2d')!;
  let raf = 0;
  const draw = () => {
    ctx.fillStyle = HALO; ctx.fillRect(0, 0, out.width, out.height);
    ctx.fillStyle = INK.primary; ctx.font = `600 ${Math.round(12 * k)}px system-ui, sans-serif`; ctx.fillText(header(), Math.round(8 * k), lh, out.width - Math.round(16 * k));
    let x = 0;
    for (const c of cvs) { ctx.drawImage(c, x, top); x += c.width + gap; }
    ctx.font = `${Math.round(11 * k)}px system-ui, sans-serif`; ctx.fillStyle = INK.secondary;
    const maxW = out.width - Math.round(16 * k);
    wrapLines(footer(), (t) => ctx.measureText(t).width, maxW).slice(0, FOOT_LINES).forEach((l, i) => ctx.fillText(l, Math.round(8 * k), out.height - foot + lh * (i + 1)));
    raf = requestAnimationFrame(draw);
  };
  draw();
  return { stream: out.captureStream(30), stop: () => cancelAnimationFrame(raf) };
}

/** Lines wrapped at word breaks to a width (R5-FIX10, the video legend): `measure` gives a text's width. */
export function wrapLines(lines: readonly string[], measure: (t: string) => number, maxW: number): string[] {
  const out: string[] = [];
  for (const l of lines) {
    let cur = '';
    for (const w of l.split(' ')) {
      const next = cur ? `${cur} ${w}` : w;
      if (cur && measure(next) > maxW) { out.push(cur); cur = w; } else cur = next;
    }
    if (cur) out.push(cur);
  }
  return out;
}

/** The legend strip of the active Flow layers as text lines (R4-FIX4d / R4-FIX8c): the PNG footer and the video. */
export function flowStripText(c: FlowController, start_s: number): string[] {
  const v = c.view(), sc = c.scale(v), S = c.show, out: string[] = [];
  if (v && S.lines && sc.flowMax > 0) out.push(`line width: ${[0.1, 0.5, 1].map((u) => fmt(u * sc.flowMax, 0)).join(' / ')} ${c.unit()} (indigo, ▶ = direction)`);
  if (v && S.doors && (sc.doorMax ?? 0) > 0) out.push(`door arrows (grey triangles): up to ${fmt(sc.doorMax ?? 0, 0)} ${c.unit().replace('people', 'crossings')}`);
  if (S.trails || S.ribbons) out.push(`colour = where people are going: ${PURPOSE_KEYS.map((p) => p.label).join(', ')}`);
  if (S.heat && c.mode === 'clock' && c.clockFlow) out.push(`heat: hours per m² so far, up to ${fmt(c.clockFlow.presenceMax / 3600, 2)} (day ${c.clockFlow.seed})`);
  // "seed 1 of 5, cumulative 07:00–11:34" in the time-lapse (R5-FIX10), never "5 seeds".
  out.push(c.mode === 'clock' ? `day ${c.clockFlow?.seed ?? 1} of ${c.set?.n ?? 1}, cumulative ${hhmm(start_s)}–${hhmm(start_s + c.clock.t)} · people walked so far` : c.windowBadge());
  return out;
}

const ONLY_2D = 'shown in 2D only';

export function FlowBar({ c, start_s, compact, scope, dim3d, onNeed2d, title }: { c: FlowController; start_s: number; compact?: boolean; /** CSS selector of the element whose canvases a video records (all of them, side by side). */ scope?: string; /** 3D view: layers with no readable 3D renderer are greyed (R2F9d). */ dim3d?: boolean; /** Switch the App to the 2D plan (a click on a 2D-only layer in 3D, R3-FIX1b). */ onNeed2d?: () => void; /** Title strip of the video (R4-FIX8c). */ title?: string }) {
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
    const cap = captureCanvases(scope ?? '.planwrap', () => `${title ?? ''}${title ? ' · ' : ''}${hhmm(start_s + ck.t)}`, () => flowStripText(c, start_s));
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
              : m === 'peak' ? 'busiest 60 min of walking (same clock hour on every day): people per hour' : m === 'day' ? 'whole run window as the mean people per hour (day ÷ hours), on the same scale as the peak hour' : 'cumulative from the start of the day to the clock (replay day): builds up as the time-lapse plays'}
            onClick={() => {
              const from = c.mode; c.update({ mode: m }); const t = toggleChip(c, from, m); if (t) c.flashChip(t);
              // Peak with trails on: park the clock 20 min into the peak hour, where the trails show it (R4-FIX4e).
              if (m === 'peak' && S.trails && c.set) ck.set({ t: c.set.peak.t0 + 1200 });
            }}>{winLabel(c, start_s, m)}</button>
        ))}
      </div>
      <div className="checks">
        {([['lines', 'flow lines'], ['doors', dim3d ? 'door arrows (counts in 2D)' : 'doors (arrows + counts)'], ['ribbons', 'destination ribbons (desire lines)'], ['trails', trailLabel]] as const).map(([k, l]) => {
          const only2d = dim3d && k === 'trails';
          const notReady = k === 'trails' ? !c.store : !c.set, off = only2d || notReady;
          // An inactive control says why on screen (R3-FIX1b); a click on a 2D-only layer in 3D goes to 2D and turns it
          // on, without the label's default click unticking it again (R4-FIX1a).
          const why = only2d ? ' (2D only)' : notReady ? (k === 'trails' ? ' (after the replay day)' : ' (after the simulation)') : '';
          const wake = () => { if (only2d && !notReady && onNeed2d) { onNeed2d(); c.setShow({ [k]: true }); toast('Switched to the 2D plan: walker trails are drawn in 2D only'); } };
          return <WakeLabel key={k} off={off} why={why} title={only2d ? `${ONLY_2D}: click to switch to 2D` : off ? (k === 'trails' ? READY_LAPSE : READY_RUNSET) : undefined}
            checked={S[k] && !only2d} onChange={(on) => c.setShow({ [k]: on })} onWake={wake}>{l}</WakeLabel>;
        })}
        {(() => {
          const off = c.mode !== 'clock' || !c.clockFlow, can = !!c.clockFlow && !!c.store;
          // Presence heat lives in the time-lapse only: a click elsewhere switches there and turns it on (R3-FIX1b, R4-FIX1a).
          const wake = () => { if (off && can) { c.update({ mode: 'clock' }); c.setShow({ heat: true }); toast(`Switched to the time-lapse: presence heat is day ${c.clockFlow?.seed ?? 1} so far`); } };
          return <WakeLabel off={off} why=" (time-lapse only)" title={off ? (can ? 'click to switch to the time-lapse and show it' : READY_LAPSE) : 'time spent on each 1 m cell so far (seed 1)'}
            checked={S.heat && !off} onChange={(on) => c.setShow({ heat: on })} onWake={wake}>presence heat</WakeLabel>;
        })()}
        <label className={!c.set ? 'off' : ''} title={!c.set ? READY_RUNSET : `draw down to ${MIN_SHARE_ALL * 100} % of the scale top in the peak-hour and whole-day views (default ${MIN_SHARE * 100} %)`}><input type="checkbox" disabled={!c.set} checked={!!S.all} onChange={(e) => c.setShow({ all: e.target.checked })} />all (≥ {MIN_SHARE_ALL * 100} %)</label>
        {/* The state lives on the (shared) clock: emit so every bar on this controller re-renders, A/B included. */}
        <label title="dashes move in the direction of travel at a constant 1.34 m/s of plan; off = solid lines (for PNGs); the chevrons show direction either way"><input type="checkbox" checked={ck.dashes} onChange={(e) => { ck.set({ dashes: e.target.checked }); c.emit(); }} />moving dashes</label>
      </div>
      <div className="lapse">
        <button className="primary" disabled={!c.store} title={!c.store ? READY_LAPSE : undefined}
          onClick={() => { if (!c.store) return; if (c.play(!ck.playing)) toast(soFarToast(c, start_s)); }}>{ck.playing ? '❚❚ pause' : `▶ Play time-lapse (day ${c.clockFlow?.seed ?? 1}, cumulative)`}</button>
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

/** Compact legend strip directly under the Flow toolbar (R4-FIX4d), above the plan so it stays inside 1000 px: only the
 *  active layers — line-width swatches with units, the door-arrow ramp, purpose swatches when trails or ribbons are on
 *  (the same key as A|B), the heat ramp when heat is on — and the trail count. */
export function FlowStrip({ c, start_s, dim3d }: { c: FlowController; start_s: number; dim3d?: boolean }) {
  useFlowState(c);
  const [, tick] = useState(0);
  useEffect(() => { let last = 0; return c.clock.onChange(() => { const n = performance.now(); if (n - last > 500) { last = n; tick((x) => x + 1); } }); }, [c]);
  const v = c.view(), sc = c.scale(v), S = c.show;
  if (!v && !c.store) return null;
  const unit = c.unit();
  const sample = (u: number) => <span key={u}><i className="wline" style={{ height: lineWidthPx(u), background: FLOW_LINE, opacity: drawnAlpha(u) }} />{fmt(u * sc.flowMax, 0)}</span>;
  const tri = (u: number) => <span key={u}><i className="tri" style={{ borderBottomColor: doorArrowInk(u), borderLeftWidth: doorArrowPx(u) / 2, borderRightWidth: doorArrowPx(u) / 2, borderBottomWidth: doorArrowPx(u) }} />{fmt(u * (sc.doorMax ?? 0), 0)}</span>;
  const walking = c.store && c.trailsShown() ? walkingAt(c.store, c.clock.t) : null;
  return (
    <div className="legendbar flowstrip" aria-label="legend of the layers drawn">
      {v && S.lines && sc.flowMax > 0 && <span className="lg"><b style={{ color: FLOW_LINE }}>▶</b> lines, {unit}: {[0.1, 0.5, 1].map(sample)}</span>}
      {v && S.doors && (sc.doorMax ?? 0) > 0 && <span className="lg">door arrows, {unit.replace('people', 'crossings')}: {[0.1, 0.5, 1].map(tri)}</span>}
      {(S.ribbons || (S.trails && !dim3d)) && <span className="lg">{PURPOSE_KEYS.map((p) => <span key={p.p}><i className="dot" style={{ background: p.colour }} />{p.label}</span>)}{S.trails && !dim3d && <span><i className="dot" style={{ background: STAYING }} />staying</span>}</span>}
      {S.heat && c.mode === 'clock' && c.clockFlow && <span className="lg">heat <span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${RAMPS.presence.join(',')})` }} /><span>≥ {fmt(c.clockFlow.presenceMax / 3600, 2)} hours per m² so far</span></span>}
      {walking !== null && <span className="lg muted">showing the {walking} people walking at {hhmm(start_s + c.clock.t)} (day {c.clockFlow?.seed ?? 1})</span>}
    </div>
  );
}

export function FlowLegend({ c, start_s, dim3d, other, names }: { c: FlowController; start_s: number; dim3d?: boolean; /** A|B: pane B's controller; the footer then gives one line per pane, "A: … · B: …" (R5-FIX6). */ other?: FlowController; names?: [string, string] }) {
  useFlowState(c);
  useFlowState(other ?? null);
  const v = c.view(), sc = c.scale(v), S = c.show;
  if (!v && !c.store) return <div className="legendbar"><span className="lg muted">Flow appears when the simulated days are done (peak hour / whole day) and the replay day is done (time-lapse, trails).</span></div>;
  const ms = minShareOf(v, S);
  const src = !v ? '' : v.window === 'clock' ? `day ${c.clockFlow?.seed}, from ${hhmm(start_s)} to the clock (lines: completed 5-min bins; doors and ribbons exact to the second); widths on that seed's whole-day scale, so they grow as the day plays; the last 30 min drawn at full strength over the earlier day at 30 %`
    : `average of ${v.n} simulated day${v.n > 1 ? 's' : ''} [${v.seeds.join(', ')}]${v.n > 1 ? ', door and ribbon numbers mean ± 95 % CI' : ' (one day, no range)'}, ${v.window === 'peak' ? `${hhmm(start_s + v.t0)}–${hhmm(start_s + v.t1)}, busiest 60 min of walking` : `${hhmm(start_s + v.t0)}–${hhmm(start_s + v.t1)} as the mean per hour (day ÷ ${fmt((v.t1 - v.t0) / 3600, 0)} h)`}`;
  const pv = c.mode !== 'clock' ? c.peakVsDay() : null;
  const floor = c.floor, thr = floor ?? ms * sc.flowMax;
  // One busiest (R4-FIX4a; R5-FIX5): the footer names the same item as the panel, the stamp, the callout and the ring.
  const b = S.lines || S.doors ? c.busiest() : null;
  /** "Busiest: 41 people/h per 100 arrived on the Men's WC door (D-20) · this link's day mean 11.1 /h per 100
   *  arrived": every scaled count carries the norm label (R5-FIX6). */
  const busyLine = (x: FlowController, bx: ReturnType<FlowController['busiest']>) => {
    if (!bx) return 'nothing drawn';
    const p = x.mode !== 'clock' ? x.peakVsDay() : null;
    return `Busiest: ${busyText(bx.n)} ${x.unit()} on ${bx.name}${p && x.mode === 'peak' && bx.kind === 'link' && Number.isFinite(p.dayMean) ? ` · this link's day mean ${fmt(p.dayMean, 1)} /h${x.normLabel}` : ''}`;
  };
  return (
    <div className="legendbar flowlegend">
      {v && S.lines && sc.flowMax > 0 && (<>
        <span className="lg muted">which way people walk: ▶ chevrons (zoom in to see them) and moving dashes · <b style={{ color: FLOW_LINE }}>⇉</b> two directions side by side · thicker and darker = more people; lines under {fmt(thr, thr < 10 ? 1 : 0)} {c.unit()} are left out{floor === null && ms > MIN_SHARE_ALL ? ' (tick “all” for 3 %)' : ''}; inside desk areas only lines above {fmt(WORKSPACE_SHARE * 100, 0)} % of the top</span>
        {c.ghostTop && <span className="lg muted">reference: {c.ghostTop.label} top = {fmt(c.ghostTop.flowMax, 0)}/h (widths here use this plan's own top {fmt(sc.flowMax, 0)})</span>}
      </>)}
      {v && S.doors && (sc.doorMax ?? 0) > 0 && <span className="lg muted">door arrows: grey triangles into and out of the named room, on their own scale (top {fmt(sc.doorMax ?? 0, 0)} {c.unit().replace('people', 'crossings')}){dim3d ? '' : '; the busiest doors have callouts in the right-hand gutter; click any door for its numbers'}</span>}
      {other
        ? <><span className="lg"><b>{names?.[0] ?? 'A'}: {busyLine(c, b)}</b></span><span className="lg"><b>{names?.[1] ?? 'B'}: {busyLine(other, other.show.lines || other.show.doors ? other.busiest() : null)}</b></span></>
        : b && <span className="lg"><b>{busyLine(c, b)}</b></span>}
      {pv && Number.isFinite(pv.share) && (S.lines || S.doors) && <span className="lg muted">peak hour carries {fmt(100 * pv.share, 0)} % of the day's door crossings (an average hour {fmt(100 * pv.hourShare, 1)} %)</span>}
      {v && S.ribbons && sc.ribbonMax > 0 && <span className="lg"><i className="wline dashed" />desire lines (origin → destination, not the walked route): trips/day{c.normLabel} from desk zones (○) to the room reached, whole day; width ∝ trips; colour = destination; drawn ≥ {fmt(ms * sc.ribbonMax, 1)} trips/day{c.normLabel}</span>}
      {S.trails && c.store && !dim3d && <span className="lg"><b>trails: seed {c.clockFlow?.seed}, live · lines: {v && v.window !== 'clock' ? `${v.n}-day average` : `day ${c.clockFlow?.seed}, so far`}</b><span className="muted">each coloured line is one person's last {durText(c.trailS())} of walking, coloured by where they are going</span></span>}
      <details className="how"><summary>how computed</summary>
        {src && <p>{src}.</p>}
        <p>Lines = people entering each 2 m cell per heading (45° sectors, along the measured mean heading, clipped at walls), smoothed for drawing (Douglas-Peucker {SMOOTH_DP_M} m, then Chaikin twice; never through a wall); width {fmt(lineWidthPx(0), 1)}–{fmt(lineWidthPx(1), 0)} px on a square-root scale of the lines' own top (door arrows have their own); opacity ≤ {LINE_ALPHA_MAX}; dashes move at the walking speed {DASH_MPS} m/s, never slower than 30 px/s on screen. Door arrows: exact door crossings; people/min per metre of door from all people, never per 100, in the per-hour windows; openings over 3 m are open edges (E-). Ribbons: desks grouped in squares of ≈ {c.plan ? fmt(zoneTile(c.plan), 0) : '–'} m, width ∝ trips (top {fmt(sc.ribbonMax, 0)} = {RIBBON_MAX_M} m). Presence heat: fixed top = 98th percentile of the whole day (day {c.clockFlow?.seed ?? 1}, 1 m cells), square-root scale, drawn at 35 % under the flow lines.</p>
      </details>
    </div>
  );
}
