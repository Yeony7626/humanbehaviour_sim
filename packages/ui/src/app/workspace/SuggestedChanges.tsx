import { useEffect, useMemo, useRef, useState } from 'react';
import { canonicalJson, configHash, hashOf, resolveConfig, type Plan, type SpaceRef, type TrajectoryStore } from '@behavior-sim/sim-core';
import type { Diagnosis, Move, Problem } from '../diagnosis/derive';
import { layoutNotDrawnOf } from '../diagnosis/derive';
import { StudyCanvas } from '../diagnosis/StudyCanvas';
import { ComparisonControl } from '../diagnosis/ComparisonControl';
import { type StudyComparisons } from '../diagnosis/studyComparison';
import { seatingChange } from '../diagnosis/movePreview';
import { DEFAULT_LAYERS } from '../../view/PlanRenderer';
import { floorGroups, floorNameOf } from '../../view/floors';
import { suggestedChanges } from './suggestionOptions';
import { geometryReceipt } from './geometryReceipt';
import './suggested-changes.css';

export interface SuggestedChangesProps {
  plan: Plan; rawPlan: unknown; diagnosis: Diagnosis; comparisons: StudyComparisons | null;
  previewStore?: TrajectoryStore; selectedFinding?: string | null; onSelectFinding?: (id: string) => void;
  onEditor: (problem?: Problem, move?: Move) => void; onResults: () => void; onReport?: () => void;
  onSuggestLayouts?: (space: SpaceRef) => void;
}
const LAYERS = { ...DEFAULT_LAYERS, field: 'none' as const, actors: false, queues: false, livePairs: false, headings: false, targets: false };
const OVERLAY = { q: null, model: null, findings: [], selected: null, amenityTag: '', encKinds: 'pc' as const };
const plain = (text: string) => text.replace(/\*\*/g, '');
type Selection = { scope: string; finding: string; option: string | null };
// Navigation can unmount this page; an ongoing study keeps its preview selection in this session.
const selections = new WeakMap<StudyComparisons, Selection>();

