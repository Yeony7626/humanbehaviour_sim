// Observer codes per snapshot (spec §10 S37: sitting · standing · walking · interacting, plus visiting / chatting groups)
// — the round-by-round view a field observer would record. Stacked bars per snapshot tick; click seeks the replay to the
// tick, where the interaction layer rings the groups.
import { useState } from 'react';
import type { SnapshotMsg } from '../app/session';
import { CODE_COLOUR, CODE_NAME } from '../view/theme';
import { ChartFrame, hhmm, linear, M, niceTicks, Tip, TimeAxis, useWidth, YAxis } from './core';

export function ObserverChart({ snapshots, start_s, t1_s, onSeek }: { snapshots: SnapshotMsg[]; start_s: number; t1_s: number; onSeek: (t: number) => void }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const h = 170, codes = [1, 2, 3, 4];
  const counts = snapshots.map((s) => codes.map((c) => s.codes.reduce((n, v) => n + (v === c ? 1 : 0), 0)));
  const ticks = niceTicks(Math.max(1, ...counts.map((r) => r.reduce((a, b) => a + b, 0))));
  const x = linear(0, Math.max(1, t1_s), M.l + 6, w - M.r - 6), y = linear(0, ticks[ticks.length - 1], h - M.b, M.t);
  const step = snapshots.length > 1 ? x(snapshots[1].t_s) - x(snapshots[0].t_s) : 40;
  const bw = Math.max(3, Math.min(28, step - 2)); // 2 px surface gap between bars
  return (
    <ChartFrame title="Observer codes at each snapshot" subtitle="people per code (S37) · visiting / chatting groups in the tooltip · click a bar to jump there"
      legend={codes.map((c) => ({ name: CODE_NAME[c], colour: CODE_COLOUR[c] }))} fileName="observer-codes"
      table={{ head: ['time', ...codes.map((c) => CODE_NAME[c]), 'visiting groups', 'chatting groups'], rows: snapshots.map((s, i) => [hhmm(start_s + s.t_s), ...counts[i], s.visiting?.length ?? 0, s.chatting?.length ?? 0]) }}>
      {(svgRef) => (
        <div ref={ref} className="plot">
          <svg ref={svgRef} width={w} height={h} onMouseLeave={() => setHover(null)}>
            <YAxis ticks={ticks} y={y} x0={M.l} x1={w - M.r} />
            {snapshots.map((s, i) => {
              let acc = 0;
              return (
                <g key={s.t_s} onMouseEnter={() => setHover(i)} onClick={() => onSeek(s.t_s)} style={{ cursor: 'pointer' }}>
                  <rect x={x(s.t_s) - step / 2} y={M.t} width={Math.max(step, bw)} height={h - M.b - M.t} fill="transparent" />
                  {codes.map((c, k) => {
                    const v = counts[i][k];
                    if (!v) return null;
                    const y0 = y(acc), y1 = y(acc + v);
                    acc += v;
                    return <rect key={c} x={x(s.t_s) - bw / 2} y={y1} width={bw} height={Math.max(0, y0 - y1 - 1)} fill={CODE_COLOUR[c]} rx={k === codes.length - 1 ? 2 : 0} />;
                  })}
                </g>
              );
            })}
            <TimeAxis t0={0} t1={t1_s} x={x} y={h - M.b} start={start_s} />
          </svg>
          {hover !== null && snapshots[hover] && (
            <Tip x={x(snapshots[hover].t_s)} y={20} w={w}>
              <b>{hhmm(start_s + snapshots[hover].t_s)}</b>
              {codes.map((c, k) => <div key={c}><i style={{ background: CODE_COLOUR[c] }} />{CODE_NAME[c]} {counts[hover][k]}</div>)}
              <div>visiting groups {snapshots[hover].visiting?.length ?? 0} · chatting groups {snapshots[hover].chatting?.length ?? 0}</div>
            </Tip>
          )}
        </div>
      )}
    </ChartFrame>
  );
}
