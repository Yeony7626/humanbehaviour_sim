import { useMemo, useRef, useState } from 'react';
import type { OpenedPlan } from '../../import/OpenPlan';
import { StudyCanvas } from '../diagnosis/StudyCanvas';
import { DEFAULT_LAYERS, type DesignOverlay } from '../../view/PlanRenderer';
import { floorGroups, floorPlan } from '../../view/floors';
import { intakeDrawing, suggestPlanDetail, type PlanDetail } from './planDetail';
import './plan-intake-review.css';

export interface PlanIntakeReviewProps {
  opened: OpenedPlan;
  onConfirm: (stage: PlanDetail) => void | Promise<void>;
  onBack: () => void;
}
const CHOICES: { id: PlanDetail; title: string; note: string }[] = [
  { id: 'low', title: 'Programme diagram', note: 'Areas and relationships, before resolved room geometry.' },
  { id: 'mid', title: 'Unfurnished plan', note: 'Room outlines, doors and circulation.' },
  { id: 'high', title: 'Furnished plan', note: 'Furniture, desks or seats are explicitly drawn.' },
];
const LAYERS = { ...DEFAULT_LAYERS, actors: false, queues: false, livePairs: false, headings: false };
const OVERLAY: DesignOverlay = { q: null, model: null, findings: [], selected: null, amenityTag: '', encKinds: 'pc' };

export function PlanIntakeReview(props: PlanIntakeReviewProps) {
  // A different supplied file gets its own confirmation, even when this component stays mounted.
  return <IntakeReview key={`${props.opened.hash}|${props.opened.file}`} {...props} />;
}

function IntakeReview({ opened, onConfirm, onBack }: PlanIntakeReviewProps) {
  const suggestion = useMemo(() => suggestPlanDetail(opened), [opened]);
  const source = useMemo(() => intakeDrawing(opened), [opened]);
  const groups = useMemo(() => floorGroups(source), [source]);
  const [selected, setSelected] = useState<PlanDetail>(suggestion.stage);
  const [floor, setFloor] = useState(groups[0]?.name ?? '');
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const submitting = useRef(false);
  const group = groups.find(g => g.name === floor) ?? groups[0];
  const drawing = useMemo(() => floorPlan(source, group?.members ?? []), [source, group]);
  const confirm = async () => {
    if (submitting.current || suggestion.topologyIncomplete) return;
    submitting.current = true; setPending(true); setError('');
    try { await onConfirm(selected); }
    catch (e) { setError(e instanceof Error ? e.message : 'The plan could not open. Try again or return to import review.'); }
    finally { submitting.current = false; setPending(false); }
  };
  return <main className="plan-intake-review">
    <header className="intake-review-heading"><div><h1>Confirm the detail in your plan.</h1><p>We have inspected the supplied geometry and stated objects. Check the suggested view before analysis starts.</p></div><button className="intake-back" disabled={pending} onClick={onBack}>Back to import review</button></header>
    <div className="intake-review-layout"><section className="intake-review-source" aria-label="Supplied plan preview">
      <div className="intake-review-file"><div><h2>{opened.file}</h2><p>Source geometry · no simulation results yet</p></div>{groups.length > 1 && <label>Floor <select value={group?.name} disabled={pending} onChange={e => setFloor(e.target.value)}>{groups.map(g => <option key={g.name}>{g.name}</option>)}</select></label>}</div>
      <div className="intake-review-drawing">{drawing.rooms.length && group ? <StudyCanvas plan={drawing} base={drawing} levels={group.members} roomIds={[]} study={false} marks={false} layers={LAYERS} overlay={OVERLAY} label={`Source plan preview · ${group.name}`} /> : <div className="intake-review-no-geometry"><h2>Programme information is available.</h2><p>No source room outlines are available to preview. Add geometry and connections before movement analysis.</p></div>}</div>
      <p className="intake-review-foot">The preview retains the source outlines and objects. Automatically generated destinations and layout kits are omitted from this drawing.</p>
    </section><aside className="intake-review-decision">
      <h2>This looks like a {suggestion.stage}-detail plan.</h2>
      <ul className="intake-review-reasons">{suggestion.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
      <fieldset disabled={pending}><legend>Is that the right level of detail?</legend>{CHOICES.map(choice => <label className="intake-detail-choice" key={choice.id}><input type="radio" name="plan-detail" value={choice.id} checked={selected === choice.id} onChange={() => setSelected(choice.id)} /><span><strong>{choice.id === 'low' ? 'Low' : choice.id === 'mid' ? 'Mid' : 'High'} · {choice.title}{suggestion.stage === choice.id && <small>Suggested</small>}</strong><span>{choice.note}</span></span></label>)}</fieldset>
      {selected !== suggestion.stage && <p className="intake-review-override" role="status">You selected {selected} detail. This changes the starting view; the source inputs and missing-data limitations stay the same.</p>}
      {selected === 'high' && suggestion.counts.furniture + suggestion.counts.drawnPlaces === 0 && <p className="intake-review-limit">No source furniture was identified. Choosing high detail will not create furniture or validate its placement.</p>}
      <div className="intake-review-limits">{suggestion.limitations.map(limit => <p key={limit}>{limit}</p>)}</div>
      {suggestion.readinessIssues.length > 0 && <div className="intake-review-error"><h2>Complete the plan first</h2><ul>{suggestion.readinessIssues.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
      {error && <p className="intake-review-error" role="alert">{error}</p>}
      <button className="intake-confirm" disabled={pending || suggestion.topologyIncomplete} onClick={() => void confirm()}>{pending ? 'Opening your plan…' : 'Confirm & analyse'}</button>
      <p className="intake-review-next">{suggestion.topologyIncomplete ? 'Geometry and connection review comes before movement analysis.' : 'Analysis starts only after confirmation, using the reviewed plan and scenario.'}</p>
    </aside></div>
    {opened.warnings.length > 0 && <details className="intake-review-warnings"><summary>Import notes to keep with this plan ({opened.warnings.length})</summary><ul>{opened.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></details>}
  </main>;
}
