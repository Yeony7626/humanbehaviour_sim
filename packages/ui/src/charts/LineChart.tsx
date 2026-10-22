// Multi-series line chart over sim time (≤ 4 series + "other", fixed categorical order), crosshair tooltip, click seeks.
import { useState } from 'react';
import { CHART_DASH, CHART_SERIES, INK } from '../view/theme';
import { ChartFrame, fmt, hhmm, linear, M, niceTicks, Tip, TimeAxis, useWidth, YAxis } from './core';

export interface Series { name: string; values: number[] }

export function LineChart(props: {
  title: string; subtitle: string; fileName: string; unit: string; times: number[]; series: Series[]; start_s: number;
  playhead: number; onSeek: (t: number) => void; step?: boolean; empty?: string;
}) {
  const { times, series, start_s } = props;
  const [ref, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const h = 170;
  const t0 = times[0] ?? 0, t1 = times[times.length - 1] ?? 1;
  const ticks = niceTicks(Math.max(1, ...series.flatMap((s) => s.values)));
  const x = linear(t0, t1, M.l, w - M.r), y = linear(0, ticks[ticks.length - 1], h - M.b, M.t);
  const colour = (i: number) => (series[i].name === 'other' ? INK.muted : CHART_SERIES[i % CHART_SERIES.length]);
  const path = (v: number[]) => v.map((q, i) => {
    const px = x(times[i]), py = y(q);
    if (!i) return `M${px},${py}`;
    return props.step ? `H${px}V${py}` : `L${px},${py}`;
  }).join('');
  const idxAt = (px: number) => Math.max(0, Math.min(times.length - 1, Math.round(((px - M.l) / Math.max(1, w - M.l - M.r)) * (times.length - 1))));
  return (
    <ChartFrame title={props.title} subtitle={props.subtitle} fileName={props.fileName} legend={series.map((s, i) => ({ name: s.name, colour: colour(i) }))}
      table={{ head: ['time', ...series.map((s) => s.name)], rows: times.map((t, i) => [hhmm(start_s + t), ...series.map((s) => s.values[i])]).filter((r) => r.slice(1).some((v) => (v as number) > 0)) }}>
      {(svgRef) => series.length === 0 ? <p className="empty">{props.empty ?? 'no data in this run'}</p> : (
        <div ref={ref} className="plot">
          <svg ref={svgRef} width={w} height={h} onMouseMove={(e) => setHover(idxAt(e.nativeEvent.offsetX))} onMouseLeave={() => setHover(null)}
            onClick={(e) => props.onSeek(times[idxAt(e.nativeEvent.offsetX)])} style={{ cursor: 'pointer' }}>
            <YAxis ticks={ticks} y={y} x0={M.l} x1={w - M.r} />
            {series.map((s, i) => <path key={`${s.name}-${i}`} d={path(s.values)} fill="none" stroke={colour(i)} strokeWidth={2} strokeDasharray={series[i].name === 'other' ? '2 3' : CHART_DASH[i % CHART_DASH.length] || undefined} strokeLinejoin="round" />)}
            <TimeAxis t0={t0} t1={t1} x={x} y={h - M.b} start={start_s} />
            {Number.isFinite(props.playhead) && props.playhead >= t0 && props.playhead <= t1 && <line x1={x(props.playhead)} x2={x(props.playhead)} y1={M.t} y2={h - M.b} stroke={INK.primary} strokeWidth={1.5} />}
            {hover !== null && <line x1={x(times[hover])} x2={x(times[hover])} y1={M.t} y2={h - M.b} stroke={INK.secondary} strokeDasharray="3 3" />}
          </svg>
          {hover !== null && (
            <Tip x={x(times[hover])} y={20} w={w}>
              <b>{hhmm(start_s + times[hover])}</b>
              {series.map((s, i) => <div key={`${s.name}-${i}`}><i style={{ background: colour(i) }} />{s.name} {fmt(s.values[hover])} {props.unit}</div>)}
            </Tip>
          )}
        </div>
      )}
    </ChartFrame>
  );
}

/** Keep the top `k` series by total, fold the rest into "other" (never a generated 9th hue). */
export function topSeries(all: Series[], k = 4): Series[] {
  const sorted = [...all].filter((s) => s.values.some((v) => v > 0)).sort((a, b) => b.values.reduce((p, q) => p + q, 0) - a.values.reduce((p, q) => p + q, 0));
  if (sorted.length <= k + 1) return sorted;
  const rest = sorted.slice(k);
  return [...sorted.slice(0, k), { name: 'other', values: rest[0].values.map((_, i) => rest.reduce((s, r) => s + r.values[i], 0)) }];
}
