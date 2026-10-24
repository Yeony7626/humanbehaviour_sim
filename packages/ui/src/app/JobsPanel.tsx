// "Jobs" panel in the header (UX loop 1, R3a / R3g): every running simulation with its plain name, progress, ETA from
// measured throughput and a Cancel button; a finished job is announced in an aria-live region, in document.title
// ("✓ A/B ready") and in a toast.
import { useEffect, useRef, useState } from 'react';
import { jobs, minText, type Job } from './jobs';
import { toast } from './toast';

const BASE_TITLE = typeof document !== 'undefined' ? document.title : 'behavior-sim';
const READY: Record<Job['kind'], string> = { review: 'design review ready', replay: 'replay ready', gaze: 'gaze ready', whatif: 'variant ready', ab: 'A/B ready', robust: 'robustness check ready' };

export function useJobs() {
  const [, tick] = useState(0);
  useEffect(() => jobs.onChange(() => tick((n) => n + 1)), []);
  return jobs;
}

export function JobsPanel() {
  const m = useJobs();
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => jobs.onFinish((j) => {
    const msg = j.state === 'done' ? `✓ ${j.name}: finished` : j.state === 'cancelled' ? `${j.name}: cancelled` : `${j.name}: failed`;
    setSaid(msg);
    if (j.state === 'done') { toast(msg, 5000); if (typeof document !== 'undefined') document.title = `✓ ${READY[j.kind]} · ${BASE_TITLE}`; }
  }), []);
  // The title goes back once the user is looking at the page again.
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') setTimeout(() => { document.title = BASE_TITLE; }, 4000); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const live = m.running();
  const recent = m.jobs.filter((j) => !live.includes(j)).slice(-3);
  return (
    <div className="jobs" ref={ref}>
      <button className={`jobsbtn${live.length ? ' busy' : ''}`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        Jobs{live.length ? ` (${live.length}) · ${m.headline().split(': ').pop()}` : ': none running'}
      </button>
      <div className="sr-only" role="status" aria-live="polite">{said}</div>
      {open && (
        <div className="jobslist" role="dialog" aria-label="Jobs">
          {!live.length && !recent.length && <p className="muted">Nothing is simulating. Every Run button says how long it will take before you press it.</p>}
          {live.length > 1 && <p className="sub">{m.headline()}</p>}
          {[...live, ...recent].map((j) => (
            <div key={j.id} className={`job s-${j.state}`}>
              <div className="jobname"><b>{j.name}</b>{j.stage && <span className="jobstage" data-testid="job-stage"> · {j.stage()}</span>}{j.note && <span className="muted"> · {j.note}</span>}</div>
              {j.state === 'running' || j.state === 'queued' ? (
                <div className="jobrow">
                  <progress max={100} value={Math.round(100 * Math.max(0, Math.min(1, j.progress())))} aria-label={`${j.name} progress`} />
                  <span>{Math.round(100 * Math.max(0, Math.min(1, j.progress())))} % · {j.state === 'queued' ? 'queued' : `${minText(j.eta / 60)} left`}</span>
                  {j.cancel && <button className="ghost inline" onClick={() => m.cancel(j.id)}>Cancel</button>}
                </div>
              ) : <div className="jobrow muted">{j.state === 'done' ? `✓ done in ${minText(((j.finishedAt ?? j.startedAt) - j.startedAt) / 60000).replace('≈ ', '')}` : j.state === 'cancelled' ? 'cancelled' : 'failed'}</div>}
            </div>
          ))}
          <p className="sub muted">Times come from what this computer has simulated so far (people × simulated hours per second), updated every second.</p>
        </div>
      )}
    </div>
  );
}