/** Suggestions are independent of the manual draft; selecting a card does not change the source or saved edits. */
export function SuggestedChanges(p: SuggestedChangesProps) {
  const originalChoice = useRef<HTMLButtonElement>(null);
  const [, refresh] = useState(0);
  useEffect(() => p.comparisons?.onChange(() => refresh(n => n + 1)), [p.comparisons]);
  useEffect(() => p.comparisons?.base.onChange(() => refresh(n => n + 1)), [p.comparisons]);
  const planHash = useMemo(() => hashOf(p.plan), [p.plan]);
  const scope = `${planHash}:${p.diagnosis.header?.config_hash ?? ''}`;
  const [selection, setSelection] = useState<Selection | null>(() => p.comparisons ? selections.get(p.comparisons) ?? null : null);
  useEffect(() => { if (p.comparisons && selection?.scope === scope) selections.set(p.comparisons, selection); }, [p.comparisons, selection, scope]);
  const [view, setView] = useState<'original' | 'proposal'>('proposal');
  const [focus, setFocus] = useState(true);
  const diagnosisMatches = !p.diagnosis.header || p.diagnosis.header.plan_hash === planHash;
  const problems = diagnosisMatches ? p.diagnosis.problems : [];
  const selectedId = selection?.scope === scope ? selection.finding : p.selectedFinding;
  const problem = problems.find(problem => problem.id === selectedId) ?? problems[0];
  const candidates = useMemo(() => problem ? suggestedChanges(p.plan, p.rawPlan, problem, p.previewStore) : [], [p.plan, p.rawPlan, problem, p.previewStore]);
  const chosen = selection?.scope === scope && selection.finding === problem?.id ? candidates.find(c => c.key === selection.option) : undefined;
  const controller = p.comparisons && p.comparisons.base.plan && hashOf(p.comparisons.base.plan) === planHash
    && canonicalJson(p.comparisons.base.rawPlan) === canonicalJson(p.rawPlan)
    && (!p.diagnosis.header || p.diagnosis.header.config_hash === configHash(resolveConfig(p.comparisons.base.config))) ? p.comparisons : null;
  const run = controller?.get(chosen?.preview.plan), comparison = controller?.compare(run) ?? null;
  const roomIds = problem?.rooms.map(room => room.id) ?? [];
  const levels = floorGroups(p.plan).find(group => group.members.includes(problem?.level ?? ''))?.members ?? [p.plan.levels[0]?.id].filter(Boolean);
  const preview = chosen?.preview.plan ?? p.plan;
  const layouts = problem ? [...problem.moves, ...layoutNotDrawnOf(p.plan, problem).map(item => item.move)].filter(move => move.action?.kind === 'suggest-layouts') : [];
  const layoutSpaces = layouts.flatMap(move => move.action?.kind === 'suggest-layouts' ? [move.action.space] : []).filter((space, i, all) => all.findIndex(other => other.id === space.id && other.kind === space.kind) === i);
  const choose = (option: string | null) => { if (problem) setSelection({ scope, finding: problem.id, option }); setView('proposal'); };
  return <section className="suggested-changes">
    <header className="suggested-head"><div><h1>Try a simpler adjustment.</h1><p>Choose an option. See exactly what changes. Then compare the result.</p></div><button onClick={p.onResults}>Back to results</button></header>
    {problem && <div className="suggested-context"><label>Finding <select value={problem.id} onChange={event => { setSelection({scope, finding: event.target.value, option: null}); setView('proposal'); p.onSelectFinding?.(event.target.value); }}>{problems.map(item => <option key={item.id} value={item.id}>{item.rank} · {item.title}</option>)}</select></label><span>{floorNameOf(p.plan, problem.level)} · {problem.rooms.map(room => p.plan.rooms.find(r => r.id === room.id)?.label ?? room.id).join(', ') || problem.tag}</span></div>}
    <div className="suggested-layout">
      <section className="suggested-options" aria-label="Suggested adjustments"><h2>Choose an adjustment</h2><p>{problem ? plain(problem.why) : 'No finding with a suggested adjustment is available for this plan yet.'}</p>
        <div className="suggested-cards"><button ref={originalChoice} className={!chosen ? 'chosen' : ''} aria-pressed={!chosen} onClick={() => choose(null)}><strong>Keep the original</strong><span>No changes to the drawn plan.</span></button>
          {candidates.map(candidate => <button key={candidate.key} className={chosen?.key === candidate.key ? 'chosen' : ''} aria-pressed={chosen?.key === candidate.key} onClick={() => choose(candidate.key)}><strong>{candidate.move.title}</strong><span>{seatingChange(p.plan, candidate.preview.plan)}</span><small>Preview geometry · effect not established</small></button>)}
        </div>
        {!candidates.length && <p className="suggested-notice">{problem ? 'No ready-to-test geometry is available for this finding. Use the layout generator or draw a specific adjustment.' : 'Run the plan to find movement issues, or open the manual editor.'}</p>}
        {layoutSpaces.length > 0 && p.onSuggestLayouts && <div className="suggested-layout-links"><h3>Explore furniture layouts</h3>{layoutSpaces.map(space => <button key={`${space.kind}-${space.id}`} onClick={() => p.onSuggestLayouts?.(space)}>Suggest layouts · {p.plan.rooms.find(room => room.id === space.id)?.label ?? space.id}</button>)}<p>Generated options are previewed and tested before you choose one.</p></div>}
      </section>
      <section className="suggested-plan" aria-label="Exact geometry preview"><div className="suggested-toolbar"><strong>{problem?.tag ?? p.plan.name ?? p.plan.id}</strong><button onClick={() => setFocus(value => !value)}>{focus ? 'Show whole floor' : 'Focus on selected area'}</button></div>
        <div className="suggested-switch" role="group" aria-label="Drawing version"><button aria-pressed={view === 'original'} onClick={() => setView('original')}>Original</button><button aria-pressed={view === 'proposal'} onClick={() => setView('proposal')}>{chosen ? 'Proposed' : 'No change yet'}</button></div>
        <div className="suggested-drawing"><StudyCanvas plan={view === 'original' ? p.plan : preview} base={p.plan} proposed={preview} levels={levels} roomIds={roomIds} study={focus} marks={!!chosen} layers={LAYERS} overlay={OVERLAY} label={`${view === 'original' ? 'Original' : chosen ? 'Proposed' : 'Original'} plan · ${chosen?.move.title ?? 'no change'} · ${problem?.tag ?? p.plan.id}`} /></div>
        <p className="suggested-drawing-foot">Same framing and scale. Rust marks changed geometry; dashed marks show removed geometry.</p>
        {chosen && <div className="suggested-receipt"><div><strong>{chosen.move.title}</strong><p>{seatingChange(p.plan, preview)}</p><details><summary>Exact geometry changes</summary><p>Coordinates in source XY metres; dimensions rounded to 0.001 m.</p><ul>{geometryReceipt(p.plan, preview).map((line, i) => <li key={i}>{line}</li>)}</ul></details></div><button onClick={() => { choose(null); originalChoice.current?.focus(); }}>Undo preview</button></div>}
      </section>
      <section className="suggested-outcome" aria-label="Test original against option"><h2>{chosen ? 'Preview first. Compare second.' : 'Your original is the starting point.'}</h2>
        <p>{chosen ? chosen.move.effect : 'Pick a validated adjustment to inspect its geometry. Keeping the original remains a valid decision.'}</p>
        {chosen && <p className="suggested-notice">Design intention only. A clearer drawing does not establish better movement.</p>}
        {controller && !controller.retained && ['loading', 'invalid', 'unavailable'].includes(controller.persistenceStatus) && <p role="status" className="suggested-notice">{controller.persistenceMessage}</p>}
        {chosen && controller && problem ? <ComparisonControl controller={controller} preview={chosen.preview} name={chosen.move.title} run={run} comparison={comparison} findingId={problem.id} roomIds={roomIds} /> : chosen ? <p>Run the original plan with the current settings first. Comparison is available only for matching plan and scenario evidence.</p> : controller && <button disabled={controller.restoreReady === false} onClick={() => controller.keepOriginal({ findingId: problem?.id, roomIds })}>Retain original for review</button>}
        {controller?.retained && <aside className="suggested-retained" aria-label="Retained decision"><h3>{controller.retained.kind === 'base' ? 'Original retained' : 'Tested option retained'}</h3><p>{controller.retained.kind === 'study' ? controller.retained.name : 'The original plan is the review decision.'}</p>{!!controller.retained.roomIds?.length && <p>Retained area: {controller.retained.roomIds.map(id => p.plan.rooms.find(room => room.id === id)?.label ?? id).join(', ')}.</p>}<p>Later previews do not replace this decision. Keeping a choice does not replace the source plan.</p><p role="status">{controller.persistenceMessage}</p>{p.onReport && <button onClick={p.onReport}>View review sheet</button>}</aside>}
        <details className="suggested-manual"><summary>Manual editing</summary><p>Open the full editor to change rooms, doors or furniture. Keep the drawing and the tested comparison distinct.</p><button onClick={() => p.onEditor(problem)}>Open manual editor</button>{chosen && <button onClick={() => p.onEditor(problem, chosen.move)}>Adjust this suggested move</button>}</details>
      </section>
    </div>
  </section>;
}
