import { useCallback, useEffect, useId, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { hashOf, type Plan, type Room } from '@behavior-sim/sim-core';
import type { RunSession } from '../session';
import type { DesignModel } from '../design/model';
import type { MapId } from '../places';
import { displayName } from '../names';
import { fmtStat } from '../design/stats';
import { StudyCanvas } from '../diagnosis/StudyCanvas';
import { studyDrawingHeight } from '../diagnosis/studyBearings';
import { Timeline } from '../../replay/Timeline';
import { DEFAULT_LAYERS, type DesignOverlay, type Legend } from '../../view/PlanRenderer';
import { floorGroups } from '../../view/floors';
import { fitView, levelBox, toScreen } from '../../view/transform';
import { RAMPS } from '../../view/theme';
import { mapRoomEvidence, matchingMapModel, recordedMapReady, type MapRoomEvidence } from './mapEvidence';
import './maps-workspace.css';

type Layer = 'movement' | 'stops' | 'replay';
export interface MapNavigation { planHash: string; layer: Layer; floorIndex: number; selected: string; study: boolean }
const choices = [
  { id: 'movement', title: 'Where do people move?', sub: 'Movement through the day', path: 'M3 12h5V5h5m-4-3 4 3-4 3' },
  { id: 'stops', title: 'Where do they stop?', sub: 'Modeled crowd-related stops', path: 'M3 3h10v10H3z' },
  { id: 'replay', title: 'What happens here?', sub: 'Replay the recorded day', path: 'm5 2 8 6-8 6z' },
] as const;
const details: [MapId, string][] = [['walk','Movement & routes'],['doors','Door crossings'],['stay','Dwell & occupancy'],['crowded','Crowding & queues'],['see','Visibility'],['day',"Follow one person's day"],['play','Full replay']];
const number = (v: number | null) => v === null ? 'Await recording' : v.toLocaleString(undefined, { maximumFractionDigits: 1 });
const EMPTY_OVERLAY: DesignOverlay = { q: null, model: null, findings: [], selected: null, amenityTag: '', encKinds: 'pc' };

/** Room totals, deliberately not a cell heatmap: the recorder supplies no within-room location here. */
function HeldRooms(p: { plan: Plan; levels: string[]; room: Room | undefined; study: boolean; rows: MapRoomEvidence[]; max: number }) {
  const clipId = useId();
  const ref = useRef<SVGSVGElement>(null), [size, setSize] = useState<[number, number]>([0, 0]);
  useEffect(() => { const el = ref.current; if (!el) return; const observer = new ResizeObserver(() => { const b = el.getBoundingClientRect(); setSize([b.width, b.height]); }); observer.observe(el); return () => observer.disconnect(); }, []);
  const pts = p.study && p.room ? p.room.polygon : [];
  const box = pts.length ? { x0: Math.min(...pts.map(q => q[0])) - 6, x1: Math.max(...pts.map(q => q[0])) + 6, y0: Math.min(...pts.map(q => q[1])) - 6, y1: Math.max(...pts.map(q => q[1])) + 6 } : levelBox(p.plan, p.levels);
  const drawingHeight = studyDrawingHeight(size[0], size[1], p.study && !!p.room);
  const view = fitView(box, size[0], drawingHeight, 1.5);
  return <svg ref={ref} className="maps-held-overlay" aria-label="Modeled crowd stops by room, person-minutes per day" role="img"><defs><clipPath id={clipId}><rect width={size[0]} height={drawingHeight} /></clipPath></defs><g clipPath={`url(#${clipId})`}>{size[0] > 0 && p.plan.rooms.filter(r => p.levels.includes(r.level)).map(r => { const value = p.rows.find(v => v.id === r.id)?.heldMin?.mean; if (!value || !(p.max > 0)) return null; const ramp = RAMPS.queueLoss; const colour = ramp[Math.min(ramp.length - 1, Math.floor(value / p.max * (ramp.length - 1)))]; return <polygon key={r.id} points={r.polygon.map(q => toScreen(view, ...q).join(',')).join(' ')} fill={colour} fillOpacity={.38}><title>{displayName(r)}: {number(value)} person-min/day held by modeled crowding</title></polygon>; })}</g></svg>;
}

export function MapsWorkspace(p: { session: RunSession; model: DesignModel | null; onDetailedMap: (id: MapId) => void; onChange: (roomId: string) => void; onRun: () => void; busy: boolean; days: number; navigation?: MapNavigation | null; onNavigation?: Dispatch<SetStateAction<MapNavigation | null>> }) {
  const { session } = p;
  const [revision, refresh] = useState(0);
  const [localNavigation, setLocalNavigation] = useState<MapNavigation | null>(null);
  const planHash = hashOf(session.plan);
  const initial: MapNavigation = { planHash, layer:'movement', floorIndex:0, selected:'', study:false };
  const saved = p.navigation === undefined ? localNavigation : p.navigation;
  const { layer, floorIndex, selected, study } = saved?.planHash === planHash ? saved : initial;
  const updateNavigation = (patch: Partial<MapNavigation>) => (p.onNavigation ?? setLocalNavigation)(old => ({ ...(old?.planHash === planHash ? old : initial), ...patch }));
  const setLayer = (layer: Layer) => updateNavigation({layer});
  const setFloorIndex = (floorIndex: number) => updateNavigation({floorIndex});
  const setSelected = (selected: string) => updateNavigation({selected});
  const setStudy = (study: boolean) => updateNavigation({study});
  const [legend, setLegend] = useState<Legend>({ field: 'none' });
  useEffect(() => session.onChange(() => refresh(n => n + 1)), [session]);
  const plan = session.plan, floors = plan ? floorGroups(plan) : [], floor = floors[floorIndex] ?? floors[0];
  const rooms = plan?.rooms.filter(r => floor?.members.includes(r.level)) ?? [];
  const room = rooms.find(r => r.id === selected) ?? rooms.find(r => /open.plan|work area/i.test(r.label ?? '') && !r.is_circulation) ?? rooms.find(r => !r.is_circulation) ?? rooms[0];
  const ready = recordedMapReady(session), model = matchingMapModel(session, p.model);
  const rows = useMemo(() => mapRoomEvidence(session, p.model), [session, session.plan, session.record, p.model, revision]);
  const evidence = rows.find(r => r.id === room?.id);
  const heldReady = rows.some(r => r.heldMin !== null), heldMax = Math.max(0, ...rows.filter(r => rooms.some(room => room.id === r.id)).map(r => r.heldMin?.mean ?? 0));
  const layers = useMemo(() => ({ ...DEFAULT_LAYERS, field: ready && layer === 'movement' ? 'flow' as const : 'none' as const,
    actors: ready && layer === 'replay', headings: false, livePairs: false, queues: false, trails: false, excludeDesks: false }), [ready, layer]);
  const readLegend = useCallback((next: Legend) => setLegend(old => JSON.stringify(old) === JSON.stringify(next) ? old : next), []);
  const duration = session.resolved?.run.duration_s ?? 0;
  const progress = duration ? Math.min(100, Math.max(0, Math.round(100 * session.state.t_s / duration))) : 0;
  const running = session.state.phase === 'running', failed = session.state.phase === 'error';
  const sc = legend.scale;
  const warnings = [...new Set([...(session.record?.warnings ?? []), ...(model?.records.flatMap(r => r.warnings) ?? [])])];
  if (!plan || !floor) return <section className="maps-workspace"><h1>Open a plan to explore its maps.</h1><p>Load a plan in Plan &amp; setup, then run its scenario.</p></section>;
  return <section className="maps-workspace" aria-label="Maps workspace">
    <header className="maps-intro"><div><h1>See where movement meets the plan.</h1><p>Follow a route, locate a stop, then decide what is worth changing.</p></div><p>{floor.name}<br />{model ? `${model.n} recorded day${model.n === 1 ? '' : 's'} in room readings` : `${p.days} simulated day${p.days === 1 ? '' : 's'} requested`}</p></header>
    <div className="maps-layout-live">
      <aside className="maps-rail"><h2>What do you want to see?</h2><div className="maps-questions">{choices.map(c => <button key={c.id} className="maps-question" aria-pressed={layer === c.id} onClick={() => setLayer(c.id)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={c.path} /></svg><span><strong>{c.title}</strong><small>{c.sub}</small></span></button>)}</div><div className="maps-room-context"><h3>Read a room</h3><p>Select a room here or in the evidence table.</p><label>Room<select aria-label="Map room" value={room?.id ?? ''} onChange={e => setSelected(e.target.value)}>{rooms.map(r => <option key={r.id} value={r.id}>{displayName(r)}</option>)}</select></label></div></aside>
      <section className="maps-main" aria-label="Spatial evidence"><div className="maps-toolbar"><label>Floor<select aria-label="Map floor" value={Math.min(floorIndex, floors.length - 1)} onChange={e => { setFloorIndex(Number(e.target.value)); setSelected(''); }}>{floors.map((f, i) => <option key={i} value={i}>{f.name}</option>)}</select></label><div role="group" aria-label="Drawing extent"><button aria-pressed={study} disabled={!room} onClick={() => setStudy(true)}>Study area</button><button aria-pressed={!study} onClick={() => setStudy(false)}>Whole floor</button></div></div>
        <div className="maps-evidence-strip" role="status">{layer === 'stops' ? heldReady ? 'Modeled crowd-related stops · matching recorded days · room totals' : 'Geometry only · crowd-related stop evidence is not available yet' : ready ? `Recorded simulation · seed ${session.record!.seed} · ${layer === 'replay' ? 'replay' : 'whole-day map'}` : running ? `Recording the day · ${progress}% · ${session.state.message}` : failed ? 'Recording failed · geometry only' : 'Geometry only · matching recorded evidence is not available'}{running && <progress aria-label="Recorded day progress" value={progress} max={100} />}</div>
        <figure className="maps-figure"><figcaption><strong>{study && room ? displayName(room) : `${floor.name} · whole-floor plan`}</strong><span>{layer === 'stops' ? heldReady ? 'Modeled crowd-related stops · room totals' : 'Await crowd-stop evidence' : !ready ? 'Plan geometry' : layer === 'movement' ? 'Measured cell entries' : 'Recorded people'}</span></figcaption><div className="maps-canvas"><div className="maps-canvas-stack"><StudyCanvas plan={plan} base={plan} session={ready ? session : undefined} levels={floor.members} roomIds={room ? [room.id] : []} study={study} marks={false} layers={layers} overlay={EMPTY_OVERLAY} onLegend={readLegend} label={`${floor.name}: ${ready ? layer : 'plan geometry'}${study && room ? ` in ${displayName(room)}` : ''}`} />{layer === 'stops' && heldReady && <HeldRooms plan={plan} levels={floor.members} room={room} study={study} rows={rows} max={heldMax} />}</div></div></figure>
        {ready && layer === 'replay' ? <div className="maps-replay"><Timeline key={session.record!.run_id} compact replay={session.replay} start_s={session.resolved.scenario.window.start_s} duration_s={duration} snapshots={session.snapshots.map(s => s.t_s)} /></div> : <div className="maps-legend">{layer === 'stops' ? heldReady ? <><strong>Modeled crowd stops</strong><span className="maps-ramp">0 <i style={{ background: `linear-gradient(90deg,${RAMPS.queueLoss.join(',')})` }} /> {number(heldMax)}</span><span>person-min/day · mean per room over {model!.n} day{model!.n === 1 ? '' : 's'}</span><span>Whole-room shading; not the location of individual stops.</span></> : <span>Crowd-stop map awaits matching completed room evidence.</span> : ready && sc ? <><strong>Movement</strong><span className="maps-ramp">0 <i style={{ background: `linear-gradient(90deg,${sc.ramp.join(',')})` }} /> ≥ {number(sc.max)}</span><span>{sc.unit} · one recorded day</span><details><summary>Map definition</summary><p>{sc.note}</p></details></> : <span>{ready ? 'No measured field values on this floor.' : 'Run this plan to add recorded movement and replay.'}</span>}</div>}
        <p className="maps-limit"><strong>Read as a diagnostic signal.</strong> Crowd-related stops are modeled density blocking, not calibrated real-world wait times. Room totals locate the affected room, not the exact blocked aisle. Stationary dwell is a separate measure.</p>
        {failed && <p className="maps-error" role="alert">{session.state.message} Review the scenario in Plan &amp; setup, then retry.</p>}
        {!ready && <div className="maps-run"><button className="maps-primary" disabled={p.busy || running} onClick={p.onRun}>{running || p.busy ? 'Simulation in progress' : failed ? 'Retry simulation' : 'Run simulation'}</button></div>}
      </section>
      <aside className="maps-reading"><h2>{room ? displayName(room) : 'No room on this floor'}</h2><p className="maps-muted">Current arrangement · {room?.tag}</p><section><h3>Movement through the room</h3><p><b>{number(evidence?.through ?? null)}</b>{evidence?.through !== null && evidence?.through !== undefined ? ` pass-through entries on recorded seed ${session.record?.seed}.` : ' · completed recording required.'}</p></section><section><h3>Read stops alongside traffic</h3><p><b>{evidence?.heldMin ? fmtStat(evidence.heldMin, 'person-min/day') : 'Await matching room evidence'}</b>{evidence?.heldMin ? ` held by modeled crowding across ${evidence.heldMin.n} day${evidence.heldMin.n === 1 ? '' : 's'}.` : '.'} Passing traffic alone does not establish a bottleneck.</p></section><section><h3>Keep the design question specific.</h3><p>{evidence?.dwellMin !== null && evidence?.dwellMin !== undefined ? `${number(evidence.dwellMin)} person-minutes of stationary stays in the recorded day. ` : ''}A design move needs its own matched comparison before claiming an improvement.</p></section><button className="maps-primary" disabled={!room} onClick={() => room && p.onChange(room.id)}>Try a change in this room <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h11M9 4l4 4-4 4" /></svg></button>
        <details className="maps-provenance"><summary>Evidence, definitions &amp; model limits</summary><p>Pass-through = a door entry with no stay starting in that room within 60 seconds. These are entries, not unique people. Doorless crossings are not counted.</p><p>Movement map and pass-through counts use one recorded seed. Crowd-related room stops use the matching completed days; ± denotes a 95% confidence interval when more than one day is available. Model error is outside that interval.</p><p>Stops map = mean density-blocked person-minutes per room from matching completed days. The room fill does not imply uniform blocking or locate individual stops. Stationary dwell remains available in Dwell & occupancy.</p>{ready && <p className="maps-identity">Run {session.record!.run_id}<br />Plan {session.record!.plan.hash}<br />Configuration {session.record!.config.hash}<br />Build {session.record!.build_hash}</p>}</details>
        {!!warnings.length && <details className="maps-warnings"><summary>{warnings.length} recorded model warning{warnings.length === 1 ? '' : 's'}</summary><ul>{warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
      </aside>
    </div>
    <section className="maps-table-section"><h2>Read traffic and stops together.</h2><p>Pass-through entries: {ready ? `recorded seed ${session.record!.seed}` : 'await recording'}. Crowd-related stops: {model ? `${model.n} matching day${model.n === 1 ? '' : 's'}` : 'await matching evidence'}. Select a room to locate it on the map.</p><div className="maps-table-scroll" role="region" aria-label="Room evidence table" tabIndex={0}><table><thead><tr><th>Room</th><th>Pass-through entries / recorded day</th><th>Crowd-related stops · person-min/day</th><th>Design reading</th></tr></thead><tbody>{rooms.map(r => { const value = rows.find(v => v.id === r.id); return <tr key={r.id} className={room?.id === r.id ? 'selected' : ''}><td><button aria-pressed={room?.id === r.id} onClick={() => { setSelected(r.id); setStudy(true); }}>{displayName(r)}</button></td><td>{number(value?.through ?? null)}</td><td>{value?.heldMin ? fmtStat(value.heldMin, '') : 'Await matching evidence'}</td><td>{value?.heldMin ? value.heldMin.mean > 0 ? 'Compare stops with movement' : 'No modeled crowd stops recorded' : 'Reserve judgment until recorded'}</td></tr>; })}</tbody></table></div></section>
    <nav className="maps-detail-links" aria-label="Detailed map views"><strong>Explore detailed maps</strong>{details.map(([id, name]) => <button key={id} onClick={() => p.onDetailedMap(id)}>{name}</button>)}</nav>
  </section>;
}



