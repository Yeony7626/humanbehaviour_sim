import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { PROGRAMME_TAGS, polygonArea, hashOf, type Plan } from '@behavior-sim/sim-core';
import type { RunSession } from '../session';
import type { SeedSet } from '../design/seedSet';
import type { WhatIfCtl } from '../../whatif/run';
import { useWhatIf } from '../../whatif/WhatIf';
import { Tier2Panel } from '../../whatif/planTools';
import { StudyCanvas } from '../diagnosis/StudyCanvas';
import { DEFAULT_LAYERS, type DesignOverlay, type Legend } from '../../view/PlanRenderer';
import { Timeline } from '../../replay/Timeline';
import { recordedMapReady } from './mapEvidence';
import { floorGroups, floorPlan } from '../../view/floors';
import { matchingBaseSet, programmeAreas, programmeGroup, roomDrawing, roomEdges } from './detailGeometry';
import './detail-workspace.css';

export type DetailStage = 'low' | 'mid' | 'high';
export interface DetailWorkspaceProps {
  stage: DetailStage; onStage: (stage: DetailStage) => void; session: RunSession;
  ctl: WhatIfCtl | null; baseSet: SeedSet | null; onEditor: () => void; onResults: () => void;
}
const STAGES = [
  { id: 'low', title: 'Programme diagram', note: 'Areas & adjacencies', heading: 'Arrange the programme before drawing the walls.', intro: 'Read the area balance and change a room’s programme. Keep the geometry behind each option explicit.' },
  { id: 'mid', title: 'Unfurnished plan', note: 'Rooms & circulation', heading: 'Test circulation before fixing the room edges.', intro: 'Move a room edge and see the area it takes from neighbouring rooms. Resolve the whole plan before comparing movement.' },
  { id: 'high', title: 'Furnished plan', note: 'Furniture & actual movement', heading: 'Work at the scale of tables, seats and people.', intro: 'Test a precise move in the furnished plan, then compare the actual circulation consequence.' },
] as const;
const LAYERS = { ...DEFAULT_LAYERS, actors: false, queues: false, livePairs: false, headings: false, targets: false };
const OVERLAY: DesignOverlay = { q: null, model: null, findings: [], selected: null, amenityTag: '', encKinds: 'pc' };
const f = (n: number) => n.toFixed(1);

/** The same nodes and area scale on A and B. Lines come only from actual room doors. */
function ProgrammeDiagram({ plan, base, proposed, levels, selected, label }: { plan: Plan; base: Plan; proposed: Plan; levels: string[]; selected?: string; label: string }) {
  const current = programmeAreas(plan, levels), a = programmeAreas(base, levels), b = programmeAreas(proposed, levels);
  const groups = current.filter(g => a.find(x => x.id === g.id)!.area > 0 || b.find(x => x.id === g.id)!.area > 0);
  const max = Math.max(1, ...a.map(g => g.area), ...b.map(g => g.area));
  const standard = !groups.some(g => g.id === 'homes' || g.id === 'retail');
  const positions: Record<string, { x: number; y: number }> = { work: { x: 155, y: 230 }, meeting: { x: 400, y: 90 }, wc: { x: 315, y: 225 }, core: { x: 130, y: 65 }, social: { x: 440, y: 290 }, support: { x: 325, y: 370 }, circulation: { x: 270, y: 75 } };
  const cols = 3, rows = Math.ceil(groups.length / cols);
  const at = new Map<string, { x: number; y: number }>(groups.map((g, i) => [g.id, standard ? positions[g.id] : { x: 140 + (i % cols) * 280, y: 140 + Math.floor(i / cols) * 280 }]));
  const edges = new Set<string>();
  for (const door of plan.doors.filter(d => levels.includes(d.level))) {
    const rooms = door.rooms.map(id => plan.rooms.find(r => r.id === id)).filter(r => r !== undefined);
    if (rooms.length !== 2) continue;
    const pair = rooms.map(r => programmeGroup(r.tag)).sort();
    if (pair[0] !== pair[1] && at.has(pair[0]) && at.has(pair[1])) edges.add(pair.join('|'));
  }
  return <svg viewBox={standard ? '0 0 560 440' : `0 0 ${cols * 280} ${rows * 280}`} role="img" aria-label={label}>
    <g stroke="#a9b9b1" strokeWidth="1.5">{[...edges].map(edge => { const [x, y] = edge.split('|').map(id => at.get(id)!); return <line key={edge} x1={x.x} y1={x.y} x2={y.x} y2={y.y} />; })}</g>
    {groups.map(g => { const p = at.get(g.id)!, active = g.id === selected; return <g key={g.id}>
      <circle cx={p.x} cy={p.y} r={(standard ? 85 : 110) * Math.sqrt(g.area / max)} fill={active ? '#fcf1ea' : '#f0f4f1'} stroke={active ? '#b84424' : '#8fa69b'} strokeWidth="1.5" />
      <text x={p.x} y={p.y - 3} textAnchor="middle" className="detail-bubble-name">{g.label}</text>
      <text x={p.x} y={p.y + 22} textAnchor="middle" className="detail-bubble-area">{f(g.area)} m²</text>
    </g>; })}
  </svg>;
}

