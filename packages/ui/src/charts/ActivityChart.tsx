// People in the building by activity over the run (frames sampled every 30 s during the analysis pass; spec §3.1 state
// codes grouped). Stacked area, crosshair + tooltip; click seeks the replay.
import { useState } from 'react';
import type { StatePoint } from '../app/session';
import { HALO, INK, STATE_GROUPS } from '../view/theme';
import { ChartFrame, hhmm, linear, M, niceTicks, Tip, TimeAxis, useWidth, YAxis } from './core';

export function ActivityChart({ series, start_s, playhead, onSeek }: { series: StatePoint[]; start_s: number; playhead: number; onSeek: (t: number) => void }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const h = 180;
  const rows = series.map((p) => STATE_GROUPS.map((g) => g.states.reduce((s, k) => s + p.byState[k], 0)));
  const totals = rows.map((r) => r.reduce((s, v) => s + v, 0));
  const t0 = series[0]?.t_s ?? 0, t1 = series[series.length - 1]?.t_s ?? 1;
  const ticks = niceTicks(Math.max(1, ...totals));
  const x = linear(t0, t1, M.l, w - M.r), y = linear(0, ticks[ticks.length - 1], h - M.b, M.t);
  // Stack bottom → top in group order.
  const paths = STATE_GROUPS.map((g, gi) => {
    if (!series.length) return '';
    const top = series.map((p, i) => [x(p.t_s), y(rows[i].slice(0, gi + 1).reduce((s, v) => s + v, 0))]);
    const bot = series.map((p, i) => [x(p.t_s), y(rows[i].slice(0, gi).reduce((s, v) => s + v, 0))]).reverse();
    return `M${[...top, ...bot].map((q) => q.join(',')).join('L')}Z`;
  });
  const idxAt = (px: number) => {
    let best = 0;
    series.forEach((p, i) => { if (Math.abs(x(p.t_s) - px) < Math.abs(x(series[best].t_s) - px)) best = i; });
    return best;
  };
  const hi = hover !== null && series[hover] ? hover : null;
  return (
    <ChartFrame title="People in the building by activity" subtitle="sampled every 30 s · click to jump the replay"
      legend={STATE_GROUPS.map((g) => ({ name: g.name, colour: g.colour }))} fileName="activity"
      table={{ head: ['time', ...STATE_GROUPS.map((g) => g.name), 'total'], rows: series.filter((_, i) => i % 10 === 0).map((p, i) => [hhmm(start_s + p.t_s), ...rows[i * 10], totals[i * 10]]) }}>
      {(svgRef) => (
        <div ref={ref} className="plot">
          <svg ref={svgRef} width={w} height={h} onMouseMove={(e) => series.length && setHover(idxAt(e.nativeEvent.offsetX))} onMouseLeave={() => setHover(null)}
            onClick={(e) => series.length && onSeek(series[idxAt(e.nativeEvent.offsetX)].t_s)} style={{ cursor: 'pointer' }}>
            <YAxis ticks={ticks} y={y} x0={M.l} x1={w - M.r} />
            {paths.map((d, i) => <path key={i} d={d} fill={STATE_GROUPS[i].colour} stroke={HALO} strokeWidth={0.75} />)}
            <TimeAxis t0={t0} t1={t1} x={x} y={h - M.b} start={start_s} />
            {Number.isFinite(playhead) && playhead >= t0 && playhead <= t1 && <line x1={x(playhead)} x2={x(playhead)} y1={M.t} y2={h - M.b} stroke={INK.primary} strokeWidth={1.5} />}
            {hi !== null && <line x1={x(series[hi].t_s)} x2={x(series[hi].t_s)} y1={M.t} y2={h - M.b} stroke={INK.secondary} strokeDasharray="3 3" />}
          </svg>
          {hi !== null && (
            <Tip x={x(series[hi].t_s)} y={20} w={w}>
              <b>{hhmm(start_s + series[hi].t_s)}</b> · {totals[hi]} people
              {STATE_GROUPS.map((g, gi) => <div key={g.name}><i style={{ background: g.colour }} />{g.name} {rows[hi][gi]}</div>)}
            </Tip>
          )}
        </div>
      )}
    </ChartFrame>
  );
}
