// Findings panel, question panels and the on-plan legends of the design review (P6 rework).
import type { ReactNode } from 'react';
import { fmt } from '../charts/core';
import { OVER_NOTE, overUtilised } from '../charts/MetricTiles';
import { WALK_COLOURS, walkBinLabels } from '../layers/design';
import { RAMP } from '../view/theme';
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

const CERT: Record<Finding['certainty'], string> = { clear: 'clear', 'within noise': 'within noise', geometry: 'geometry, exact', 'single seed': 'single seed', note: 'note', 'model flag': 'model flag' };

export function FindingsPanel({ model, findings, selected, onSelect }: { model: DesignModel; findings: readonly Finding[]; selected: string | null; onSelect: (f: Finding) => void }) {
  return (
    <section className="panel findings">
      <header>
        <h3>Findings, ranked</h3>
        <p className="sub">{findings.length} finding{findings.length === 1 ? '' : 's'} · whole run {windowOf(model)} · {seedsNote(model)} · walk times at the mean free speed {model.config.parameters.speed.free_mean_mps} m/s</p>
      </header>
      {!findings.length && <p className="muted">No metric crossed a finding threshold. The question panels below still show every number.</p>}
      <ol>
        {findings.map((f, i) => (
          <li key={f.id} className={f.id === selected ? 'on' : ''}>
            <button className="finding" onClick={() => onSelect(f)} title={f.pin ? 'zoom the plan to this pin' : 'no single location'}>
              <span className="rank">{i + 1}</span>
              <span className="body">
                <span className="qtag">Q{f.q} · {QUESTIONS[f.q].title}</span>
                <span className="text">{f.text}</span>
                <span className="meta"><b>{f.number}</b> <i className={`cert c-${f.certainty.replace(/\s/g, '-')}`}>{CERT[f.certainty]}</i>{f.pin ? <> · pin on {f.pin.level}</> : null}</span>
                <span className="lever">Lever: {f.lever}</span>
                {f.thresholds.length > 0 && <span className="src">Threshold: {f.thresholds.map((k) => `${k} = ${THRESHOLDS[k].value} ${THRESHOLDS[k].unit} (${THRESHOLDS[k].source})`).join('; ')}</span>}
              </span>
            </button>
          </li>
        ))}
      </ol>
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
        return [d.label, <span className={flag ? 'flag' : ''} title={flag ? OVER_NOTE : undefined}>{metricText(d, s)}{flag ? ' ⚠' : ''}</span>, d.kind === 'geometry' ? d.window : `${d.window} ${windowOf(model)}`];
      })} />
      {q === 1 && <Table head={['level', 'desks', 'to core: mean', 'slowest tenth', 'max', 'cross the plate']} rows={model.static.core.levels.map((l) => [l.level, l.anchors, `${fmt(l.core_s.mean, 1)} s · ${fmt(l.core_m.mean, 1)} m`, `${fmt(l.core_s.p90, 1)} s`, `${fmt(l.core_s.max, 1)} s`, `${fmt(100 * l.crosses_plate_share, 0)} %`])} />}
      {q === 2 && (model.elements.length
        ? <Table head={['element', `lost ${per}`, 'waits', 'longest queue', 'when']} rows={model.elements.map((e) => [e.label, fmtStat(e.delay, 'p·s'), fmt(e.waits.mean, 1), e.worst_queue, Number.isFinite(e.worst_queue_t) ? clockOf(model.config, e.worst_queue_t) : '—'])} />
        : <p className="muted">Nobody queued at a door, stair, lift or service point in any seed.</p>)}
      {q === 3 && <>
        <Table head={['amenity', 'rooms', 'walk: mean', 'slowest tenth', 'change level']} rows={model.static.amenity.map((a) => [amenityLabel(a.tag), a.rooms.length, `${fmt(a.s.mean, 1)} s · ${fmt(a.m.mean, 1)} m`, `${fmt(a.s.p90, 1)} s`, `${fmt(100 * a.other_level_share, 0)} %`])} />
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

/** Legend under the plan for a question view. */
export function DesignLegend({ model, q, amenityTag, setAmenityTag, encKinds, setEncKinds, encMax }: {
  model: DesignModel; q: Question; amenityTag: string; setAmenityTag: (t: string) => void; encKinds: 'pc' | 'co'; setEncKinds: (k: 'pc' | 'co') => void; encMax?: number;
}) {
  const bins = walkBinLabels();
  const walk = (what: string) => (
    <span className="lg">{what} [s]{WALK_COLOURS.map((c, i) => <span key={c}><i className="dot" style={{ background: c }} />{bins[i]}</span>)}</span>
  );
  const v = model.config.parameters.speed.free_mean_mps;
  return (
    <div className="legendbar design">
      {q === 1 && <>{walk('walk to nearest core')}<span className="lg muted">route length ÷ {v} m/s on the walk grid (A* + string pulling) · plan geometry, no seed variance · dashed line = which core is nearest (not the route) · stop labels: lift wait measured over {model.n} seed{model.n > 1 ? 's' : ''}</span></>}
      {q === 2 && <span className="lg muted">circle area ∝ person-seconds lost queueing {perRun(model.config)} (in free flow nobody waits) · colour = mean longest queue (light 0 → dark ≥ 5) · {seedsNote(model)} · {windowOf(model)}</span>}
      {q === 3 && <>
        <span className="seg small">{model.static.amenity.map((a) => <button key={a.tag} className={amenityTag === a.tag ? 'on' : ''} onClick={() => setAmenityTag(a.tag)}>{amenityLabel(a.tag)}</button>)}</span>
        {walk(`walk to nearest ${amenityLabel(amenityTag)}`)}
        <span className="lg muted">↕ = changes level (stair at its climb speed, lift incl. the expected wait 0.55 × interval) · green outline = rooms of that tag, with peak people over N seeds vs capacity (spec §1.4)</span>
      </>}
      {q === 4 && <>
        <span className="seg small"><button className={encKinds === 'pc' ? 'on' : ''} onClick={() => setEncKinds('pc')}>planned + chance</button><button className={encKinds === 'co' ? 'on' : ''} onClick={() => setEncKinds('co')}>co-presence</button></span>
        <span className="lg"><span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${(encKinds === 'pc' ? RAMP.orange : RAMP.blue).join(',')})` }} /><span>{fmt(encMax ?? 0, 1)} per 1 m² cell {perRun(model.config)}</span></span>
        <span className="lg muted">squares = 1 m × 1 m cells at true scale, mean count over {model.n} seed{model.n > 1 ? 's' : ''}, square-root colour scale · {windowOf(model)}</span>
      </>}
    </div>
  );
}
