import { useMemo, useState, type ReactNode } from 'react';
import { polygonArea, pointInPolygon } from '@behavior-sim/sim-core';
import type { RunSession } from '../session';
import { floorGroups } from '../../view/floors';
import { DEFAULT_LAYERS } from '../../view/PlanRenderer';
import { StudyCanvas } from '../diagnosis/StudyCanvas';
import { amenityLabel } from '../design/model';
import { hhmm } from '../../charts/core';
import { mobilityLines, officeDayLines } from './scenarioReceipt';

const layers = { ...DEFAULT_LAYERS, field: 'none' as const, actors: false, queues: false, livePairs: false, labels: false, headings: false };
const overlay = { q: null, model: null, findings: [], selected: null, amenityTag: '', encKinds: 'pc' as const };

export function SetupWorkspace(p: { session: RunSession; controls: ReactNode; exports: ReactNode; changed: boolean; onImport?: () => void; onConnect?: () => void; onStudy: () => void; onReport: () => void; onClose: () => void; onRun?: () => void; busy?: boolean; runSummary?: ReactNode }) {
  const [floorIndex, setFloor] = useState(0), [section, setSection] = useState('plan');
  const plan = p.session.plan, floors = floorGroups(plan), floor = floors[floorIndex] ?? floors[0];
  const observation = p.session.resolved?.scenario.window;
  const rooms = useMemo(() => plan.rooms.filter(r => floor?.members.includes(r.level)), [plan, floor?.members.join('|')]);
  return <main className="workspace setup-workspace">
    <header className="workspace-intro"><div><h1>Plan &amp; setup</h1><p>Check what the tool has read, then choose who uses the building and the day to study.</p></div><button onClick={p.onClose}>View results</button></header>
    <nav className="setup-steps" aria-label="Setup steps">
      <button onClick={p.onImport} disabled={!p.onImport}><span>1</span> Source</button>
      <button aria-current={section === 'plan' ? 'step' : undefined} onClick={() => setSection('plan')}><span>2</span> Check plan</button>
      <button aria-current={section === 'people' ? 'step' : undefined} onClick={() => setSection('people')}><span>3</span> People &amp; day</button>
      <button aria-current={section === 'run' ? 'step' : undefined} onClick={() => setSection('run')}><span>4</span> Run</button>
    </nav>
    {p.changed && <p className="workspace-notice" role="status">Settings have changed. Drawings and recorded results still belong to the previous run. Press Run to apply the new settings.</p>}
    <div className="setup-workspace-grid">
      <section className="setup-workspace-plan" aria-label="Source plan and room schedule">
        <div className="workspace-toolbar"><strong>{plan.name || plan.id}</strong><label>Floor <select value={floorIndex} onChange={e => setFloor(Number(e.target.value))}>{floors.map((f, i) => <option key={f.name + i} value={i}>{f.name}</option>)}</select></label></div>
        {floor && <StudyCanvas plan={plan} base={plan} levels={floor.members} roomIds={[]} study={false} marks={false} layers={layers} overlay={overlay} label="Source geometry for the simulation" />}
        <p className="workspace-caption">Room boundaries and objects from the loaded plan · geometry, not a heatmap</p>
        <div className="workspace-table"><table><caption>Room schedule · {rooms.length} spaces on this floor</caption><thead><tr><th>Space</th><th>Programme</th><th>Area (m²)</th><th>Drawn places</th></tr></thead><tbody>{rooms.map(r => <tr key={r.id}><td>{r.label || r.id}</td><td>{amenityLabel(r.tag)}</td><td>{polygonArea(r.polygon).toFixed(1)}</td><td>{plan.targets.filter(t => t.level === r.level && (t.type === 'desk' || t.type === 'seat') && pointInPolygon(t.point, r.polygon)).length}</td></tr>)}</tbody></table></div>
      </section>
      <aside className="setup-workspace-settings">
        {section === 'plan' && <section><h2>Check what the tool has read</h2><p>{plan.rooms.length} spaces · {plan.doors.length} doors · {plan.targets.filter(t => t.type === 'desk').length} desk places</p><p>Check room uses, connections and places against your plan. Counts describe the loaded model, not verified behaviour.</p><div className="workspace-actions"><button onClick={p.onStudy}>Review plan detail: Low / Mid / High</button><button className="primary" onClick={() => setSection('people')}>Next: people &amp; day</button></div><p>Low: programme diagram · Mid: unfurnished · High: furnished. Drawing views only; simulation inputs stay the same.</p><h3>Source notes</h3><ul>{plan.warnings.length ? plan.warnings.map((w,i) => <li key={i}>{w}</li>) : <li>No loader warnings recorded. Check the drawing before interpreting results.</li>}</ul></section>}
        <section hidden={section !== 'people'}><h2>People &amp; day</h2><p>Choose attendance, weekday and simulation coverage. Run applies these inputs to both the recorded day and the multi-day results.</p>{observation && <><p>Observation window: {hhmm(observation.start_s)}–{hhmm(observation.start_s + (p.session.resolved.run.duration_s ?? observation.end_s - observation.start_s))}. This is the period recorded for the building.</p>{officeDayLines(p.session.resolved).map(line => <p key={line}>{line}</p>)}<p>{mobilityLines(p.session.resolved)[0]}</p><details><summary>Route-setting coverage and model limits</summary>{mobilityLines(p.session.resolved).slice(1).map(line => <p key={line}>{line}</p>)}</details></>}{p.controls}<div className="setup-next-row"><button className="primary" onClick={() => setSection('run')}>Next: review and run</button></div></section>
        {section === 'run' && <section><h2>Ready to study this day?</h2><p>The source geometry stays visible while the simulation follows people through the plan.</p><div className="setup-run-summary">{p.runSummary ?? <p>Review the selected inputs in People &amp; day before running.</p>}</div>{p.busy && <p role="status">A simulation is running. Its progress and available evidence appear in Results.</p>}<div className="workspace-actions"><button onClick={() => setSection('people')}>Edit people &amp; day</button>{p.onRun && <button className="primary" onClick={p.onRun}>{p.changed ? 'Run with these settings' : 'Run simulation'}</button>}<button onClick={p.onClose}>View results</button></div><p>Read the recorded findings in Results, explore Maps &amp; replay, then test an adjustment in Try a change.</p></section>}
      </aside>
    </div>
  </main>;
}
