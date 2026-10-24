// "Check robustness" (owner decision 2026-10-20): re-run A vs B with key assumptions varied and say, per scorecard verdict,
// whether it holds. The button, progress with a time estimate, cancel, the variant list and the per-verdict result table;
// the per-row "robust?" badge sits in the scorecard's verdict cell (RobustBadge).
import { useEffect, useMemo, useState } from 'react';
import type { DesignModel } from '../app/design/model';
import { QUESTIONS, type Question } from '../app/design/model';
import { ASSUMPTIONS, badgeText, CLASS_WORDS, robustSentence, ROBUSTNESS, variantsFor, type RowRobustness } from './robustness';
import { durText, type RobustnessCheck } from './robustnessRun';
import type { Row } from './scorecard';

export function RobustBadge({ r }: { r: RowRobustness }) {
  // Descriptive / n/a rows have nothing to test: no badge.
  if (r.status === 'not tested' && !r.base && /descriptive|n\/a/.test(r.reason ?? '')) return null;
  const cls = r.status === 'not tested' ? 'not-tested' : r.status;
  return <i className={`robust r-${cls}`} data-robust={r.status} title={robustSentence(r)}>robust? {badgeText(r)}</i>;
}

const phaseWord = { queued: 'queued', running: 'running', done: 'done', cached: 'from cache', error: 'failed' } as const;

export function RobustnessPanel({ check, rows, a, b, onStart, disabled }: { check: RobustnessCheck | null; /** The base scorecard rows (memoised by the view). */ rows: readonly Row[]; a: DesignModel; /** Plan B: the pre-run count is the variants selected by applies_to for the pair (§11.5). */ b?: DesignModel; onStart: () => void; disabled?: boolean }) {
  // Progress ticks re-render this panel only.
  const [, setTick] = useState(0);
  useEffect(() => (check ? check.onChange(() => setTick((n) => n + 1)) : undefined), [check]);
  const s = check?.state, busy = s?.phase === 'running';
  const n = check?.variants.length ?? (b ? variantsFor(a.plan, b.plan, a.config).length : ROBUSTNESS.variants.length), seeds = ROBUSTNESS.seeds.length;
  const res = useMemo(() => (check ? check.result(rows) : null), [check, rows, check?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const verdictRows = rows.filter((x) => { const r = res?.get(x.key); return r && (r.base || !/descriptive|n\/a/.test(r.reason ?? '')); });
  const count = (st: RowRobustness['status']) => verdictRows.filter((x) => res!.get(x.key)!.status === st).length;
  return (
    <section className="panel robustness" data-testid="ab-robustness" data-phase={s?.phase ?? 'idle'}>
      <header className="row">
        <div>
          <h3>Robustness of the verdicts</h3>
          <p className="sub">Re-runs A and B under {n} assumption variants ({Object.values(ASSUMPTIONS).join(' · ')}), {seeds} paired simulated days each (days {ROBUSTNESS.seeds.join(', ')}; the scorecard uses {a.seeds.length}). A verdict <b>holds</b> only if its direction and its materiality (≈ same or not) stay the same in every variant. The set of variants is an assumption.</p>
        </div>
        {busy ? <button className="ghost" onClick={() => check!.cancel()}>Cancel</button>
          : <button className="primary" disabled={disabled} onClick={onStart} title={check ? 'run the check again; finished variants come back from the cache' : 'runs in the background; the scorecard stays usable'}>{check ? 'Re-check robustness' : 'Check robustness'}</button>}
      </header>
      {s && s.phase !== 'idle' && (
        <>
          <div className="rbar" aria-label="robustness progress"><i style={{ width: `${Math.round(100 * s.progress)}%` }} /></div>
          <p className="sub" data-testid="ab-robustness-status">
            {s.phase === 'running' ? <>Up to {check!.lanes} simulations at a time · {Math.round(100 * s.progress)} % · {durText(s.elapsed_s)} so far · {s.eta_s !== null ? `about ${durText(s.eta_s)} left` : s.estimate_s ? `about ${durText(s.estimate_s)} in all (estimate from the A/B run)` : 'estimating…'}</>
              : s.phase === 'done' ? <>Done in {durText(s.elapsed_s)} · {s.message} · {count('holds')} verdict{count('holds') === 1 ? '' : 's'} hold, {count('depends')} depend on an assumption, {count('not tested')} not tested</>
              : s.phase === 'cancelled' ? <>Cancelled after {durText(s.elapsed_s)}; finished variants are cached.</> : s.message}
          </p>
          <ul className="vlist">{check!.variants.map((x) => <li key={x.v.id} data-variant={x.v.id} data-phase={x.phase}>{x.label}: {phaseWord[x.phase]}{x.phase === 'running' ? ` ${Math.round(100 * x.progress)} %` : ''}{x.wall_s && x.phase === 'done' ? ` (${durText(x.wall_s)})` : ''}{x.error ? ` — ${x.error}` : ''}</li>)}</ul>
          {res && verdictRows.length > 0 && (
            <div className="table-wrap">
              <table data-testid="ab-robustness-table">
                <thead><tr><th>verdict row</th><th>base verdict ({a.seeds.length} simulated days)</th><th>robust?</th><th>detail</th></tr></thead>
                <tbody>{verdictRows.map((x) => {
                  const r = res.get(x.key)!;
                  return <tr key={x.key} data-key={x.key} data-robust={r.status}><td>Q{x.def.q as Question} · {x.label}</td><td>{r.base ? CLASS_WORDS[r.base] : '—'}</td><td><RobustBadge r={r} /></td><td className="muted">{robustSentence(r)}</td></tr>;
                })}</tbody>
              </table>
              <p className="muted">Questions: {([1, 2, 3, 4] as Question[]).map((q) => `Q${q} ${QUESTIONS[q].title}`).join(' · ')}. Not tested = no verdict to test, or the base's own days {ROBUSTNESS.seeds.join('–')} already read differently from its {a.seeds.length} days (too close to call with {seeds} days).</p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
