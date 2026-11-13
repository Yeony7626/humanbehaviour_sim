import { useRef } from 'react';
import type { CardCompare } from './compare';
import { STATUS_TEXT } from './compare';
import { fx } from './derive';
import type { MovePreview } from './movePreview';
import { PAIRING_TEXT } from '../../whatif/pairing';
import { studyRunLabel, type StudyComparisons, type StudyRun } from './studyComparison';
import type { VariantComparison } from './variantCards';
import { stageLabel } from '../../fidelity/wording';
import './comparison-control.css';

export function measuredValue(c: CardCompare) {
  return c.variant === null ? c.status === 'gone' ? 'Finding no longer flagged' : 'Not quantified' : `${fx(c.variant / 60, 1)} person-min/day`;
}
export function measuredDelta(c: CardCompare) {
  if (!c.delta) return 'No paired estimate';
  const d = c.delta;
  return `${d.mean >= 0 ? '+' : '−'}${fx(Math.abs(d.mean) / 60, 1)}${d.n > 1 && Number.isFinite(d.ci) ? ` ± ${fx(d.ci / 60, 1)}` : ''} person-min/day${d.n === 1 ? ' · one day, direction only' : ` · ${d.n} paired days`}`;
}

export function ComparisonControl({ controller, preview, name, run, comparison, findingId, roomIds, compact = false }: {
  controller: StudyComparisons; preview: MovePreview | undefined; name: string; run?: StudyRun; comparison: VariantComparison | null; findingId: string; roomIds?: readonly string[]; compact?: boolean;
}) {
  const section = useRef<HTMLElement>(null);
  const start = () => {
    if (preview && controller.run(preview, name)) section.current?.focus({ preventScroll: true });
  };
  const active = controller.active, running = run && active === run;
  const c = comparison?.statuses.get(findingId);
  const canRun = !!preview?.variant?.edits.length && !!preview.plan && !!controller.base.stageK;
  const finished = run && !run.cancelled && run.set.state.phase === 'done';
  const retained = controller.retained;
  const restoring = controller.restoreReady === false;
  const decision = <div className="study-retain" aria-label="Keep a decision">
    <p className="study-run-label">Decision for the review sheet</p>
    <p role="status">{restoring ? controller.persistenceMessage : retained?.kind === 'study' ? `Kept: ${retained.name}.` : retained?.kind === 'base' ? 'Kept: original plan.' : 'No decision kept yet.'} Browsing another option does not replace this decision.</p>
    <div><button disabled={restoring} aria-pressed={retained?.kind === 'base'} onClick={() => controller.keepOriginal({ findingId, roomIds }, run)}>Keep original</button>
      <button disabled={restoring || !run || !controller.canKeep(run)} aria-pressed={!!run && retained?.kind === 'study' && retained.key === run.key} onClick={() => run && controller.keep(run, { findingId, roomIds })}>Keep tested option</button></div>
    {!finished && <p>Finish a comparison before keeping an option. Keeping records a review choice; it does not edit the source plan.</p>}
  </div>;
  if (compact) return <section ref={section} tabIndex={-1} className="study-run study-run-mobile" aria-label="Test selected drawing on mobile">
    <p className="study-run-label">{name}</p>
    {run && <p role="status">{studyRunLabel(run)}</p>}
    {running ? <><progress aria-label="Comparison progress" max={1} value={run.set.state.progress} /><button className="linkish" onClick={() => controller.cancel(run)}>Stop comparison</button></> : !finished && <button className="study-run-start" disabled={!canRun || !!active} onClick={start}>{run ? 'Retry comparison' : 'Test original vs option'}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5 3 7 5-7 5Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg></button>}
    {active && active !== run && <p>Testing “{active.name}”.<button className="linkish" onClick={() => controller.cancel(active)}>Stop that comparison</button></p>}
    {!canRun && <p>{preview?.variant ? 'Waiting for the existing plan’s first simulated day.' : preview?.note}</p>}
    {c && <p>{measuredValue(c)} · {measuredDelta(c)}{run?.unstable.get(findingId)?.text && <><br />{run.unstable.get(findingId)!.text}</>}</p>}
    {run?.set.state.phase === 'error' && <p role="alert">{run.set.state.message}</p>}
    {decision}
  </section>;
  return <section ref={section} tabIndex={-1} className="study-run" aria-label="Test the selected design move">
    <p className="study-run-note">{controller.base.seeds.length} matched days · same run settings as the existing plan. Your plan stays unchanged.</p>
    {!finished && !running && <button className="study-run-start" disabled={!canRun || !!active} onClick={start}>{run ? 'Retry comparison' : 'Test original vs option'}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5 3 7 5-7 5Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg></button>}
    {!canRun && <p>{!preview?.variant?.edits.length ? preview?.note || 'Draw an option before testing.' : 'Waiting for the existing plan’s first simulated day.'}</p>}
    {active && active !== run && <p role="status">Testing “{active.name}”. Finish or stop that comparison before starting another.<button className="linkish" onClick={() => controller.cancel(active)}>Stop that comparison</button></p>}
    {run && <div className="study-run-progress">
      <p role="status">{studyRunLabel(run)}</p>
      {running && <><progress aria-label="Comparison progress" max={1} value={run.set.state.progress} /><button className="linkish" onClick={() => controller.cancel(run)}>Stop comparison</button></>}
      {run.set.state.phase === 'error' && <p role="alert">{run.set.state.message}</p>}
    </div>}
    {c && <div className="study-measured" aria-label="Measured consequence">
      <p className="study-run-label">{run?.cancelled || run?.set.state.phase === 'error' ? 'Partial evidence' : finished ? 'Measured consequence' : 'Early evidence · still refining'}</p>
      <p className="study-measured-value">{measuredValue(c)}</p>
      <p>{measuredDelta(c)}</p><p>{c.delta && c.delta.n > 1 ? '± is the 95% confidence interval. ' : ''}{STATUS_TEXT[c.status] === 'gone' ? 'This finding is no longer flagged; that does not establish zero time lost.' : `Finding: ${STATUS_TEXT[c.status]}.`}</p>
      {run && stageLabel(run.set.stageK) && <p>{stageLabel(run.set.stageK)}</p>}
      {run?.unstable.get(findingId)?.text && <p className="study-run-warning">{run.unstable.get(findingId)!.text}</p>}
    </div>}
    {comparison && <div className="study-run-costs"><p className="study-run-label">Elsewhere on the plan</p>{comparison.added.length ? <ul>{comparison.added.map(p => <li key={p.id}>{p.title} · {p.score === null ? 'not quantified' : `${fx(p.score / 60, 1)} person-min/day`}</li>)}</ul> : <p>No new ranked findings in the analysed days.</p>}
      {[...comparison.statuses].filter(([id,c]) => id !== findingId && c.status === 'larger').map(([id,c]) => <p key={id}>{comparison.variant.problems.find(p=>p.id===id)?.title ?? id}: {measuredDelta(c)}</p>)}
    </div>}
    {run && <details className="study-run-provenance"><summary>Comparison evidence</summary><p>Seeds: {run.set.seeds.join(', ')}. {run.set.stageK} days analysed. {run.pairing && `${run.pairing}: ${PAIRING_TEXT[run.pairing]}.`} Robustness to different assumptions has not been tested.</p><p>The heatmap and replay show the existing plan’s recorded day. The proposed drawing shows geometry; its consequences come from these comparison runs.</p></details>}
    {decision}
  </section>;
}