export function DetailWorkspace({ stage, onStage, session, ctl, baseSet, onEditor, onResults }: DetailWorkspaceProps) {
  useWhatIf(ctl);
  const [, tick] = useState(0);
  useEffect(() => session.onChange(() => tick(n => n + 1)), [session]);
  useEffect(() => baseSet?.onChange(() => tick(n => n + 1)), [baseSet]);
  const base = ctl?.base ?? session.plan, proposed = ctl?.shown ?? base;
  const [floor, setFloor] = useState(''), [roomId, setRoomId] = useState('');
  const [edge, setEdge] = useState(0), [offset, setOffset] = useState('0.25');
  const [elementId, setElementId] = useState(''), [dx, setDx] = useState('0.25'), [dy, setDy] = useState('0');
  const [message, setMessage] = useState('');
  const [heat, setHeat] = useState(false), [replay, setReplay] = useState(false);
  const [legend, setLegend] = useState<Legend>({ field: 'none' });
  const readLegend = useCallback((next: Legend) => setLegend(old => JSON.stringify(old) === JSON.stringify(next) ? old : next), []);
  const recorded = !!base && recordedMapReady(session) && hashOf(base) === hashOf(session.plan);
  const recordedLayers = useMemo(() => ({ ...LAYERS, field: recorded && heat ? 'flow' as const : 'none' as const, actors: recorded && replay }), [recorded, heat, replay]);
  const groups = useMemo(() => base ? floorGroups(base) : [], [base]);
  const selectedFloor = groups.find(g => g.name === floor) ?? groups[0];
  const levels = selectedFloor?.members ?? [];
  const baseFloor = useMemo(() => base && floorPlan(base, levels), [base, levels.join('|')]);
  const proposedFloor = useMemo(() => proposed && floorPlan(proposed, levels), [proposed, levels.join('|')]);
  const drawingA = useMemo(() => baseFloor && (stage === 'mid' ? roomDrawing(baseFloor) : baseFloor), [baseFloor, stage]);
  const drawingB = useMemo(() => proposedFloor && (stage === 'mid' ? roomDrawing(proposedFloor) : proposedFloor), [proposedFloor, stage]);
  if (!base || !proposed || !baseFloor || !proposedFloor || !drawingA || !drawingB) return <section className="detail-workspace"><h1>Open a plan to begin a detail study.</h1><button onClick={onEditor}>Open plan editor</button></section>;
  const rooms = proposedFloor.rooms.filter(r => levels.includes(r.level));
  const room = rooms.find(r => r.id === roomId) ?? rooms.find(r => r.id === ctl?.selectedRoom) ?? rooms.find(r => r.tag === 'corridor') ?? rooms[0];
  const elements = proposed.obstacles.filter(o => levels.includes(o.level));
  const element = elements.find(o => o.id === elementId) ?? elements[0];
  const edges = room ? roomEdges(room) : [], selectedEdge = edges[edge] ?? edges[0];
  const errors = ctl?.ev.errors ?? [], valid = !!ctl?.ev.applied && errors.length === 0;
  const matched = !!ctl && matchingBaseSet(ctl, baseSet) && !!baseSet && baseSet.stageK > 0;
  const seedContext = matched && baseSet ? { seeds: baseSet.seeds, quick_seed: baseSet.seeds[0] } : null;
  const cachedRun = valid ? ctl?.tier2Run() : null;
  const runMatches = !!cachedRun && !!seedContext && cachedRun.quick_seed === seedContext.quick_seed && cachedRun.seeds.length === seedContext.seeds.length && cachedRun.seeds.every((seed, i) => seed === seedContext.seeds[i]);
  const run = runMatches ? cachedRun : null;
  const stageInfo = STAGES.find(s => s.id === stage)!;
  const areaA = programmeAreas(baseFloor, levels), areaB = programmeAreas(proposedFloor, levels);
  const rows = areaA.map((a, i) => ({ ...a, after: areaB[i].area })).filter(a => a.area > 0 || a.after > 0);
  const applyEdge = (event: FormEvent) => {
    event.preventDefault(); if (!ctl || !room || !selectedEdge || !offset.trim() || !Number.isFinite(Number(offset)) || Number(offset) === 0) return;
    ctl.edit({ op: 'move_edge', kind: 'room', id: room.id, edge: selectedEdge.index, offset_m: Number(offset) });
    setMessage('Room-edge edit applied for validation. Movement evidence must match this new geometry.');
  };
  const moveElement = (event: FormEvent) => {
    event.preventDefault(); if (!ctl || !element || !dx.trim() || !dy.trim() || !Number.isFinite(Number(dx)) || !Number.isFinite(Number(dy))) return;
    ctl.edit({ op: 'move', id: element.id, translate: [Number(dx), Number(dy)] });
    setMessage('Element move applied for validation. Run this arrangement to measure its effect.');
  };
  const evidence = errors.length ? 'Proposal invalid · drawings show the existing plan until the errors are resolved.' : run ? `Current proposal · ${run.set.isCancelled ? 'simulation stopped; retry to complete the comparison' : run.set.state.phase === 'done' ? 'simulation complete' : run.set.state.phase === 'error' ? 'simulation interrupted' : 'simulation in progress'} · ${run.seeds.length} matched seeds requested` : 'Geometry study · movement consequences have not been measured for this proposal.';
  return <div className="detail-workspace">
    <nav className="detail-stage-tabs" aria-label="Plan detail">{STAGES.map(s => <button key={s.id} aria-current={s.id === stage ? 'page' : undefined} onClick={() => onStage(s.id)}><span>{s.id === 'low' ? 'Low' : s.id === 'mid' ? 'Mid' : 'High'} detail</span><strong>{s.title}</strong><small>{s.note}</small></button>)}</nav>
    <header className="detail-intro"><div><h1>{stageInfo.heading}</h1><p>{stageInfo.intro}</p></div><p>Detail is not simulation fidelity.<br />All views retain the source model inputs.</p></header>
    <div className="detail-selection">
      <label>Floor <select value={selectedFloor?.name ?? ''} onChange={e => { setFloor(e.target.value); setRoomId(''); setEdge(0); }}>{groups.map(g => <option key={g.name}>{g.name}</option>)}</select></label>
      <label>Study room <select value={room?.id ?? ''} onChange={e => { setRoomId(e.target.value); setEdge(0); ctl?.selectRoom(e.target.value); }}>{rooms.map(r => <option value={r.id} key={r.id}>{r.label ?? r.id} · {r.tag}</option>)}</select></label>
      {room && <span>{f(Math.abs(polygonArea(room.polygon)))} m² drawn area</span>}
    </div>
    <div className="detail-layout"><section className="detail-drawings" aria-label="Existing and proposed drawings">
      <p className="detail-evidence" role="status">{evidence}</p>
      {stage === 'high' && <div className="detail-map-tools"><label><input type="checkbox" checked={heat} disabled={!recorded} onChange={e => setHeat(e.target.checked)} />Existing-plan movement heatmap</label><label><input type="checkbox" checked={replay} disabled={!recorded} onChange={e => setReplay(e.target.checked)} />Replay people</label><span>{recorded ? `A: recorded seed ${session.resolved.run.seed} · B: proposed geometry` : 'Heatmap and replay become available when the recorded day finishes.'}</span></div>}
      <div className="detail-pair">{(['A', 'B'] as const).map(side => {
        const plan = side === 'A' ? drawingA : drawingB;
        return <figure key={side}><figcaption><span className={`detail-option ${side === 'B' ? 'rust' : ''}`}>{side}</span><div><h2>{side === 'A' ? 'Existing arrangement' : errors.length ? 'Proposal needs correction' : 'Proposed arrangement'}</h2><p>{stage === 'low' ? 'Programme areas aggregated from the actual rooms' : stage === 'mid' ? 'Room edges and doors · elements hidden in this drawing' : 'Actual room geometry, elements and drawn places'}</p></div></figcaption>
          <div className="detail-drawing">{stage === 'low' ? <ProgrammeDiagram plan={side === 'A' ? baseFloor : proposedFloor} base={baseFloor} proposed={proposedFloor} levels={levels} selected={room && programmeGroup(room.tag)} label={`${side} · programme circles scaled by drawn area`} /> : <StudyCanvas plan={plan} base={drawingA} proposed={drawingB} session={side === 'A' && stage === 'high' && recorded ? session : undefined} levels={levels} roomIds={room ? [room.id] : []} study={!!room} marks={valid} layers={side === 'A' && stage === 'high' ? recordedLayers : LAYERS} overlay={OVERLAY} onLegend={side === 'A' && stage === 'high' ? readLegend : undefined} label={`${side} · ${stageInfo.title} · ${selectedFloor?.name}`} />}</div>
          <p className="detail-drawing-foot">{stage === 'low' ? 'Positions are schematic. Lines show existing door connections between groups, not journeys.' : side === 'A' ? 'Same framing and scale as the proposal.' : 'Rust marks changed geometry; dashed marks show removed geometry.'}</p>
        </figure>;
      })}</div>
      {stage === 'high' && heat && recorded && <p className="detail-map-legend">A only · movement through each cell over recorded seed {session.resolved.run.seed}. {legend.scale ? `Scale 0–${legend.scale.max.toFixed(1)} ${legend.scale.unit}. ${legend.scale.note}` : 'No measured cells in this view.'} B’s consequences are measured separately by the comparison below.</p>}
      {stage === 'high' && replay && recorded && <div className="detail-replay"><Timeline compact replay={session.replay} duration_s={session.resolved.run.duration_s!} start_s={session.resolved.scenario.window.start_s} snapshots={session.snapshots.map(s => s.t_s)} /></div>}
      <p className="detail-limit">{stage === 'low' ? 'Bubbles do not define routes or a new coarse simulation. A valid room-and-door topology, people and schedules remain necessary.' : stage === 'mid' ? 'Elements and places are hidden only in these drawings. The simulation still uses the complete plan, including furniture; this is not a new unfurnished scenario.' : 'More detailed inputs do not establish calibrated accuracy. Keep the existing arrangement as a valid option.'}</p>
    </section><aside className="detail-reading">
      <h2>{stage === 'low' ? 'Make the area trade-off explicit.' : stage === 'mid' ? 'Check the space a wider route needs.' : 'Let the measured effect challenge the move.'}</h2>
      {!ctl && <p>The plan editor is not ready. Open it to prepare a proposal.</p>}
      {stage === 'low' && room && <><label>Room programme<select value={room.tag} disabled={!ctl || !valid} onChange={e => { setRoomId(room.id); ctl?.edit({ op: 'modify', kind: 'room', id: room.id, set: { tag: e.target.value } }); setMessage('Programme changed on the actual room. Review capacity, places and access in the editor.'); }}>{PROGRAMME_TAGS.map(tag => <option key={tag}>{tag}</option>)}</select></label><p>Changing programme reallocates this room’s drawn area. To resize it, move its edges in the unfurnished plan.</p><button onClick={() => onStage('mid')}>Edit the room’s area</button><h3>Before interpreting movement</h3><ul><li>Resolve room shapes and door connections.</li><li>Check people, daily activities and service assumptions.</li><li>Compare a valid candidate using the same scenario.</li></ul></>}
      {stage === 'mid' && room && <form onSubmit={applyEdge}><label>Room edge<select value={selectedEdge?.index ?? 0} onChange={e => setEdge(Number(e.target.value))}>{edges.map(e => <option value={e.index} key={e.index}>Edge {e.index + 1} · {f(e.length)} m · ({f(e.a[0])}, {f(e.a[1])}) to ({f(e.b[0])}, {f(e.b[1])})</option>)}</select></label><label>Edge offset (m)<input required type="number" step="0.05" value={offset} onChange={e => setOffset(e.target.value)} /></label><p>Positive expands this room; negative contracts it. Shared boundaries and doors follow the existing editor’s validation. Check neighbouring rooms after each move.</p><button className="primary" disabled={!ctl || !valid || !offset.trim() || !Number.isFinite(Number(offset)) || Number(offset) === 0}>Apply room-edge move</button></form>}
      {stage === 'high' && <>{elements.length ? <form onSubmit={moveElement}><label>Furniture / element<select value={element?.id ?? ''} onChange={e => setElementId(e.target.value)}>{elements.map(o => <option key={o.id} value={o.id}>{o.name ?? o.id}</option>)}</select></label><div className="detail-offsets"><label>Move X (m)<input required type="number" step="0.05" value={dx} onChange={e => setDx(e.target.value)} /></label><label>Move Y (m)<input required type="number" step="0.05" value={dy} onChange={e => setDy(e.target.value)} /></label></div><button className="primary" disabled={!valid || !Number.isFinite(Number(dx)) || !Number.isFinite(Number(dy))}>Apply element move</button><p>Coordinates follow the source plan. Desks and seats stored as separate places stay where drawn; move those in the full editor when needed.</p></form> : <p>No furniture elements are drawn on this floor. Add or arrange them in the full editor.</p>}</>}
      {ctl && <div className="detail-edit-actions"><button disabled={!ctl.variant.edits.length} onClick={() => { ctl.undo(); setMessage('Last edit undone.'); }}>Undo last edit</button><button onClick={onEditor}>Open full plan editor</button></div>}
      {errors.length > 0 && <div className="detail-errors" role="alert"><h3>Resolve the plan before running</h3><ul>{errors.map((e, i) => <li key={`${e.code}-${i}`}>{e.code}: {e.message}</li>)}</ul><p>Undo the last edit or correct it in the full plan editor.</p></div>}
      {ctl && (ctl.ev.dropped.targets.length > 0 || ctl.ev.dropped.zones.length > 0) && <p className="detail-limit">Removed with this edit: {[...ctl.ev.dropped.targets, ...ctl.ev.dropped.zones].join(', ')}. Check the new capacity and places.</p>}
      {message && <p role="status">{message}</p>}
      <section className="detail-run" aria-label="Simulate current proposal"><h3>Measure this arrangement</h3>{!matched && <p>Run the existing plan with the current scenario first to establish matching days.</p>}{ctl && (!cachedRun || runMatches) && <Tier2Panel compact ctl={ctl} baseSet={seedContext} baseRecords={matched ? baseSet?.model?.records ?? [] : []} onDiagnosis={onResults} />}{cachedRun && !runMatches && <p>The saved comparison uses different days. Reopen the proposal from the current scenario to compare matching days.</p>}{run?.set.state.phase === 'error' && ctl && seedContext && <button onClick={() => ctl.runTier2(seedContext)}>Retry variant simulation</button>}{ctl && valid && ctl.ev.cls?.sim_tier !== 2 && <p>Make a change that affects movement to run a new comparison. Sight-only edits are available in the full editor.</p>}<button onClick={onResults}>Review comparison evidence</button></section>
    </aside></div>
    <section className="detail-area"><h2>Area consequences now. Movement consequences after a matched run.</h2><div className="detail-table-scroll" role="region" tabIndex={0} aria-label="Programme area trade-offs"><table><thead><tr><th>Programme</th><th>A · drawn area</th><th>B · drawn area</th><th>Change</th><th>What still needs testing</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><th scope="row">{row.label}</th><td>{f(row.area)} m²</td><td>{valid || !ctl ? `${f(row.after)} m²` : 'Invalid proposal'}</td><td>{valid || !ctl ? `${row.after - row.area > 0 ? '+' : ''}${f(row.after - row.area)} m²` : '—'}</td><td>Capacity, routes and movement consequences</td></tr>)}</tbody><tfoot><tr><th scope="row">Total room area</th><td>{f(rows.reduce((s, r) => s + r.area, 0))} m²</td><td>{valid || !ctl ? `${f(rows.reduce((s, r) => s + r.after, 0))} m²` : 'Invalid proposal'}</td><td colSpan={2}>Selected floor · measured polygons, not an assumed fixed budget</td></tr></tfoot></table></div><p>Programme grouping is a drawing aid. All room tags, access rules and model inputs remain available in the full editor.</p></section>
  </div>;
}
