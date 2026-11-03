// Chart building blocks (plain SVG + React): frame with title, legend, table view and SVG download; linear scales;
// time axis in clock time; hover tooltip. Marks follow the dataviz rules: thin marks, 2 px lines, recessive grid,
// legend for ≥ 2 series, text in ink tokens (never the series colour).
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { downloadText } from '../export/download';
import { toCsv } from '../export/csv';
import { INK } from '../view/theme';

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const M = { l: 40, r: 12, t: 8, b: 24 };

export const linear = (d0: number, d1: number, r0: number, r1: number) => (x: number) => (d1 === d0 ? r0 : r0 + ((x - d0) / (d1 - d0)) * (r1 - r0));

/** "Nice" upper bound and ticks for a [0, max] axis. */
export function niceTicks(max: number, n = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.999; v += step) out.push(+v.toFixed(10));
  return out;
}

export const hhmm = (s: number) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;

export interface LegendItem { name: string; colour: string }

export function ChartFrame(props: {
  title: string; subtitle?: string; legend?: LegendItem[]; table: { head: string[]; rows: (string | number)[][] };
  children: (svgRef: React.RefObject<SVGSVGElement | null>) => ReactNode; fileName: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [showTable, setShowTable] = useState(false);
  const download = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    downloadText(`${props.fileName}.svg`, new XMLSerializer().serializeToString(clone), 'image/svg+xml');
  };
  return (
    <section className="chart">
      <header>
        <div>
          <h3>{props.title}</h3>
          {props.subtitle && <p className="sub">{props.subtitle}</p>}
        </div>
        <div className="chart-actions">
          <button className="ghost" aria-label={`Table view of the ${props.title} chart`} aria-pressed={showTable} onClick={() => setShowTable(!showTable)}>{showTable ? 'chart' : 'table'}</button>
          {showTable
            ? <button className="ghost" aria-label={`Download ${props.title} as CSV`} onClick={() => downloadText(`${props.fileName}.csv`, toCsv(props.table.head, props.table.rows))} title="Download this table as CSV">CSV</button>
            : <button className="ghost" aria-label={`Download ${props.title} as SVG`} onClick={download} title="Download this chart as SVG">SVG</button>}
        </div>
      </header>
      {props.legend && props.legend.length > 1 && (
        <div className="legend">{props.legend.map((l, i) => <span key={`${l.name}-${i}`}><i style={{ background: l.colour }} />{l.name}</span>)}</div>
      )}
      {showTable ? (
        <div className="table-wrap"><table aria-label={props.title}><thead><tr>{props.table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{props.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{typeof c === 'number' ? fmt(c) : c}</td>)}</tr>)}</tbody></table></div>
      ) : props.children(svgRef)}
    </section>
  );
}

import { fmt } from './format';
export { fmt };

export function YAxis({ ticks, y, x0, x1, label }: { ticks: number[]; y: (v: number) => number; x0: number; x1: number; label?: (v: number) => string }) {
  return (
    <g fontFamily={FONT} fontSize={10} fill={INK.secondary}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={y(t)} y2={y(t)} stroke={t === 0 ? INK.axis : INK.grid} strokeWidth={1} />
          <text x={x0 - 6} y={y(t) + 3} textAnchor="end">{label ? label(t) : fmt(t)}</text>
        </g>
      ))}
    </g>
  );
}

export function TimeAxis({ t0, t1, x, y, start }: { t0: number; t1: number; x: (t: number) => number; y: number; start: number }) {
  const span = t1 - t0, step = span > 6 * 3600 ? 7200 : span > 2 * 3600 ? 3600 : span > 1800 ? 600 : span > 600 ? 300 : 60;
  const ticks: number[] = [];
  for (let s = Math.ceil((start + t0) / step) * step; s <= start + t1; s += step) ticks.push(s - start);
  return (
    <g fontFamily={FONT} fontSize={10} fill={INK.secondary}>
      {ticks.map((t) => <text key={t} x={x(t)} y={y + 14} textAnchor="middle">{hhmm(start + t)}</text>)}
    </g>
  );
}

/** Tooltip box positioned over the chart (HTML, so text wraps and stays in ink colours). */
export function Tip({ x, y, w, children }: { x: number; y: number; w: number; children: ReactNode }) {
  const left = x > w * 0.6 ? undefined : x + 12, right = x > w * 0.6 ? w - x + 12 : undefined;
  return <div className="tip" style={{ left, right, top: Math.max(0, y - 10) }}>{children}</div>;
}

export function useWidth(initial = 420): [React.RefCallback<HTMLDivElement>, number] {
  const [w, setW] = useState(initial);
  const obs = useRef<ResizeObserver | null>(null);
  const cb: React.RefCallback<HTMLDivElement> = useCallback((el: HTMLDivElement | null) => {
    obs.current?.disconnect();
    if (!el) return;
    obs.current = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width))));
    obs.current.observe(el);
  }, []);
  return [cb, w];
}
