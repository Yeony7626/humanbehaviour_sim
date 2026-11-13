import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { configHash, hashOf } from '@behavior-sim/sim-core';
import { StudyCanvas } from '../diagnosis/StudyCanvas';
import { diagnose } from '../diagnosis/derive';
import { measuredDelta } from '../diagnosis/ComparisonControl';
import { DEFAULT_LAYERS, type DesignOverlay, type Legend } from '../../view/PlanRenderer';
import { floorGroups, floorPlan } from '../../view/floors';
import { MODEL_LIMIT, drawingFacts, matchesSession, recordLines, reviewComparison, reviewModel, reviewOptions, retainedReviewOption, retainedReviewLabel, reviewWarnings, type ReviewContext } from './reviewEvidence';
import './review-sheet.css';
import { recordedMapReady } from './mapEvidence';
import { appliedScenarioLines } from './scenarioReceipt';
import { geometryReceipt } from './geometryReceipt';
import { seatingChange } from '../diagnosis/movePreview';
import { readReviewNote, saveReviewNote, reviewNoteMessage, type NoteStatus } from './reviewNote';

const layers = { ...DEFAULT_LAYERS, actors: false, headings: false, queues: false, livePairs: false, targets: true, labels: true };
const movementLayers = { ...layers, field: 'flow' as const, window: 'run' as const, trails: false, excludeDesks: false };
const overlay: DesignOverlay = { q: null, model: null, findings: [], selected: null, amenityTag: 'cafe-kitchen', encKinds: 'pc' };
const value = (n: number | null) => n === null ? 'Not quantified' : `${(n / 60).toFixed(1)} person-min/day`;
const arrow = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13m-5-5 5 5-5 5" /></svg>;
type ReviewDraft = { selection: string; note: string; provenance: boolean; floorIndex: number; includeMovement: boolean };
type SessionDraft = { id: number; current: ReviewDraft };
const reviewDrafts = new WeakMap<ReviewContext['session'], SessionDraft>();
let draftId = 0;

export function ReviewSheet(props: ReviewContext & { onClose: () => void }) {
  let draft = reviewDrafts.get(props.session);
  if (!draft) {
    draft = { id: ++draftId, current: { selection: '', note: '', provenance: true, floorIndex: 0, includeMovement: false } };
    reviewDrafts.set(props.session, draft);
  }
  return <ReviewSheetForSession key={draft.id} {...props} draft={draft} />;
}

