// Findings panel, question panels and the on-plan legends of the design review (P6 rework).
import { useState, type ReactNode } from 'react';
import { fmt } from '../charts/core';
import { OVER_NOTE, overUtilised } from '../charts/MetricTiles';
import { CATCH, coreGroups, walkScale, walkValues } from '../layers/design';
import { RAMP } from '../view/theme';
import { displayName } from './names';
import { clockOf, perRun, type Finding } from './design/findings';
import { amenityLabel, QUESTIONS, seatedTag, type DesignModel, type MetricDef, type Question } from './design/model';
import { fmtStat, type Stat } from './design/stats';
import { THRESHOLDS } from './design/thresholds';

export const windowOf = (m: DesignModel) => `${clockOf(m.config, 0)}–${clockOf(m.config, m.config.run.duration_s ?? 0)}`;
const seedsNote = (m: DesignModel) => (m.n > 1 ? `mean ± 95 % CI over ${m.n} seeds [${m.seeds.join(', ')}]` : `single seed ${m.seeds[0]} (no CI)`);

export function metricText(d: MetricDef, s: Stat | undefined) {
  if (!s) return '—';
  return fmtStat(s, d.unit, d.digits ?? 1, d.scale ?? 1) + (d.kind === 'geometry' ? ' · geometry' : '');
}

/** Certainty pills in plain words (R2F10e). */
export const CERT: Record<Finding['certainty'], string> = { clear: 'reliable (all runs agree)', 'within noise': 'too small to tell', geometry: 'measured from the drawing', 'single seed': 'one run only (no spread)', note: 'note', 'model flag': 'model flag' };

export function FindingCard({ f, selected, onSelect }: { f: Finding; selected: string | null; onSelect: (f: Finding) => void }) {
  return (
    <li className={f.id === selected ? 'on' : ''}>
      <button className="finding" onClick={() => onSelect(f)} title={f.pin ? 'zoom the plan to this pin' : 'no single location'}>
        <span className="rank" title="rank over all four questions">{f.rank ?? '–'}</span>
        <span className="body">
          <span className="qtag">Q{f.q} · {QUESTIONS[f.q].title}</span>
          <span className="text">{f.text}</span>
          <span className="meta"><b>{f.number}</b> <i className={`cert c-${f.certainty.replace(/\s/g, '-')}`}>{CERT[f.certainty]}</i>{f.pin ? <> · pin on {f.pin.level}</> : null}</span>
          <span className="lever">Lever: {f.lever}</span>
        </span>
      </button>
      {f.thresholds.length > 0 && (
        <details className="why">
          <summary>why flagged?</summary>
          <span className="src">{f.thresholds.map((k) => `${k} = ${THRESHOLDS[k].value} ${THRESHOLDS[k].unit}: ${THRESHOLDS[k].meaning} (source: ${THRESHOLDS[k].source})`).join('; ')} · evidence: {f.evidence.replace(/^ev-/, '')} section of the drawer</span>
        </details>
      )}
      {f.members && (
        <details className="members">
          <summary>{f.members.length} elements in this card</summary>
          <ul>{f.members.map((x) => <li key={x.id}>{x.text} <i className={`cert c-${x.certainty.replace(/\s/g, '-')}`}>{CERT[x.certainty]}</i></li>)}</ul>
        </details>
      )}
    </li>
  );
}

/** Findings rail (P6 review round 1, A4 / V3): the active question's findings first, the rest folded under "Other
 *  questions"; each card keeps its rank over all questions. `q` null (Flow, Replay) lists every finding by rank, folded
 *  under a collapsed "Design findings (n)" (R2F6b). The App keeps the selected card at the top of the rail (R2F7c). */
export function FindingsPanel({ model, findings, selected, onSelect, q, collapsed }: { model: DesignModel; findings: readonly Finding[]; selected: string | null; onSelect: (f: Finding) => void; q: Question | null; collapsed?: boolean }) {
  const [all, setAll] = useState(false);
  const flat = q === null || all;
  const mine = flat ? findings : findings.filter((f) => f.q === q), rest = flat ? [] : findings.filter((f) => f.q !== q);
  if (collapsed) return (
    <details className="panel findings folded">
      <summary>Design findings ({findings.length})</summary>
      <ol>{findings.map((f) => <FindingCard key={f.id} f={f} selected={selected} onSelect={onSelect} />)}</ol>
    </details>
  );
  return (
    <section className="panel findings">
      <header>
        <h3>{q === null ? 'Findings, ranked' : <>Findings · Q{q} {QUESTIONS[q].title}</>}</h3>
        <p className="sub">{findings.length} finding{findings.length === 1 ? '' : 's'} over all questions · whole run {windowOf(model)} · {seedsNote(model)} · walk times at the mean free speed {model.config.parameters.speed.free_mean_mps} m/s</p>
        {q !== null && <label className="checks"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />show all, by rank</label>}
      </header>
      {!findings.length && <p className="muted">No metric crossed a finding threshold. The question panels below still show every number.</p>}
      {findings.length > 0 && !mine.length && <p className="muted">No Q{q} metric crossed a finding threshold; the Q{q} panel below shows every number.</p>}
      <ol>{mine.map((f) => <FindingCard key={f.id} f={f} selected={selected} onSelect={onSelect} />)}</ol>
      {rest.length > 0 && (
        <details className="others">
          <summary>Other questions ({rest.length})</summary>
          <ol>{rest.map((f) => <FindingCard key={f.id} f={f} selected={selected} onSelect={onSelect} />)}</ol>
        </details>
      )}
    </section>
  );
}

