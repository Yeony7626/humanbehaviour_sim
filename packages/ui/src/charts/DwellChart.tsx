// Dwell per programme (spec §11 "dwell distribution per programme"): per room tag, the middle half of dwell durations
// (25th–75th percentile bar) with the median tick; minutes.
import type { DwellStat } from './derive';
import { INK, RAMPS } from '../view/theme';
import { ChartFrame, FONT, fmt, linear, niceTicks, useWidth } from './core';

export function DwellChart({ stats }: { stats: DwellStat[] }) {
  const [ref, w] = useWidth();
  const rowH = 22, labelW = 110, h = stats.length * rowH + 22;
  const ticks = niceTicks(Math.max(1, ...stats.map((s) => s.p75 / 60)), 4);
  const x = linear(0, ticks[ticks.length - 1], labelW, w - 70);
  return (
    <ChartFrame title="Dwell time per programme" subtitle="minutes · bar = middle half of visits, tick = median" fileName="dwell"
      table={{ head: ['programme', 'visits', 'p25 min', 'median min', 'p75 min', 'mean min'], rows: stats.map((s) => [s.tag, s.n, s.p25 / 60, s.median / 60, s.p75 / 60, s.mean / 60]) }}>
      {(svgRef) => stats.length === 0 ? <p className="empty">no dwells in this run</p> : (
        <div ref={ref} className="plot">
          <svg ref={svgRef} width={w} height={h} fontFamily={FONT} fontSize={11}>
            {ticks.map((t) => <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={h - 18} stroke={t === 0 ? INK.axis : INK.grid} />)}
            {ticks.map((t) => <text key={`l${t}`} x={x(t)} y={h - 4} textAnchor="middle" fontSize={10} fill={INK.muted}>{fmt(t)}</text>)}
            {stats.map((s, i) => {
              const y = i * rowH;
              return (
                <g key={s.tag}>
                  <title>{`${s.tag}: median ${fmt(s.median / 60, 1)} min, middle half ${fmt(s.p25 / 60, 1)}–${fmt(s.p75 / 60, 1)} min, ${s.n} visits`}</title>
                  <text x={labelW - 6} y={y + 15} textAnchor="end" fill={INK.secondary}>{s.tag}</text>
                  <rect x={x(s.p25 / 60)} y={y + 6} width={Math.max(2, x(s.p75 / 60) - x(s.p25 / 60))} height={rowH - 12} rx={3} fill={RAMPS.presence[5]} opacity={0.45} />
                  <line x1={x(s.median / 60)} x2={x(s.median / 60)} y1={y + 3} y2={y + rowH - 3} stroke={RAMPS.presence[5]} strokeWidth={2.5} />
                  <text x={Math.max(x(s.p75 / 60), x(s.median / 60)) + 6} y={y + 15} fill={INK.primary} fontSize={10}>{fmt(s.median / 60, 1)} min · n {s.n}</text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </ChartFrame>
  );
}
