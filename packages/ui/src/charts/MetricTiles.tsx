// Headline numbers (run record summary.metrics, spec §11): stat tiles, not charts. Co-presence share leads (the headline
// interaction metric, decisions.md 2026-10-16); chance encounters are secondary.
import type { RunRecord } from '@behavior-sim/sim-core';
import type { RunSetSummary } from '../runset/aggregate';
import { fmt } from './core';

export const METRIC_INFO: Record<string, { label: string; unit: string; scale?: number; note?: string; /** Source of a benchmark (S-code), shown on hover only (R4-FIX2d). */ src?: string }> = {
  copresence_share: { label: 'Co-presence share', unit: '%', scale: 100, note: 'interacting ÷ present, over snapshots (headline)' },
  copresence_per_100m2: { label: 'Interacting per 100 m²', unit: 'p/100 m²', note: 'mean over occupied rooms at snapshots' },
  chance_encounters_per_person_hour: { label: 'Chance encounters', unit: '/person·h', note: 'secondary' },
  utilisation_average: { label: 'Desk utilisation (avg)', unit: '%', scale: 100, note: 'benchmark 41 %', src: 'S15' },
  utilisation_peak_hour: { label: 'Desk utilisation (peak h)', unit: '%', scale: 100, note: 'benchmark 68 %', src: 'S15' },
  queue_wait_mean_s: { label: 'Queue wait (mean)', unit: 's' },
  queue_wait_p95_s: { label: 'Queue wait (p95)', unit: 's' },
  lift_awt_s: { label: 'Lift average wait', unit: 's', note: 'benchmark 25–42 s', src: 'S12' },
};

export const metricLabel = (k: string) => METRIC_INFO[k]?.label ?? k;
export const metricValue = (k: string, v: number) => fmt(v * (METRIC_INFO[k]?.scale ?? 1), 2);
export const metricUnit = (k: string) => METRIC_INFO[k]?.unit ?? '';

/** Utilisation above 100 % = desks double-booked by the generator (decisions.md 2026-10-18 (r)); flagged wherever shown. */
export const overUtilised = (k: string, v: number) => k.startsWith('utilisation') && v > 1;
export const OVER_NOTE = '⚠ over 100 %: two people on one desk (generator, fixed in Phase 7) — not a design result';

export function MetricTiles({ record, summary, end }: { record: RunRecord; summary?: RunSetSummary | null; /** Clock at the end of the run window ("19:00"). */ end?: string }) {
  const keys = [...Object.keys(METRIC_INFO).filter((k) => k in record.summary.metrics), ...Object.keys(record.summary.metrics).filter((k) => !(k in METRIC_INFO))];
  const p = record.population;
  return (
    <div className="tiles">
      <div className="tile" title="entries = every time someone came in through an entrance (visitors, and people coming back from going out, count again); population = occupants + visitors generated for the day; left = departures through an entrance by the end of the window">
        <span className="tl">People (replay seed {record.seed})</span><span className="tv">{p.arrived}<small> entries</small></span>
        <span className="tn">{p.arrived} entered incl. visitors and returns · {p.generated} people in the population (occupants + visitors) · {p.departed} left{end ? ` by ${end}` : ''}</span>
      </div>
      {keys.map((k) => (
        <div className={`tile${overUtilised(k, record.summary.metrics[k]) ? ' over' : ''}`} key={k} title={METRIC_INFO[k]?.src ? `${k} · benchmark source ${METRIC_INFO[k].src}` : k}>
          <span className="tl">{metricLabel(k)}</span>
          {summary?.metrics[k] && summary.n > 1
            ? <span className="tv">{metricValue(k, summary.metrics[k].mean)}<small> ± {metricValue(k, summary.metrics[k].ci)} {metricUnit(k)}</small></span>
            : <span className="tv">{metricValue(k, record.summary.metrics[k])}<small> {metricUnit(k)}</small></span>}
          <span className="tn">{summary && summary.n > 1 ? `mean ± 95 % CI over ${summary.n} seeds` : 'replay seed only'}{METRIC_INFO[k]?.note ? ` · ${METRIC_INFO[k].note}` : ''}</span>
          {overUtilised(k, summary?.metrics[k]?.mean ?? record.summary.metrics[k]) && <span className="tn flag">{OVER_NOTE}</span>}
        </div>
      ))}
    </div>
  );
}