function Table({ head, rows, id }: { head: string[]; rows: ReactNode[][]; id?: string }) {
  return (
    <div className="table-wrap" id={id}>
      <table><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table>
    </div>
  );
}

export function QuestionPanel({ model, q }: { model: DesignModel; q: Question }) {
  const Q = QUESTIONS[q], defs = model.defs.filter((d) => d.q === q), per = perRun(model.config);
  return (
    <section className="panel question">
      <header><h3>Q{q} · {Q.title}</h3><p className="sub">{Q.ask} Levers: {Q.lever}.</p></header>
      <Table head={['metric', 'value', 'window']} rows={defs.filter((d) => model.metrics[d.key]).map((d) => {
        const s = model.metrics[d.key], flag = overUtilised(d.key, s.mean);
        if (d.multiLevel && model.people.levels === 1) return [d.label, <span className="muted">n/a: single level modelled</span>, d.window];
        return [d.label,<span className={flag ? 'flag' : ''} title={flag ? OVER_NOTE : undefined}>{metricText(d, s)}{flag ? ' ⚠' : ''}</span>, d.kind === 'geometry' ? d.window : `${d.window} ${windowOf(model)}`];
      })} />
      {q === 1 && <Table head={['level', 'desks', 'to core: mean', '90th percentile (p90)', 'max', 'cross the plate']} rows={model.static.core.levels.map((l) => [l.level, l.anchors, `${fmt(l.core_s.mean, 1)} s · ${fmt(l.core_m.mean, 1)} m`, `${fmt(l.core_s.p90, 1)} s`, `${fmt(l.core_s.max, 1)} s`, `${fmt(100 * l.crosses_plate_share, 0)} %`])} />}
      {q === 2 && (model.elements.length
        ? <Table head={['element', `lost ${per}`, 'waits', 'longest queue', 'when']} rows={model.elements.map((e) => [e.label, fmtStat(e.delay, 'p·s'), fmt(e.waits.mean, 1), e.worst_queue, Number.isFinite(e.worst_queue_t) ? clockOf(model.config, e.worst_queue_t) : '—'])} />
        : <p className="muted">Nobody queued at a door, stair, lift or service point in any seed.</p>)}
      {q === 3 && <>
        <Table head={['amenity', 'rooms', 'walk: mean', '90th percentile (p90)', 'change level']} rows={model.static.amenity.map((a) => [amenityLabel(a.tag), a.rooms.length, `${fmt(a.s.mean, 1)} s · ${fmt(a.m.mean, 1)} m`, `${fmt(a.s.p90, 1)} s`, `${fmt(100 * a.other_level_share, 0)} %`])} />
        <Table head={['room', 'tag', 'peak people', 'capacity', 'peak ÷ capacity']} rows={model.crowd.filter((c) => !c.circulation && c.peak.mean > 0).sort((a, b) => b.peak.mean / (b.capacity || 1) - a.peak.mean / (a.capacity || 1)).map((c) => [c.room, c.tag, fmtStat(c.peak, '', 1), c.capacity, c.capacity > 0 ? (seatedTag(c.tag) ? <span className={c.peak.mean > c.capacity ? 'flag' : ''}>{fmt((100 * c.peak.mean) / c.capacity, 0)} %{c.peak.mean > c.capacity ? ' ⚠' : ''}</span> : <span className="muted" title="NECB occupant load, not a use capacity (A)">{fmt((100 * c.peak.mean) / c.capacity, 0)} % (load, not seats)</span>) : '—'])} />
      </>}
      {q === 4 && <Table head={['where', 'planned', 'chance', 'co-presence']} rows={(['circulation', 'workspace', 'amenity', 'meeting', 'other'] as const).map((k) => {
        const v = (kind: 'planned' | 'chance' | 'copresence') => fmt(model.runs.reduce((s, r) => s + r.encounters.by_category[k][kind], 0) / model.n, 1);
        return [k, v('planned'), v('chance'), v('copresence')];
      })} />}
      {q === 4 && <p className="sub">Encounter episodes {per}, mean over {model.n} seed{model.n > 1 ? 's' : ''}, counted where they started (spec §10). Candidates (recruitment, v1 p = 0) are not encounters.</p>}
    </section>
  );
}

