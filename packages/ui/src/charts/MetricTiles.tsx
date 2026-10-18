// Headline numbers (run record summary.metrics, spec §11): stat tiles, not charts. Co-presence share leads (the headline
// interaction metric, decisions.md 2026-10-16); chance encounters are secondary.
import type { RunRecord } from '@behavior-sim/sim-core';
import { fmt } from './core';

export const METRIC_INFO: Record<string, { label: string; unit: string; scale?: number; note?: string }> = {
  copresence_share: { label: 'Co-presence share', unit: '%', scale: 100, note: 'interacting ÷ present, over snapshots (headline)' },
  copresence_per_100m2: { label: 'Interacting per 100 m²', unit: 'p/100 m²', note: 'mean over occupied rooms at snapshots' },
  chance_encounters_per_person_hour: { label: 'Chance encounters', unit: '/person·h', note: 'secondary' },
  utilisation_average: { label: 'Desk utilisation (avg)', unit: '%', scale: 100, note: 'benchmark 41 % (S15)' },
  utilisation_peak_hour: { label: 'Desk utilisation (peak h)', unit: '%', scale: 100, note: 'benchmark 68 % (S15)' },
  queue_wait_mean_s: { label: 'Queue wait (mean)', unit: 's' },
  queue_wait_p95_s: { label: 'Queue wait (p95)', unit: 's' },
  lift_awt_s: { label: 'Lift average wait', unit: 's', note: 'benchmark 25–42 s (S12)' },
};

export const metricLabel = (k: string) => METRIC_INFO[k]?.label ?? k;
export const metricValue = (k: string, v: number) => fmt(v * (METRIC_INFO[k]?.scale ?? 1), 2);
export const metricUnit = (k: string) => METRIC_INFO[k]?.unit ?? '';

export function MetricTiles({ record }: { record: RunRecord }) {
  const keys = [...Object.keys(METRIC_INFO).filter((k) => k in record.summary.metrics), ...Object.keys(record.summary.metrics).filter((k) => !(k in METRIC_INFO))];
  const p = record.population;
  return (
    <div className="tiles">
      <div className="tile"><span className="tl">People</span><span className="tv">{p.arrived}</span><span className="tn">{p.generated} in the population · {p.departed} left</span></div>
      {keys.map((k) => (
        <div className="tile" key={k} title={k}>
          <span className="tl">{metricLabel(k)}</span>
          <span className="tv">{metricValue(k, record.summary.metrics[k])}<small> {metricUnit(k)}</small></span>
          {METRIC_INFO[k]?.note && <span className="tn">{METRIC_INFO[k].note}</span>}
        </div>
      ))}
    </div>
  );
}