function ReviewSheetForSession(props: ReviewContext & { onClose: () => void; draft: SessionDraft }) {
  const { session, baseSet, comparisons, whatIf, onClose } = props;
  const [, refresh] = useState(0), [preferences, setPreferences] = useState(props.draft.current);
  const { selection, note, provenance, floorIndex, includeMovement } = preferences;
  const scopedComparisons = comparisons && comparisons.base === baseSet && matchesSession(baseSet, session) ? comparisons : null;
  const restoring = scopedComparisons?.restoreReady === false;
  const storageKey = scopedComparisons?.storageKey ?? null;
  const [noteStatus, setNoteStatus] = useState<NoteStatus>('session');
  const update = (patch: Partial<ReviewDraft>) => { props.draft.current = { ...props.draft.current, ...patch }; setPreferences(props.draft.current); };
  const setSelection = (selection: string) => update({ selection }), setNote = (note: string) => { update({ note }); setNoteStatus(saveReviewNote(storageKey, note)); };
  const setProvenance = (provenance: boolean) => update({ provenance }), setFloorIndex = (floorIndex: number) => update({ floorIndex });
  const setIncludeMovement = (includeMovement: boolean) => update({ includeMovement });
  const [printImages, setPrintImages] = useState<string[]>([]), [legend, setLegend] = useState<Legend>({ field: 'none' });
  const readLegend = useCallback((next: Legend) => setLegend(old => JSON.stringify(old) === JSON.stringify(next) ? old : next), []);
  const sheet = useRef<HTMLElement>(null);
  useEffect(() => {
    if (props.draft.current.note) { setNoteStatus(saveReviewNote(storageKey, props.draft.current.note)); return; }
    const saved = readReviewNote(storageKey);
    if (saved.note) { props.draft.current = { ...props.draft.current, note: saved.note }; setPreferences(props.draft.current); }
    setNoteStatus(saved.status);
  }, [storageKey, props.draft]);
  useEffect(() => {
    const change = () => refresh(n => n + 1);
    const offs = [session.onChange(change), baseSet?.onChange(change), comparisons?.onChange(change), whatIf?.onChange(change)];
    return () => offs.forEach(off => off?.());
  }, [session, baseSet, comparisons, whatIf]);
  useEffect(() => {
    const capture = () => {
      const images = [...(sheet.current?.querySelectorAll('canvas') ?? [])].map(c => c.toDataURL('image/png'));
      flushSync(() => setPrintImages(images));
    };
    const clear = () => setPrintImages([]);
    window.addEventListener('beforeprint', capture); window.addEventListener('afterprint', clear);
    return () => { window.removeEventListener('beforeprint', capture); window.removeEventListener('afterprint', clear); };
  }, []);
  const options = reviewOptions(props), retainedOption = retainedReviewOption(props);
  const option = selection ? options.find(o => o.id === selection) ?? null : retainedOption;
  const decisionLabel = restoring ? 'Restoring the saved review decision and checking its matching evidence. Export is available when this check finishes.' : retainedReviewLabel(props);
  const browsing = !!selection && selection !== (retainedOption?.id ?? 'base');
  const sheetDecision = decisionLabel + (browsing ? ' This sheet shows a separately selected drawing for review; it does not replace the kept decision.' : '');
  const floors = floorGroups(session.plan), floor = floors[floorIndex] ?? floors[0];
  const members = floor?.members ?? [];
  const commonMembers = option ? members.filter(id => option.plan.levels.some(l => l.id === id)) : members;
  const shownBase = floorPlan(session.plan, commonMembers), shownProposed = option ? floorPlan(option.plan, commonMembers) : null;
  const movementReady = recordedMapReady(session), showMovement = includeMovement && movementReady;
  const sc = showMovement && legend.field === 'flow' ? legend.scale : undefined;
  const mapNote = showMovement ? `Movement heatmap: existing plan A only, recorded seed ${session.record!.seed}, build ${session.record!.build_hash}, whole recorded day. ${sc ? `${sc.unit}; scale 0 to ${sc.max.toLocaleString(undefined, { maximumFractionDigits: 1 })}. ${sc.note ?? ''}` : 'No measured field values reported for this floor.'} Proposed plan B remains geometry only. Diagnosis findings may aggregate multiple days. This static sheet contains no replay.`
    : 'Geometry only; no movement heatmap or replay is included.';
  const baseModel = matchesSession(baseSet, session) ? reviewModel(baseSet, session.plan) : null;
  const comparison = reviewComparison(baseModel, option);
  const diagnosis = baseModel ? diagnose({ model: baseModel, name: 'Existing arrangement' }) : null;
  const proposedModel = option?.completed ? reviewModel(option.set, option.plan) : null;
  const a = drawingFacts(session.plan), b = option ? drawingFacts(option.plan) : null;
  const title = session.plan.name ?? session.plan.id;
  const records = baseModel?.records.length ? baseModel.records : session.state.phase === 'done' && session.record?.plan.hash === hashOf(session.plan)
    && session.record.config.hash === configHash(session.resolved) && session.record.seed === session.resolved.run.seed ? [session.record] : [];
  const source = `${session.plan.source?.file ?? session.plan.id} · plan ${hashOf(session.plan)} · config ${configHash(session.resolved)}`;
  const status = restoring ? 'Restoring saved decision and evidence.' : option ? comparison ? `${comparison.n} simulated day${comparison.n === 1 ? '' : 's'} · ${option.pairing ?? 'pairing not recorded'}` : `${option.status}. No measured comparison is attached.`
    : records.length ? `${records.length} completed baseline day${records.length === 1 ? '' : 's'}. No design comparison selected.` : 'Plan only. Simulation results are pending.';
  const warnings = reviewWarnings([...session.plan.warnings, ...(option?.plan.warnings ?? []), ...records.flatMap(r => r.warnings), ...(proposedModel?.records.flatMap(r => r.warnings) ?? [])]);
  const rows = comparison ? [...comparison.statuses.values()].map(c => ({ key: c.id, title: diagnosis?.problems.find(p => p.id === c.id)?.title ?? c.id, base: value(c.base), proposed: value(c.variant), delta: measuredDelta(c), status: c.status })) : [];
  const scenario = appliedScenarioLines(session.resolved, matchesSession(baseSet, session) ? baseSet!.seeds : [session.resolved.run.seed], records.length);
  const receipt = option ? geometryReceipt(session.plan, option.plan) : [];
  const physicalCost = option ? seatingChange(session.plan, option.plan) : '';
  const decisionStorage = scopedComparisons?.persistenceMessage ?? 'No retained decision is saved for this study. Download the review summary for a separate copy.';
  const download = () => {
    if (restoring) return;
    const text = [title, sheetDecision, decisionStorage, ...scenario, `Existing arrangement${option ? ` / ${option.name}` : ''}`, `Drawing scope: ${floor?.name ?? 'No floor'} · ${commonMembers.join(', ')}. Facts and diagnosis cover all modelled floors.`, mapNote, status,
      `Drawing facts: ${a.desks} desk targets, ${a.seats} seat targets, ${a.rooms} rooms, ${a.capacity} summed room capacity (not building headcount).`,
      ...(b ? [`Option: ${b.desks} desk targets, ${b.seats} seat targets, ${b.rooms} rooms, ${b.capacity} summed room capacity.`] : []),
      ...(option ? ['Geometry and physical space costs', physicalCost, 'Exact geometry changes. Source XY coordinates in metres; dimensions rounded to 0.001 m.', ...receipt] : []),
      ...rows.map(r => `${r.title}: ${r.base} → ${r.proposed}; ${r.delta}; ${r.status}`),
      ...(!option ? diagnosis?.problems.map(p => `Existing arrangement: ${p.title} · ${value(p.score)} · ${p.seeds}`) ?? [] : []),
      ...(comparison?.added.map(p => `New finding: ${p.title} · ${value(p.score)}`) ?? []),
      'Design review note', note || 'No review note added.', MODEL_LIMIT, ...warnings.map(w => `${w.code}: ${w.count} occurrence${w.count === 1 ? '' : 's'}. Example: ${w.example}`),
      ...(provenance ? ['Evidence', source, ...recordLines(records), ...recordLines(proposedModel?.records ?? [])] : [])].join('\n\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `${session.plan.id}-review.txt`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const drawings = [{ plan: shownBase, name: 'Existing arrangement', letter: 'A', facts: a }, ...(option && b && shownProposed ? [{ plan: shownProposed, name: option.name, letter: 'B', facts: b }] : [])];
  return <main className="review-workspace">
    <header className="review-intro"><div><h1>Share a decision, with its evidence attached.</h1><p>A drawing-led sheet for design review, with measured consequences and a clear record of uncertainty.</p></div><button onClick={onClose}>Back to workspace {arrow}</button></header>
    <div className="review-layout"><article className="review-paper" ref={sheet} aria-label="Printable design review sheet">
      <header className="review-paper-heading"><div><h2>{title}</h2><p>Existing arrangement{option && ` / ${option.name}`} · drawing: {floor?.name}</p></div><p>Design review<br />A3 landscape<br />{status}</p></header>
      <p className="review-retained-decision" role="status">{sheetDecision}</p>
      <section className="review-scenario" aria-label="Applied scenario"><h3>Applied scenario and observation window</h3>{scenario.map(line => <p key={line}>{line}</p>)}</section>
      <div className={`review-drawings${option ? ' paired' : ''}`}>{drawings.map((d, i) => <figure key={d.letter}>
        <figcaption><span className="review-letter">{d.letter}</span><div><h3>{d.name}</h3><p>{floor?.name} · {d.facts.desks} desk targets across all modelled floors</p></div></figcaption>
        {commonMembers.length ? <StudyCanvas plan={d.plan} base={shownBase} proposed={shownProposed} session={i === 0 && showMovement ? session : undefined} levels={commonMembers} roomIds={[...(scopedComparisons?.retained?.roomIds ?? [])]} study={false} marks={!!option} layers={i === 0 && showMovement ? movementLayers : layers} overlay={overlay} onLegend={i === 0 ? readLegend : undefined} label={`${d.name}: ${i === 0 && showMovement ? `movement heatmap · seed ${session.record!.seed}` : 'exact plan geometry'} · ${floor?.name}`} /> : <p>The selected floor is not shared by this drawing pair.</p>}
        {printImages[i] && <img className="review-print-drawing" src={printImages[i]} alt={`${d.name}: ${i === 0 && showMovement ? `recorded movement, seed ${session.record!.seed}` : 'exact plan geometry'}`} />}
      </figure>)}</div>
      {showMovement && sc && <div className="review-map-legend"><strong>A · Movement · seed {session.record!.seed}</strong><span>0 <i style={{ background: `linear-gradient(90deg, ${sc.ramp.join(',')})` }} /> ≥ {sc.max.toLocaleString(undefined, { maximumFractionDigits: 1 })}</span><span>{sc.unit}</span></div>}
      <p className="review-drawing-key">Source geometry · {floor?.name} ({commonMembers.join(', ')}). Dashed rust marks show removed geometry. {mapNote} Facts and diagnosis below cover all modelled floors.</p>
      <section className="review-evidence"><h3>{comparison ? 'Measured consequences of the selected drawing.' : 'A drawing can be reviewed before results are ready.'}</h3><p role="status">{status}</p>
        {comparison && <p>Paired differences use 95% confidence intervals. A single day gives direction only; “within noise” does not establish a benefit.</p>}
        <div className="review-table-scroll"><table><caption>Geometry and capacity trade-offs · all modelled floors</caption><thead><tr><th>Drawing fact</th><th>Existing</th>{b && <th>Proposed</th>}{b && <th>Change</th>}</tr></thead><tbody>
          {([['Rooms', a.rooms, b?.rooms], ['Room area (m²)', a.area, b?.area], ['Desk targets', a.desks, b?.desks], ['Seat targets', a.seats, b?.seats], ['Summed room capacity', a.capacity, b?.capacity], ['Furniture / obstacles', a.obstacles, b?.obstacles]] as const).map(([label, before, after]) => <tr key={label}><th>{label}</th><td>{Number(before.toFixed(1))}</td>{b && <td>{Number(after!.toFixed(1))}</td>}{b && <td>{after! - before > 0 ? '+' : ''}{Number((after! - before).toFixed(1))}</td>}</tr>)}
        </tbody></table></div><p className="review-small">Targets are modelled destinations and may be generated from programme assumptions. They do not verify physical workstation provision. Summed room capacity is not the number of people in the building.</p>
        {option && <section className="review-geometry"><h3>Exact geometry changes</h3><p>{physicalCost}</p><p>Coordinates in source XY metres; dimensions rounded to 0.001 m.</p><ul>{receipt.map((line, i) => <li key={i}>{line}</li>)}</ul></section>}
        {!!rows.length && <div className="review-table-scroll"><table><caption>Diagnosis comparison · modelled person-minutes per day</caption><thead><tr><th>Finding</th><th>Existing</th><th>Proposed</th><th>Paired change / interpretation</th></tr></thead><tbody>{rows.map(r => <tr key={r.key}><th>{r.title}</th><td>{r.base}</td><td>{r.proposed}</td><td>{r.delta}<br />{r.status}</td></tr>)}</tbody></table></div>}
        {!option && !!diagnosis?.problems.length && <div className="review-table-scroll"><table><caption>Existing arrangement · diagnosis across all modelled floors</caption><thead><tr><th>Finding</th><th>Consequence</th><th>Evidence</th></tr></thead><tbody>{diagnosis.problems.map(p => <tr key={p.id}><th>{p.title}</th><td>{value(p.score)}</td><td>{p.seeds}</td></tr>)}</tbody></table></div>}
        {comparison?.added.map(p => <p key={p.id}><strong>New finding: {p.title}.</strong> {value(p.score)}</p>)}
        {comparison && !rows.length && !comparison.added.length && <p>No diagnosis findings were flagged in this comparison. This is not evidence that the plan has no limitations.</p>}
      </section>
      <section className="review-note"><h3>Design review note</h3><p>{note || 'No review note added.'}</p><p>{decisionStorage}</p></section>
      <footer className="review-evidence-footer">{provenance && <details open><summary>Evidence and run provenance</summary><p>{source}</p>{[...recordLines(records), ...recordLines(proposedModel?.records ?? [])].map((line, i) => <p key={i}>{line}</p>)}{!records.length && <p>No completed run record is attached.</p>}</details>}<p className="review-model-limit">{MODEL_LIMIT}</p>{warnings.map(w => <div key={w.code}><p>{w.code} · {w.count} occurrence{w.count === 1 ? '' : 's'}. Example: {w.example}</p><details className="review-warning-details"><summary>Show warning details</summary>{w.details.map((text, i) => <p key={i}>{text}</p>)}</details></div>)}</footer>
    </article><aside className="review-controls"><h2>Prepare the review sheet.</h2><label>Drawing pair<select value={option?.id ?? 'base'} onChange={e => setSelection(e.target.value)}><option value="base">Existing arrangement only</option>{options.map(o => <option key={o.id} value={o.id}>Existing / {o.name}</option>)}</select></label>{browsing && <button onClick={() => setSelection('')}>Return to kept decision</button>}<p>{decisionLabel}</p><label>Drawing floor<select value={floors.indexOf(floor)} onChange={e => setFloorIndex(Number(e.target.value))}>{floors.map((f, i) => <option key={f.name} value={i}>{f.name}</option>)}</select></label><label className="review-check"><input type="checkbox" checked={showMovement} disabled={!movementReady} onChange={e => setIncludeMovement(e.target.checked)} />Include existing-plan movement heatmap</label>{!movementReady && <p>A completed matching run is needed for the existing-plan movement map.</p>}<label>Design review note<textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Record the decision and what still needs checking." rows={7} /></label><p role="status">{reviewNoteMessage(noteStatus)}</p><p role="status">{decisionStorage}</p><label className="review-check"><input type="checkbox" checked={provenance} onChange={e => setProvenance(e.target.checked)} />Include full run provenance</label><button className="review-print" disabled={restoring} onClick={() => { if (!restoring) window.print(); }}>Print / save PDF {arrow}</button><button disabled={restoring} onClick={download}>Download review summary {arrow}</button><p>Print uses the current drawing pair, floor and note. Model limitations stay visible in every export.</p><div className="review-guidance"><h3>One question, one drawing pair.</h3><p>Keep the existing arrangement visible. Read any measured benefit alongside its geometry and capacity costs.</p></div></aside></div>
  </main>;
}