/** Q3 amenity and Q4 encounter-kind switches, in the layer bar next to 2D / 3D (R2F7d). */
export function QControls({ model, q, amenityTag, setAmenityTag, encKinds, setEncKinds }: {
  model: DesignModel; q: Question; amenityTag: string; setAmenityTag: (t: string) => void; encKinds: 'pc' | 'co'; setEncKinds: (k: 'pc' | 'co') => void;
}) {
  if (q === 3) return <span className="seg small" aria-label="amenity">{model.static.amenity.map((a) => <button key={a.tag} className={amenityTag === a.tag ? 'on' : ''} onClick={() => setAmenityTag(a.tag)}>{amenityLabel(a.tag)}</button>)}</span>;
  if (q === 4) return <span className="seg small" aria-label="encounter kind"><button className={encKinds === 'pc' ? 'on' : ''} onClick={() => setEncKinds('pc')}>planned + chance</button><button className={encKinds === 'co' ? 'on' : ''} onClick={() => setEncKinds('co')}>co-presence</button></span>;
  return null;
}

/** Legend under the plan for a question view: what to read (R2F6h); the method behind a "how computed" toggle. */
export function DesignLegend({ model, q, amenityTag, encKinds, encMax }: {
  model: DesignModel; q: Question; amenityTag: string; encKinds: 'pc' | 'co'; encMax?: number;
}) {
  const sc = q === 1 || q === 3 ? walkScale(walkValues(model, q, amenityTag)) : null;
  const walk = (what: string) => sc && (
    <span className="lg">dot = {what} [s]{sc.colours.map((c, i) => <span key={c + i}><i className="dot" style={{ background: c }} />{sc.labels[i]}</span>)}<span className="muted">darker = farther</span></span>
  );
  const groups = q === 1 ? [...new Map(model.plan.levels.flatMap((l) => coreGroups(model.plan, l.id)).map((g) => [g.key, g])).values()] : [];
  const rooms = q === 3 ? model.plan.rooms.filter((r) => r.tag === amenityTag) : [];
  const v = model.config.parameters.speed.free_mean_mps;
  const how = q === 1 ? `route length ÷ ${v} m/s on the walk grid (A* + string pulling) · plan geometry, no seed variance · margin boxes: per core group, lift wait measured over ${model.n} seed${model.n > 1 ? 's' : ''} · bins = quintiles of this run's desks · isochrones not drawn (no walk-time field per cell in the UI model)`
    : q === 2 ? `lift bank = one glyph, a bar per car (height ∝ person-seconds lost) · other elements: circle area ∝ person-seconds lost queueing ${perRun(model.config)} (in free flow nobody waits) · colour = mean longest queue (light 0 → dark ≥ 5) · ${seedsNote(model)} · ${windowOf(model)}`
    : q === 3 ? `walk = route length ÷ ${v} m/s; ↕ = changes level (stair at its climb speed, lift incl. the expected wait 0.55 × interval) · outline = rooms of that tag, callout = peak people over N seeds vs capacity (spec §1.4) · bins = quintiles of this run's desks`
    : `squares = 1 m × 1 m cells at true scale, mean count over ${model.n} seed${model.n > 1 ? 's' : ''}, square-root colour scale · ${windowOf(model)}`;
  return (
    <div className="legendbar design">
      {q === 1 && <>{walk('walk to nearest core')}<span className="lg">tint = which core is nearest{groups.map((g) => <span key={g.key}><i className="sw" style={{ background: g.colour, opacity: 0.55 }} />{g.name}</span>)}</span><span className="lg muted">read: dark dots far from any ring are the desks a new stair or core would help; boxes at the side give each core's numbers</span></>}
      {q === 2 && <span className="lg muted">read: the bigger and darker a circle, the more time people lose queueing there; click a circle for its numbers</span>}
      {q === 3 && <>
        {walk(`walk to nearest ${amenityLabel(amenityTag)}`)}
        <span className="lg">tint = which room is nearest{rooms.map((r, i) => <span key={r.id}><i className="sw" style={{ background: CATCH[i % CATCH.length], opacity: 0.55 }} />{displayName(r)}</span>)}</span><span className="lg muted">read: dark dots are the desks farthest from it; the callout under each room says how full it gets at its peak</span>
      </>}
      {q === 4 && <>
        <span className="lg"><span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${(encKinds === 'pc' ? RAMP.orange : RAMP.blue).join(',')})` }} /><span>{fmt(encMax ?? 0, 1)} per 1 m² cell {perRun(model.config)}</span></span>
        <span className="lg muted">read: darker squares are where people {encKinds === 'pc' ? 'meet (planned or by chance)' : 'work side by side'} most</span>
      </>}
      <span className="lg chip">#5 +1 = pin 5 and 1 more here (click to fan out)</span>
      <details className="how"><summary>how computed</summary><p>{how}</p></details>
    </div>
  );
}
