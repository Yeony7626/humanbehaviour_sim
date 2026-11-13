import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Plan } from '@behavior-sim/sim-core';
import { type Focus } from '../../view/PlanView';
import { DEFAULT_LAYERS, type DesignOverlay, type FieldLayer, type Legend } from '../../view/PlanRenderer';
import { floorGroups } from '../../view/floors';
import { Timeline } from '../../replay/Timeline';
import type { RunSession } from '../session';
import { fmt } from '../../charts/format';
import { STUDY } from '../../view/theme';
import { StudyCanvas } from './StudyCanvas';
import { seatingChange } from './movePreview';
import { recordedMapReady } from '../workspace/mapEvidence';
import { hashOf } from '@behavior-sim/sim-core';

const fields = [{ value: 'flow', label: 'Movement' }, { value: 'density', label: 'Average crowding' }, { value: 'dwell', label: 'Time spent' }] as const;

/** The live results drawing. Aggregate findings and the single replay day's maps remain explicitly distinguished. */
export function ResultsDrawing(p: {
  session: RunSession; plan: Plan; overlay: DesignOverlay; floor: number; onFloor: (i: number) => void;
  focus: Focus | null; onFocus: () => void; onWhole: () => void; onFit: () => void; fitKey: number; onPick: (id: string) => void;
  partner: boolean; days: number; title: string;
  proposed?: Plan | null; moveTitle?: string; previewNote?: string; roomIds?: string[]; letter?: string; tested?: boolean;
}) {
  const [heat, setHeat] = useState(true), [marks, setMarks] = useState(true), [replay, setReplay] = useState(false), [study, setStudy] = useState(true);
  const [field, setField] = useState<FieldLayer>('flow');
  const [legend, setLegend] = useState<Legend>({ field: 'none' });
  useEffect(() => { if (p.focus) setStudy(true); }, [p.focus?.key]);
  // Canvas renders can report an equivalent legend. Do not schedule a new canvas paint from that report.
  const readLegend = useCallback((next: Legend) => setLegend(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next), []);
  const floors = floorGroups(p.plan), floor = floors[p.floor] ?? floors[0];
  const ready = recordedMapReady(p.session) && !p.partner && hashOf(p.plan) === hashOf(p.session.plan);
  const layers = useMemo(() => ({ ...DEFAULT_LAYERS, field: ready && heat ? field : 'none' as const, actors: ready && replay,
    headings: false, queues: false, livePairs: false, trails: false, excludeDesks: false }), [ready, heat, field, replay]);
  const overlay = useMemo(() => marks ? { ...p.overlay, annotation: STUDY.edit, findings: p.overlay.findings.map(f => ({ ...f, pinText: String(f.rank) })) }
    : { ...p.overlay, q: null, findings: [], selected: null, diagnosis: null, labelRooms: [] }, [marks, p.overlay]);
  if (!floor) return <p>No floor geometry is available.</p>;
  const seed = p.session.resolved.run.seed;
  const sc = legend.scale;
  return <section className="results-drawing" aria-label="Drawing and simulation evidence">
    <div className="results-toolbar">
      <div className="results-layers">
        <label><input type="checkbox" checked={marks} onChange={e => setMarks(e.target.checked)} />Design move</label>
        <label><input type="checkbox" checked={heat} disabled={!ready} onChange={e => setHeat(e.target.checked)} />Heatmap</label>
        <select aria-label="Heatmap quantity" value={field} disabled={!ready} onChange={e => { setField(e.target.value as FieldLayer); setHeat(true); }}>{fields.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select>
        <label><input type="checkbox" checked={replay} disabled={!ready} onChange={e => setReplay(e.target.checked)} />Replay people</label>
      </div>
      <div className="results-framing" role="group" aria-label="Drawing extent">
        <button aria-pressed={study} disabled={!p.overlay.selected} onClick={() => setStudy(true)}>Study area</button>
        <button aria-pressed={!study} onClick={() => setStudy(false)}>Whole floor</button>
      </div>
    </div>
    <p className="results-provenance">{p.days ? `Findings: ${p.days} simulated day${p.days === 1 ? '' : 's'}` : 'Findings: plan geometry'} · {p.partner ? 'Partner geometry only; its replay is not loaded here.' : ready ? `Heatmaps and replay: recorded day, seed ${seed}.` : `Preparing the recorded day: ${Math.round(100 * (p.session.state.t_s || 0) / (p.session.resolved.run.duration_s || 43200))}%. Heatmaps and replay become available when it finishes.`} {p.proposed && (p.tested ? 'Selected option: measured consequences beside the drawings; overlays still show the existing plan only.' : 'Selected option: effects remain untested until comparison results arrive.')}</p>
    {floors.length > 1 && <div className="results-floor"><label>Floor <select aria-label="Results floor" value={p.floor} onChange={e => p.onFloor(Number(e.target.value))}>{floors.map((f, i) => <option key={f.name + i} value={i}>{f.name}</option>)}</select></label></div>}
    <div className={`study-panels${p.proposed ? '' : ' original-only'}`}>
      <figure><figcaption><span className="study-letter">A</span><div><strong>Existing arrangement</strong><small>{p.title} · {floor.name}</small></div></figcaption>
        <StudyCanvas plan={p.plan} base={p.plan} proposed={p.proposed} session={p.partner ? undefined : p.session} levels={floor.members} roomIds={p.roomIds ?? []} study={study} marks={marks} layers={layers} overlay={overlay} onLegend={readLegend} label="Existing arrangement with recorded simulation evidence" />
        <p className="study-caption">{ready ? `Recorded day · seed ${seed}` : 'Existing geometry · simulation evidence preparing'}</p>
      </figure>
      {p.proposed && <figure><figcaption><span className="study-letter proposal">{p.letter ?? 'B'}</span><div><strong>{p.moveTitle ?? 'Proposed arrangement'}</strong><small>{p.proposed ? seatingChange(p.plan, p.proposed) : p.previewNote}</small></div></figcaption>
        {p.proposed ? <StudyCanvas plan={p.proposed} base={p.plan} proposed={p.proposed} levels={floor.members} roomIds={p.roomIds ?? []} study={study} marks={marks} layers={{ ...DEFAULT_LAYERS, field:'none', actors:false, queues:false, livePairs:false, headings:false, labels:false }} overlay={overlay} label={`Proposed geometry · ${p.previewNote ?? 'not yet simulated'}`} /> : <div className="study-preview-empty"><p>{p.previewNote ?? 'Choose a design move to see its geometry here.'}</p></div>}
        <p className="study-caption proposal">{p.previewNote ?? 'Proposed geometry · not yet simulated'} · geometry shown; heatmap and replay remain on A</p>
      </figure>}
    </div>
    <div className="results-legend" aria-live="polite">
      {marks && p.proposed && <span><i className="study-edit-key" /> Proposed edits · dashed = removed; solid = added</span>}
      {heat && ready && sc && <span className="results-heatkey">0 <i style={{ background: `linear-gradient(90deg, ${sc.ramp.join(',')})` }} /> ≥ {fmt(sc.max)} {sc.unit} · whole recorded day</span>}
      {replay && ready && <span>People follow the recorded clock; colours distinguish their activity.</span>}
      {heat && ready && <details><summary>Heatmap definition</summary><p>{sc?.note || 'No measured values for this layer yet.'} {field === 'dwell' && 'Includes time at people’s own desks.'} This map shows one day; the findings may summarize several days.</p></details>}
    </div>
    {replay && ready && <div className="results-replay"><Timeline compact replay={p.session.replay} start_s={p.session.resolved.scenario.window.start_s} duration_s={p.session.resolved.run.duration_s!} snapshots={[]} /></div>}
    {!replay && <div className="study-replay-invite"><button disabled={!ready} onClick={() => setReplay(true)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5 13 8 4 13.5Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>Play recorded day</button><span>{ready ? 'Inspect how people move through the existing arrangement.' : 'Available when the recorded simulation finishes.'}</span></div>}
  </section>;
}
