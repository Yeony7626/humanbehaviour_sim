// Progress card of a run set (P6 visual review round 2, R2F2): "Simulating 5 seeds × 12 h, day k of N, about M min
// left", each day listed as a step, then the design analysis; ETA = elapsed ÷ progress − elapsed. Shown over the plan
// area while the 6–11 min run set loads (and on the A/B tab while both sets run).
import { useEffect, useState } from 'react';
import type { SeedSet } from './design/seedSet';
import { jobs, minText } from './jobs';

/** Minutes left from the elapsed wall time and the progress 0 … 1 (NaN until there is progress). */
export function etaMin(elapsedMs: number, progress: number): number {
  if (!(progress > 0.01) || !(elapsedMs > 0)) return NaN;
  return Math.max(0, (elapsedMs / progress - elapsedMs) / 60000);
}

export function RunProgress({ title, sets, labels, extra, jobId }: { title: string; sets: readonly SeedSet[]; labels?: string[]; extra?: { label: string; done: boolean; progress: number }[]; /** The job manager's job: its ETA from measured throughput (UX loop 1, R3b). */ jobId?: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  const start = Math.min(...sets.map((s) => s.startedAt || Date.now()));
  const prog = sets.reduce((a, s) => a + (s.state.phase === 'done' ? 1 : s.state.phase === 'analysing' ? 0.97 : 0.95 * s.state.progress), 0) / Math.max(1, sets.length);
  const job = jobId ? jobs.jobs.find((j) => j.id === jobId && j.state === 'running') : undefined;
  const eta = job ? job.eta / 60 : etaMin(Date.now() - start, prog);
  const n = sets.reduce((a, s) => a + s.seeds.length, 0), fin = sets.reduce((a, s) => a + s.state.finished, 0);
  return (
    <div className="runcard" role="status" aria-live="polite">
      <b>{title}</b>
      {/* Days run in parallel: one honest time left, never "day k of n" (R3b). */}
      <div>{n > 1 ? `${n} days in parallel` : '1 day'}{fin ? ` · ${fin} done` : ''} · {Number.isFinite(eta) ? `${minText(eta)} left` : 'estimating time left…'}</div>
      <progress max={100} value={Math.round(100 * prog)} />
      <ol className="steps">
        {sets.map((s, k) => (
          <li key={k} className="grp">
            {labels && <span className="muted">{labels[k]} · </span>}
            {/* Owner decision 2026-10-20: plan geometry first, then the 1-day quick look (day 1), then the other seeds. */}
            <span className={`step ${s.geo || s.state.phase === 'done' ? 'done' : 'on'}`}>plan geometry {s.geo || s.state.phase === 'done' ? '✓' : '…'}</span>
            {s.seeds.map((seed, i) => { const p = s.seedProgress.get(seed) ?? 0; return <span key={seed} className={`step ${p >= 1 ? 'done' : p > 0 ? 'on' : ''}`}>day {seed}{i === 0 && s.quickLook ? ' (quick look)' : ''} {p >= 1 ? '✓' : p > 0 ? `${Math.round(100 * p)} %` : '…'}</span>; })}
            <span className={`step ${s.state.phase === 'done' ? 'done' : s.state.phase === 'analysing' ? 'on' : ''}`}>design analysis {s.state.phase === 'done' ? '✓' : s.state.phase === 'analysing' ? '…' : ''}</span>
          </li>
        ))}
        {extra?.map((e) => <li key={e.label}><span className={`step ${e.done ? 'done' : e.progress > 0 ? 'on' : ''}`}>{e.label} {e.done ? '✓' : `${Math.round(100 * e.progress)} %`}</span></li>)}
      </ol>
      <div className="muted">Tabs and controls that need these results are greyed until they finish.</div>
    </div>
  );
}
