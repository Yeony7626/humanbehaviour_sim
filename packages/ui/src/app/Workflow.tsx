// Workflow strip and first-visit welcome (UX loop 1, R2a / R2b): a thin, always-visible "start here" under the header
// with five clickable steps, each marked done / current, and a dismissible three-line welcome card above the findings.
import { useState } from 'react';
import type { Question } from './design/model';

type View = Question | 'diagnosis' | 'flow' | 'replay' | 'gaze' | 'whatif';
const WELCOME_KEY = 'behavior-sim.welcome.dismissed.v1';

export function WorkflowStrip({ tab, view, setTab, goTab, model, simulated, done, restored, busy, abDone }: {
  tab: 'review' | 'ab'; view: View; setTab: (t: 'review' | 'ab') => void; goTab: (v: View) => void;
  /** Geometry answers in (findings readable). */ model: boolean; simulated: boolean; done: boolean; restored: boolean; busy: boolean; abDone: boolean;
}) {
  const [where, setWhere] = useState(false);
  const findingsTab = tab === 'review' && (view === 'diagnosis' || typeof view === 'number');
  const testing = tab === 'ab' || view === 'whatif';
  const steps = [
    { n: 1, label: 'Plan', state: 'done', title: 'pick the plan and scenario in the header' },
    { n: 2, label: restored ? 'Simulate a day · restored' : done ? 'Simulate a day · done' : busy ? 'Simulate a day · running' : 'Simulate a day', state: done || restored ? 'done' : busy ? 'current' : '', title: 'the simulated days run in the background; the Jobs panel shows how long' },
    { n: 3, label: 'Read findings', state: findingsTab ? 'current' : model ? 'done' : '', title: 'Plan diagnosis: the recommendation, the problems ranked worst first with the design moves, and what already works' },
    { n: 4, label: 'Test changes', state: testing ? 'current' : abDone ? 'done' : '', title: 'What-if (edit walls, screens, furniture) or Compare two plans (A/B)' },
    { n: 5, label: 'Export', state: '', title: 'CSV, plan PNG and a one-image summary, at the bottom of the plan' },
  ] as const;
  const click = (n: number) => {
    if (n === 3) { setTab('review'); if (view !== 'diagnosis' && typeof view !== 'number') goTab('diagnosis'); }
    if (n === 5) { setTab('review'); requestAnimationFrame(() => document.getElementById('exports')?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }
  };
  return (
    <nav className="workflow" aria-label="workflow">
      <ol>
        {steps.map((s) => (
          <li key={s.n} className={`wf ${s.state}`} aria-current={s.state === 'current' ? 'step' : undefined}>
            {s.n === 4 ? (
              <span className="wfbtn" title={s.title}><span className="wfn">{s.state === 'done' ? '✓' : s.n}</span> {s.label}:{' '}
                <button className="ghost inline" onClick={() => { setTab('review'); goTab('whatif'); }}>What-if</button> or{' '}
                <button className="ghost inline" onClick={() => setTab('ab')}>Compare two plans (A/B)</button></span>
            ) : (
              <button className="wfbtn" title={s.title} onClick={() => click(s.n)} disabled={s.n === 1 || s.n === 2}><span className="wfn">{s.state === 'done' ? '✓' : s.n}</span> {s.label}</button>
            )}
            {s.n === 1 && <button className="ghost inline wfwhere" aria-expanded={where} onClick={() => setWhere((w) => !w)}>Where do plans come from?</button>}
          </li>
        ))}
      </ol>
      {where && <p className="wfnote" role="note">The plans here are built-in demo floors (an office floor, a residential floor, and the ARCH540 Seagram floor in two fit-outs). Importing your own plan is not available yet. <button className="ghost inline" onClick={() => setWhere(false)}>close</button></p>}
    </nav>
  );
}

/** First-visit card (R2b): what the tool does, that a simulated day has started (or was restored), how long, what to read first. */
export function WelcomeCard({ restored, minutes, days }: { restored: boolean; minutes: number; days: number }) {
  const [gone, setGone] = useState(() => { try { return globalThis.localStorage?.getItem(WELCOME_KEY) === '1'; } catch { return false; } });
  if (gone) return null;
  const close = () => { setGone(true); try { globalThis.localStorage?.setItem(WELCOME_KEY, '1'); } catch { /* private mode */ } };
  return (
    <section className="welcome" aria-label="welcome">
      <p><b>This tool simulates a working day of people on a floor plan</b> — where they walk, wait, meet and look — and turns it into design findings with the change that would help.</p>
      <p>{restored ? `The ${days} simulated days of this plan were restored from an earlier run, so the results are ready now.` : `A simulation of ${days} day${days > 1 ? 's' : ''} has started for the plan in the header (about ${Math.max(1, Math.round(minutes))} min); the plan-geometry answers appear within seconds and the rest fill in as it runs.`}</p>
      <p>Read first: the <b>Answer</b> line above the plan and the findings on the right, question 1 to 4. A green <b>✓ Pass</b> needs no change.</p>
      <button className="ghost inline" onClick={close} aria-label="dismiss the welcome card">Got it</button>
    </section>
  );
}
