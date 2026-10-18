// Encounters per hour by kind (spec §10: planned · chance · co-presence; chance is the secondary headline count).
import { useState } from 'react';
import { ENCOUNTER_COLOUR } from '../view/theme';
import { ChartFrame, hhmm, linear, M, niceTicks, Tip, useWidth, YAxis, FONT } from './core';
import { INK } from '../view/theme';

const KINDS = ['planned', 'chance', 'copresence'];

export function EncounterChart({ times, counts, start_s, onSeek }: { times: number[]; counts: Record<string, number[]>; start_s: number; onSeek: (t: number) => void }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const h = 160;
  const totals = times.map((_, i) => KINDS.reduce((s, k) => s + (counts[k]?.[i] ?? 0), 0));
  const ticks = niceTicks(Math.max(1, ...totals));
  const band = (w - M.l - M.r) / Math.max(1, times.length), bw = Math.max(3, band - 2);
  const y = linear(0, ticks[ticks.length - 1], h - M.b, M.t);
  return (
    <ChartFrame title="Encounters per hour" subtitle="episodes started in each hour, by kind · click to jump" fileName="encounters"
      legend={KINDS.map((k) => ({ name: k === 'copresence' ? 'co-presence' : k, colour: ENCOUNTER_COLOUR[k] }))}
      table={{ head: ['hour', ...KINDS], rows: times.map((t, i) => [hhmm(start_s + t), ...KINDS.map((k) => counts[k]?.[i] ?? 0)]) }}>
      {(svgRef) => (
        <div ref={ref} className="plot">
          <svg ref={svgRef} width={w} height={h} onMouseLeave={() => setHover(null)}>
            <YAxis ticks={ticks} y={y} x0={M.l} x1={w - M.r} />
            {times.map((t, i) => {
              let acc = 0;
              const x0 = M.l + i * band + (band - bw) / 2;
              return (
                <g key={t} onMouseEnter={() => setHover(i)} onClick={() => onSeek(t)} style={{ cursor: 'pointer' }}>
                  <rect x={M.l + i * band} y={M.t} width={band} height={h - M.b - M.t} fill="transparent" />
                  {KINDS.map((k) => {
                    const v = counts[k]?.[i] ?? 0;
                    if (!v) return null;
                    const y0 = y(acc), y1 = y(acc + v); acc += v;
                    return <rect key={k} x={x0} y={y1} width={bw} height={Math.max(0, y0 - y1 - 1)} fill={ENCOUNTER_COLOUR[k]} />;
                  })}
                  {(times.length <= 14 || i % 2 === 0) && <text x={x0 + bw / 2} y={h - M.b + 14} textAnchor="middle" fontFamily={FONT} fontSize={10} fill={INK.muted}>{hhmm(start_s + t).slice(0, 2)}h</text>}
                </g>
              );
            })}
          </svg>
          {hover !== null && (
            <Tip x={M.l + (hover + 0.5) * band} y={20} w={w}>
              <b>{hhmm(start_s + times[hover])}–{hhmm(start_s + times[hover] + 3600)}</b>
              {KINDS.map((k) => <div key={k}><i style={{ background: ENCOUNTER_COLOUR[k] }} />{k} {counts[k]?.[hover] ?? 0}</div>)}
            </Tip>
          )}
        </div>
      )}
    </ChartFrame>
  );
}
