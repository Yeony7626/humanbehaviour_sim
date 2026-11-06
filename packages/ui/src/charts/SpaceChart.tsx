// Per-space results (run record summary.per_space, spec §4 / §11): one horizontal bar per room for the chosen measure,
// sorted; hovering a bar names the room on the plan (onHover → room id).
import { useState } from 'react';
import type { Plan, RunRecord } from '@behavior-sim/sim-core';
import { INK, RAMPS } from '../view/theme';
import { ChartFrame, FONT, fmt, linear, niceTicks, useWidth } from './core';
import { displayName, levelName } from '../app/names';

const MEASURES = {
  mean_occupancy: { label: 'mean occupancy', unit: 'people', get: (s: Row) => s.mean_occupancy },
  peak_occupancy: { label: 'peak occupancy', unit: 'people', get: (s: Row) => s.peak_occupancy },
  time_of_use: { label: 'time in use', unit: '% of run', get: (s: Row, d: number) => (100 * s.time_of_use_s) / Math.max(1, d) },
  copresence_mean: { label: 'co-presence share', unit: '% interacting', get: (s: Row) => 100 * s.copresence_mean },
} as const;
type Row = RunRecord['summary']['per_space'][string];
type Key = keyof typeof MEASURES;

export function SpaceChart({ record, plan, onHover }: { record: RunRecord; plan: Plan; onHover?: (room: string | null) => void }) {
  const [ref, w] = useWidth();
  const [key, setKey] = useState<Key>('mean_occupancy');
  const m = MEASURES[key];
  const rows = Object.entries(record.summary.per_space).map(([room, s]) => ({ room, label: roomLabel(plan, room), v: m.get(s, record.duration_s) }))
    .sort((a, b) => b.v - a.v);
  const rowH = 20, labelW = 128, h = rows.length * rowH + 22;
  const ticks = niceTicks(Math.max(1e-9, ...rows.map((r) => r.v)), 4);
  const x = linear(0, ticks[ticks.length - 1], labelW, w - 40);
  return (
    <ChartFrame title="Rooms" subtitle={`${m.label} per room (${m.unit})`} fileName={`rooms-${key}`}
      table={{ head: ['room', 'label', `${m.label} (${m.unit})`], rows: rows.map((r) => [r.room, r.label, r.v]) }}>
      {(svgRef) => (
        <div ref={ref} className="plot">
          <div className="seg small">{(Object.keys(MEASURES) as Key[]).map((k) => <button key={k} className={k === key ? 'on' : ''} onClick={() => setKey(k)}>{MEASURES[k].label}</button>)}</div>
          <svg ref={svgRef} width={w} height={h} fontFamily={FONT} fontSize={11}>
            {ticks.map((t) => <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={h - 18} stroke={t === 0 ? INK.axis : INK.grid} />)}
            {ticks.map((t) => <text key={`l${t}`} x={x(t)} y={h - 4} textAnchor="middle" fontSize={10} fill={INK.muted}>{fmt(t)}</text>)}
            {rows.map((r, i) => (
              <g key={r.room} onMouseEnter={() => onHover?.(r.room)} onMouseLeave={() => onHover?.(null)}>
                <rect x={0} y={i * rowH} width={w} height={rowH} fill="transparent" />
                <text x={labelW - 6} y={i * rowH + 14} textAnchor="end" fill={INK.secondary}>{r.label}</text>
                <rect x={labelW} y={i * rowH + 4} width={Math.max(0, x(r.v) - labelW)} height={rowH - 8} rx={3} fill={RAMPS.presence[4]}><title>{`${r.label}: ${fmt(r.v)} ${m.unit}`}</title></rect>
                <text x={x(r.v) + 4} y={i * rowH + 14} fill={INK.primary} fontSize={10}>{fmt(r.v, 1)}</text>
              </g>
            ))}
          </svg>
        </div>
      )}
    </ChartFrame>
  );
}

/** Room label with its level when the label repeats across levels ("Corridor · L01"); the one display name of the plan
 *  labels (R5-FIX7). */
export function roomLabel(plan: Plan, id: string): string {
  const r = plan.rooms.find((x) => x.id === id);
  if (!r) return id;
  const name = displayName(r);
  return plan.rooms.filter((x) => displayName(x) === name).length > 1 ? `${name} · ${levelName(plan, r.level)}` : name;
}
