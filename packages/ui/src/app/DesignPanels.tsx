// Findings panel, question panels and the on-plan legends of the design review (P6 rework).
// P6 visual review round 5: model notes (artefact chips) under their own fold after the real findings, levers hidden
// (R5-FIX1c); cards that look clickable with a "→ on plan" link and the click hint above the list (R5-FIX4a); the worst
// element named in the Q2 table (R5-FIX1a); a Q2 size key and a "+N" legend button that fans the chip out (R5-FIX1b,
// R5-FIX3); plain words, no spec sections or source codes on first read (R5-FIX9).
import { useState, type ReactNode } from 'react';
import { fmt } from '../charts/core';
import { formatMeanCI } from '../charts/format';
import { OVER_NOTE, overUtilised } from '../charts/MetricTiles';
import { CATCH, catchLetter, coreGroupLines, coreGroups, MAX_TINTED, q2Radius, WALK_BINS_S, walkScaleFor, walkValues } from '../layers/design';
import { RAMPS } from '../view/theme';
import { displayName, levelName } from './names';
import { clockOf, exitWords, perRun, pinLabel, PS, whyText, type Finding } from './design/findings';
import { Glossed } from './Glossary';
import { ConfidenceChip } from './ConfidenceChip';
import { findingConfidence } from './design/confidence';
import { amenityLabel, designElements, PER_PERSON_HOUR_HOW, PER_PH, QUESTIONS, seatedTag, worstElement, type DesignModel, type MetricDef, type Question } from './design/model';
import { type Stat } from './design/stats';
import { plainSource, Q4_INTERIM, THRESHOLDS } from './design/thresholds';
import { GEOMETRY_LABEL, PROVISIONAL, QUICK_LABEL, WAITING, type Tier } from './design/stage';

export const windowOf = (m: DesignModel) => `${clockOf(m.config, 0)}–${clockOf(m.config, m.config.run.duration_s ?? 0)}`;
const seedsNote = (m: DesignModel) => (m.n > 1 ? `average over ${m.n} simulated days, range ± (95 %) [days ${m.seeds.join(', ')}]` : m.n === 1 ? `1 simulated day (no range)` : GEOMETRY_LABEL);
/** The tier line of the findings rail and the question panels (owner decision 2026-10-20). */
const tierNoteOf = (m: DesignModel, tier: Tier | undefined, waiting: string) => (tier === 'geometry' ? `${GEOMETRY_LABEL} · queues, crowding, encounters, café occupancy and utilisation: ${waiting}`
  : tier === 'quick' ? `${QUICK_LABEL} · verdicts that need the range are provisional` : seedsNote(m));

export function metricText(d: MetricDef, s: Stat | undefined) {
  if (!s) return '—';
  return formatMeanCI(s, d.unit, d.scale ?? 1) + (d.kind === 'geometry' ? ' · geometry' : '');
}

/** Certainty pills in plain words (R2F10e). */
export const CERT: Record<Finding['certainty'], string> = { clear: 'reliable (all runs agree)', 'within noise': 'too small to tell', geometry: 'measured from the drawing', 'single seed': 'one run only (no spread)', note: 'note', 'model flag': 'model flag' };

/** The click hint over the findings list (R5-FIX4a). */
export const FINDING_HINT = 'Click a finding to zoom the plan to it';

/** A finding card. On a question tab (`byQuestion`) it reads "Q1-2" with the overall rank small and grey ("overall #9 of
 *  10"); with every question listed by rank it reads "#9" (R4-FIX2b). "Why flagged?" is a sentence with the threshold in
 *  words; sources sit under "how computed" in plain words (R4-FIX2c/d, R5-FIX9). A model note hides its lever (R5-FIX1c). */
export function FindingCard({ f, selected, onSelect, byQuestion = false, total, provisional = false, model }: { f: Finding; selected: string | null; onSelect: (f: Finding) => void; byQuestion?: boolean; total?: number;
  /** Quick look (owner decision 2026-10-20): a one-seed certainty or materiality call is provisional until the N-day set. */ provisional?: boolean;
  /** The card's model (confidence label: room tags, desk policy; owner decision 2026-10-20). */ model?: DesignModel }) {
  const prov = provisional && f.certainty === 'single seed';
  const conf = findingConfidence(f, model);
  const src = f.thresholds.map((k) => `${THRESHOLDS[k].meaning} — source: ${plainSource(THRESHOLDS[k].source)}`).join('\n');
  return (
    <li className={`${f.id === selected ? 'on' : ''}${f.artefact ? ' note' : ''}${conf.cls === 'artefact' ? ' conf-grey' : ''}`} data-confidence={conf.cls}>
      <button className="finding" onClick={() => onSelect(f)} title={f.pin ? 'zoom the plan to this finding' : 'no single location: opens its evidence'}>
        <span className="rank" title={byQuestion ? `Q${f.q} finding ${f.qn ?? '–'}` : 'rank over all four questions'}>{pinLabel(f, byQuestion)}</span>
        <span className="body">
          <span className="qtag">Q{f.q} · {QUESTIONS[f.q].title}{byQuestion && f.rank ? <span className="overall"> overall #{f.rank}{total ? ` of ${total}` : ''}</span> : null}{f.artefact ? <span className="artefact" title="a model artefact or assumption, not a result of the plan"> · {f.artefact}</span> : null}</span>
          <span className="text"><Glossed text={f.text} /></span>
          <span className="meta"><b><Glossed text={f.number} /></b> <i className={`cert c-${prov ? 'provisional' : f.certainty.replace(/\s/g, '-')}`}>{prov ? PROVISIONAL : CERT[f.certainty]}</i> <ConfidenceChip c={conf} />{f.pin ? <span className="onplan" aria-hidden> → on plan</span> : null}</span>
          {!f.artefact && (f.noLever ? <span className="lever none">{prov && f.immaterial ? 'Provisional: ' : ''}{f.noLever}</span> : <span className="lever">Lever{prov ? ' (provisional)' : ''}: {f.lever}</span>)}
        </span>
      </button>
      <details className="why">
        <summary>why flagged?</summary>
        <span className="src" title={src || undefined}>{whyText(f)}</span>
        <details className="how"><summary>how computed</summary>
          <span className="src">{f.thresholds.map((k) => `${THRESHOLDS[k].meaning}: ${THRESHOLDS[k].value} ${THRESHOLDS[k].unit} (${plainSource(THRESHOLDS[k].source)})`).join('; ')}{f.thresholds.length ? ' · ' : ''}{f.how ? `${f.how} · ` : ''}evidence: {f.evidence.replace(/^ev-/, '')} section of the drawer</span>
        </details>
      </details>
      {f.members && (
        <details className="members">
          <summary>{f.members.length} elements in this card</summary>
          <ul>{f.members.map((x) => <li key={x.id}><Glossed text={x.text} /> <i className={`cert c-${x.certainty.replace(/\s/g, '-')}`}>{CERT[x.certainty]}</i></li>)}</ul>
        </details>
      )}
    </li>
  );
}

/** Real findings, then the model notes (artefact chips) under a collapsed "Model notes (not design findings)" fold
 *  (R5-FIX1c). */
function CardList({ fs, selected, onSelect, byQuestion, total, provisional, model }: { fs: readonly Finding[]; selected: string | null; onSelect: (f: Finding) => void; byQuestion?: boolean; total?: number; provisional?: boolean; model?: DesignModel }) {
  // A finding that needs no change ("≈ at the limit … no lever") is a green Pass chip, not a numbered card (UX loop 1, R2d).
  const real = fs.filter((f) => !f.artefact && !f.noLever), passes = fs.filter((f) => !f.artefact && f.noLever), notes = fs.filter((f) => f.artefact);
  const open = notes.some((f) => f.id === selected);
  return (
    <>
      <ol>{real.map((f) => <FindingCard key={f.id} f={f} selected={selected} onSelect={onSelect} byQuestion={byQuestion} total={total} provisional={provisional} model={model} />)}</ol>
      {passes.length > 0 && (
        <ul className="passes" aria-label="checks that pass">
          {passes.map((f) => (
            <li key={f.id}>
              <button className={`passchip${f.id === selected ? ' on' : ''}`} onClick={() => onSelect(f)} title={`${f.text} ${f.noLever ?? ''}`.trim()}>
                <b>✓ Pass</b> · Q{f.q} · {passText(f)}{provisional && f.certainty === 'single seed' ? ' (provisional)' : ''}
              </button>
            </li>
          ))}
        </ul>
      )}
      {notes.length > 0 && (
        <details className="modelnotes" open={open || undefined}>
          <summary>Model notes (not design findings) ({notes.length})</summary>
          <ol>{notes.map((f) => <FindingCard key={f.id} f={f} selected={selected} onSelect={onSelect} byQuestion={byQuestion} total={total} provisional={provisional} model={model} />)}</ol>
        </details>
      )}
    </>
  );
}

/** Findings rail (P6 review round 1, A4 / V3): the active question's findings first, the rest folded under "Other
 *  questions"; each card keeps its rank over all questions. `q` null (Flow, Replay) lists every finding by rank, folded
 *  under a collapsed "Design findings (n)" (R2F6b). The App keeps the selected card at the top of the rail (R2F7c). */
export function FindingsPanel({ model, findings, selected, onSelect, q, collapsed, tier, waiting = WAITING, heading }: { heading?: string; model: DesignModel; findings: readonly Finding[]; selected: string | null; onSelect: (f: Finding) => void; q: Question | null; collapsed?: boolean;
  /** Result tier (owner decision 2026-10-20); undefined = the full set (A/B, tests). */ tier?: Tier; waiting?: string }) {
  const prov = tier === 'quick';
  const [all, setAll] = useState(false);
  const flat = q === null || all;
  const mine = flat ? findings : findings.filter((f) => f.q === q), rest = flat ? [] : findings.filter((f) => f.q !== q);
  if (collapsed) return (
    <details className="panel findings folded">
      <summary>{heading ?? 'Design findings'} ({findings.filter((f) => !f.artefact).length}{findings.some((f) => f.artefact) ? ` + ${findings.filter((f) => f.artefact).length} model notes` : ''})</summary>
      <p className="hint">{FINDING_HINT}</p>
      <p className="sub">{tierNoteOf(model, tier, waiting)}</p>
      <CardList fs={findings} selected={selected} onSelect={onSelect} provisional={prov} model={model} />
    </details>
  );
  const byQ = !flat;
  return (
    <section className="panel findings">
      <header>
        <h3>{q === null ? 'Findings, ranked' : <>Findings · Q{q} {QUESTIONS[q].title}</>}</h3>
        <p className="sub">{findings.length} finding{findings.length === 1 ? '' : 's'} over all questions{tier === 'geometry' ? '' : ` · whole run ${windowOf(model)}`} · walk times at the mean free speed {model.config.parameters.speed.free_mean_mps} m/s</p>
        <p className={`tierline t-${tier ?? 'full'}`} data-tier={tier ?? 'full'}>{tierNoteOf(model, tier, waiting)}</p>
        {q !== null && <label className="checks"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />show all, by rank</label>}
      </header>
      {findings.length > 0 && <p className="hint">{FINDING_HINT}</p>}
      {!findings.length && <p className="muted">{tier === 'geometry' ? `No plan-geometry rule flagged anything; behaviour findings: ${waiting}.` : 'No metric crossed a finding threshold. The question panels below still show every number.'}</p>}
      {findings.length > 0 && !mine.length && <p className="muted">{tier === 'geometry' && (q === 2 || q === 4) ? `Q${q} findings need the simulated day: ${waiting}.` : `No Q${q} metric crossed a finding threshold; the Q${q} panel below shows every number.`}</p>}
      <CardList fs={mine} selected={selected} onSelect={onSelect} byQuestion={byQ} total={findings.length} provisional={prov} model={model} />
      {rest.length > 0 && (
        <details className="others">
          <summary>Other questions ({rest.length})</summary>
          <CardList fs={rest} selected={selected} onSelect={onSelect} byQuestion total={findings.length} provisional={prov} model={model} />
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

export function QuestionPanel({ model, q, tier, waiting = WAITING }: { model: DesignModel; q: Question;
  /** Result tier (owner decision 2026-10-20): on the geometry tier the behaviour rows read "waiting for simulation". */ tier?: Tier; waiting?: string }) {
  const Q = QUESTIONS[q], defs = model.defs.filter((d) => d.q === q), per = perRun(model.config);
  const geo = tier === 'geometry', wait = <span className="muted waitingsim">{waiting}</span>;
  const worst = q === 2 ? worstElement(model) : null;
  const hours = fmt((model.config.run.duration_s ?? 0) / 3600, 0);
  return (
    <section className="panel question">
      <header><h3>Q{q} · {Q.title}</h3><p className="sub">{Q.ask} Levers: {Q.lever}.</p>{tier && tier !== 'full' && <p className={`tierline t-${tier}`} data-tier={tier}>{tierNoteOf(model, tier, waiting)}</p>}</header>
      <Table head={['metric', 'value', 'window']} rows={defs.filter((d) => model.metrics[d.key] || (geo && d.kind === 'run')).map((d) => {
        const s = model.metrics[d.key];
        if (d.multiLevel && model.people.levels === 1) return [d.label, <span className="muted">n/a: single level modelled</span>, d.window];
        if (!s) return [d.label, wait, d.window];
        const flag = overUtilised(d.key, s.mean);
        // The worst element is named (R5-FIX1a): the same element and number as the Q2 Answer and pin Q2-1.
        const lab = d.key === 'queue_delay_worst_ps' && worst ? `${d.label} (${worst.name})` : d.label;
        return [<>{lab}{d.chip ? <i className="chip-desc"> {d.chip}</i> : null}</>, <span className={flag ? 'flag' : d.info ? 'muted' : ''} title={flag ? OVER_NOTE : d.info ? 'informational: not a finding, no ranking' : undefined}>{metricText(d, s)}{flag ? ' ⚠' : ''}</span>, d.kind === 'geometry' ? d.window : `${d.window} ${windowOf(model)}`];
      })} />
      {q === 1 && <Table head={['level', 'desks', 'to core: mean', 'busiest 10 % of desks', 'max', 'cross the plate']} rows={model.static.core.levels.map((l) => [l.level, l.anchors, `${fmt(l.core_s.mean, 1)} s · ${fmt(l.core_m.mean, 1)} m`, `${fmt(l.core_s.p90, 1)} s`, `${fmt(l.core_s.max, 1)} s`, `${fmt(100 * l.crosses_plate_share, 0)} %`])} />}
      {/* Egress: metres to the nearest exit-stair door vs NBC / VBBL 3.4.2.5. */}
      {q === 1 && model.static.core.levels.some((l) => l.exit_m?.n) && <Table head={['level', `to ${exitWords(model.plan)}: mean`, 'busiest 10 %', 'farthest', `over ${THRESHOLDS.egress_travel_m_sprinklered.value} m (sprinklered, the verdict)`, `over ${THRESHOLDS.egress_travel_m.value} m (unsprinklered)`]}
        rows={model.static.core.levels.filter((l) => l.exit_m?.n).map((l) => { const rs = model.static.core.rows.filter((r) => r.level === l.level && r.exit); const over = (lim: number) => rs.filter((r) => r.exit!.m > lim).length; const o45 = over(THRESHOLDS.egress_travel_m_sprinklered.value);
          return [l.level, `${fmt(l.exit_m!.mean, 1)} m`, `${fmt(l.exit_m!.p90, 1)} m`, `${fmt(l.exit_m!.max, 1)} m`, <span className={o45 ? 'flag' : ''}>{o45}{o45 ? ' ⚠' : ' ✓'}</span>, over(THRESHOLDS.egress_travel_m.value)]; })} />}
      {/* Levels without desks rank every dwell place (spec §11, step 1): one row per level, then each place. */}
      {q === 1 && (model.static.places ?? []).some((p) => p.exit) && <Table head={['level · dwell place (no desks on the level)', `to ${exitWords(model.plan)}`, 'via', `over ${THRESHOLDS.egress_travel_m_sprinklered.value} m`]}
        rows={(model.static.places ?? []).filter((p) => p.exit).sort((a, b) => b.exit!.m - a.exit!.m).map((p) => [`${levelName(model.plan, p.level)} · ${p.target} (${p.type})`, `${fmt(p.exit!.m, 1)} m`, `${p.exit!.ref} · ${p.exit!.door}`, p.exit!.m > THRESHOLDS.egress_travel_m_sprinklered.value ? <span className="flag">over ⚠</span> : '✓'])} />}
      {q === 1 && model.static.core.levels.some((l) => l.exit_m?.n) && <p className="sub">Travel distance = walk-grid route from each desk (each dwell place on a level without desks) to the nearest exit — a door of an exit stair, or a street exit (an entrance with exit on, the default for a street entrance) — compared with NBC / VBBL 3.4.2.5: {THRESHOLDS.egress_travel_m_sprinklered.value} m in a sprinklered building (the verdict; sprinklered assumed) and {THRESHOLDS.egress_travel_m.value} m without. Desks over the limit are ringed on the plan.</p>}
      {q === 2 && geo && <p className="muted waitingsim">Queues and time held in a crowd: {waiting}.</p>}
      {q === 2 && !geo && (model.elements.length
        ? <Table head={['element (a lift bank counts as one)', `${PS} lost ${per}`, 'waits', 'longest queue', 'when']} rows={designElements(model).filter((e) => e.delay.mean > 0).map((e) => [`${e.name}${e.members.length > 1 ? ` (${e.members.length} cars)` : ''}`, formatMeanCI(e.delay, ''), fmt(e.members.reduce((s, x) => s + x.waits.mean, 0), 1), e.worst_queue, Number.isFinite(e.worst_queue_t) ? clockOf(model.config, e.worst_queue_t) : '—'])} />
        : <p className="muted">Nobody queued at a door, stair, lift or service point in any seed.</p>)}
      {/* Held in a crowd: stopped by a full spot, by zone, per person who arrived. */}
      {q === 2 && !geo && (model.held?.length
        ? <Table head={['zone (room)', 'held per person who arrived', `${PS} held ${per}`]} rows={model.held.filter((z) => z.stat.mean > 0).slice(0, 8).map((z) => [z.name, formatMeanCI(z.perPerson, 's'), formatMeanCI(z.stat, '')])} />
        : model.held ? <p className="muted">Nobody was held in a crowd (stopped by a full spot) in any seed.</p> : <p className="muted">Held-in-a-crowd time is not in this run set (restored from an older cache): re-run to see it.</p>)}
      {q === 3 && <>
        <Table head={['amenity', 'rooms', 'walk: mean', 'busiest 10 % of desks', 'change level']} rows={model.static.amenity.map((a) => [amenityLabel(a.tag), a.rooms.length, `${fmt(a.s.mean, 1)} s · ${fmt(a.m.mean, 1)} m`, `${fmt(a.s.p90, 1)} s`, `${fmt(100 * a.other_level_share, 0)} %`])} />
        {geo ? <p className="muted waitingsim">How full each room gets (peak people vs places): {waiting}.</p> : <Table head={['room', 'kind', 'peak people', 'capacity', 'peak ÷ capacity']} rows={model.crowd.filter((c) => !c.circulation && c.peak.mean > 0).sort((a, b) => b.peak.mean / (b.capacity || 1) - a.peak.mean / (a.capacity || 1)).map((c) => [displayName(model.plan.rooms.find((r) => r.id === c.room), c.room), amenityLabel(c.tag), formatMeanCI(c.peak, '', 1, 'people'), c.capacity, c.capacity > 0 ? (seatedTag(c.tag) ? <span className={c.peak.mean > c.capacity ? 'flag' : ''}>{fmt((100 * c.peak.mean) / c.capacity, 0)} %{c.peak.mean > c.capacity ? ' ⚠' : ''}</span> : <span className="muted" title="building-code occupant load, not a use capacity (assumption)">{fmt((100 * c.peak.mean) / c.capacity, 0)} % (load, not seats)</span>) : '—'])} />}
      </>}
      {q === 4 && geo && <p className="muted waitingsim">Where encounters start: {waiting}.</p>}
      {q === 4 && !geo && <Table head={['where', 'planned', 'chance', 'sitting near each other']} rows={(['circulation', 'workspace', 'amenity', 'meeting', 'other'] as const).map((k) => {
        const v = (kind: 'planned' | 'chance' | 'copresence') => fmt(model.runs.reduce((s, r) => s + r.encounters.by_category[k][kind], 0) / model.n, 1);
        return [k === 'circulation' ? 'corridors' : k, v('planned'), v('chance'), v('copresence')];
      })} />}
      {q === 4 && !geo && <p className="sub">Encounters {per}, mean over {model.n} seed{model.n > 1 ? 's' : ''}, counted where they started.</p>}
      {(q === 4 || q === 2) && <details className="how"><summary>how computed</summary>
        {q === 4 && <p>An encounter is two people within 1.5 m, facing each other, for at least 20 s, counted where it started. A candidate (someone walking past) is not an encounter. "Sitting near each other" is the co-presence kind; its share depends on desk pitch vs the 1.5 m radius, so it carries no verdict. The headline is planned + chance encounters outside the WCs per person per hour ; the A/B verdict sits on its density-adjusted form (÷ people per 100 m², {Q4_INTERIM}). {PER_PERSON_HOUR_HOW(Number(hours))} Rows in {PER_PH}.</p>}
        {q === 2 && <p>Held in a crowd = time a person stands still because the next 1 m density cell is full (not a formal queue), sampled at every recorded frame ({model.config.run.record_every_steps * model.config.run.dt_s} s), by the room of the spot; per person = ÷ people who arrived. It is ranked with the queueing elements by person-seconds.</p>}
        {q === 2 && <p>Time lost = person-seconds spent queueing (10 people waiting 3 s each = 30 person-seconds). The worst element is the one with the highest mean over the seeds, a lift bank counted as one element with its cars summed (interim definition); the evidence drawer also gives the worst element of each run, which varies by seed.</p>}
      </details>}
    </section>
  );
}

/** Q3 amenity and Q4 encounter-kind switches, in the layer bar next to 2D / 3D (R2F7d). A finding about a room kind
 *  that has no button (private office) adds a highlighted one (R5-FIX2). */
export function QControls({ model, q, amenityTag, setAmenityTag, encKinds, setEncKinds, extraTag }: {
  model: DesignModel; q: Question; amenityTag: string; setAmenityTag: (t: string) => void; encKinds: 'pc' | 'co'; setEncKinds: (k: 'pc' | 'co') => void;
  /** A tag set by a finding click that is not one of the amenity buttons (R5-FIX2): "private office (from finding Q3-1)". */
  extraTag?: { tag: string; label: string } | null;
}) {
  if (q === 3) return (
    <span className="seg small" aria-label="amenity">
      {model.static.amenity.map((a) => <button key={a.tag} className={amenityTag === a.tag ? 'on' : ''} onClick={() => setAmenityTag(a.tag)}>{amenityLabel(a.tag)}</button>)}
      {extraTag && !model.static.amenity.some((a) => a.tag === extraTag.tag) && <button className={`extra${amenityTag === extraTag.tag ? ' on' : ''}`} onClick={() => setAmenityTag(extraTag.tag)} title="set by a finding click: rooms of this kind outlined with how full each gets">{extraTag.label}</button>}
    </span>
  );
  if (q === 4) return <span className="seg small" aria-label="encounter kind"><button className={encKinds === 'pc' ? 'on' : ''} onClick={() => setEncKinds('pc')}>planned + chance</button><button className={encKinds === 'co' ? 'on' : ''} onClick={() => setEncKinds('co')}>sitting near each other</button></span>;
  return null;
}

/** Legend under the plan for a question view: what to read (R2F6h); the method behind a "how computed" toggle.
 *  Round 3: fixed absolute walk bins with a "relative to this plan" toggle (R3-FIX8c); core chips that highlight a
 *  catchment and open its row (R3-FIX1e); WCs masked on Q4 with a toggle and a p98 scale top (R3-FIX7); the "+N" line
 *  generated from a cluster actually drawn (R3-FIX1c). Round 5: the "+N" line is a button that fans the chip out
 *  (R5-FIX3); a Q2 size key (R5-FIX1b); the 3D hint is said once, under the plan (R5-FIX4c). */
export function DesignLegend({ model, q, amenityTag, encKinds, encMax, clusterHint, onFanOut, relBins, setRelBins, hiCore, setHiCore, showWc, setShowWc, dim3d, people, waiting }: {
  model: DesignModel; q: Question; amenityTag: string; encKinds: 'pc' | 'co'; encMax?: number; clusterHint?: string;
  /** Fan out the "+N" chip the legend line names (R5-FIX3). */ onFanOut?: () => void;
  relBins?: boolean; setRelBins?: (on: boolean) => void; hiCore?: string | null; setHiCore?: (k: string | null) => void;
  showWc?: boolean; setShowWc?: (on: boolean) => void; dim3d?: boolean;
  /** "people at 09:40 (seed 1)" while the people are shown on the question tab (R4-FIX1d). */ people?: string;
  /** Geometry tier (owner decision 2026-10-20): what the simulated parts of the legend wait for. */ waiting?: string;
}) {
  const sc = q === 1 || q === 3 ? walkScaleFor(walkValues(model, q, amenityTag), q, relBins) : null;
  const hasWalk = q === 3 ? model.static.amenity.some((a) => a.tag === amenityTag) : true;
  const walk = (what: string) => sc && hasWalk && (
    <span className="lg">dot = {what} [s]{sc.colours.map((c, i) => <span key={c + i}><i className="dot" style={{ background: c }} />{sc.labels[i]}</span>)}<span className="muted">darker = farther</span>
      {setRelBins && <label className="checks" title="off: the same absolute breaks in every plan (comparable); on: quintiles of this plan's desks"><input type="checkbox" checked={!!relBins} onChange={(e) => setRelBins(e.target.checked)} />relative to this plan (quantiles)</label>}</span>
  );
  const groups = q === 1 ? [...new Map(model.plan.levels.flatMap((l) => coreGroups(model.plan, l.id)).map((g) => [g.key, g])).values()] : [];
  const hiRow = q === 1 && hiCore ? coreGroupLines(model, hiCore) : null;
  const rooms = q === 3 ? model.plan.rooms.filter((r) => r.tag === amenityTag) : [];
  const v = model.config.parameters.speed.free_mean_mps;
  const bins = relBins ? "bins = quintiles of this plan's desks" : `bins = fixed absolute breaks (${q === 1 ? WALK_BINS_S.core.join(' / ') : WALK_BINS_S.amenity.join(' / ')} s), the same in every plan`;
  const how = q === 1 ? `route length ÷ ${v} m/s on the walk grid (A* + string pulling) · plan geometry, no seed variance · margin boxes: per core group (grey tint + letter), lift wait from the lift model (0.55 × the assumed dispatch interval + car capacity) ${waiting ? `— ${waiting}` : `over ${model.n} seed${model.n > 1 ? 's' : ''}`}, not a plan result · ${bins} · isochrones not drawn (no walk-time field per cell in the UI model)`
    : q === 2 ? `one circle per element, a lift bank counted as one (its cars summed; a bar per car inside it when zoomed in) · circle size ∝ ${PS} lost queueing ${perRun(model.config)}, one scale for every element (in free flow nobody waits) · colour = mean longest queue (light 0 → dark ≥ 5) · callouts: the top 5 by time lost, in the right-hand gutter · ${seedsNote(model)} · ${windowOf(model)}`
    : q === 3 ? `walk = route length ÷ ${v} m/s; ↕ = changes level (stair at its climb speed, lift incl. the expected wait 0.55 × interval) · outline = rooms of that kind${rooms.length > MAX_TINTED ? ` (more than ${MAX_TINTED}: named, not tinted)` : ', grey tint + letter = nearest room'}, callout = ${waiting ? `peak people vs places — ${waiting}` : `peak people over ${model.n} seed${model.n > 1 ? 's' : ''} vs places`} · ${bins}`
    : `squares = 1 m × 1 m cells at true scale, mean count over ${model.n} seed${model.n > 1 ? 's' : ''} ${perRun(model.config)}, square-root colour scale, top = 98th percentile of the cells outside WCs (cells above it in the end colour) · ${showWc ? 'WCs shown: ' : 'WC rooms hatched and left out: '}the WC fallback point (no stall targets) gathers people, so WCs are not modelled reliably · ${windowOf(model)}`;
  // Q2 size key (R5-FIX1b): the circle the plan draws for these person-seconds, on the plan's own scale.
  const worst = q === 2 ? worstElement(model) : null;
  const keyVals = worst ? [...new Set([0.1, 0.5, 1].map((u) => niceRound(u * worst.delay.mean)).filter((x) => x > 0))] : [];
  const read = (t: string) => (dim3d ? null : <span className="lg muted">{t}</span>);
  return (
    <div className="legendbar design">
      {q === 1 && <>{walk('walk to nearest core')}
        <span className="lg">grey tint + letter = which core is nearest{groups.map((g) => <button key={g.key} className={`chipbtn${hiCore === g.key ? ' on' : ''}`} title={hiCore === g.key ? 'click again to show every catchment' : `highlight ${g.name}'s catchment and show its numbers`} onClick={() => setHiCore?.(hiCore === g.key ? null : g.key)}><i className="letter">{g.letter}</i><i className="sw" style={{ background: g.colour }} />{g.name.replace(/^[A-Z] · /, '')}</button>)}</span>
        {hiRow && <span className="lg legendpop" role="note"><b>{hiRow.name}</b>{hiRow.lines.map((l) => <span key={l}>{l}</span>)}<button className="ghost inline" onClick={() => setHiCore?.(null)}>show all cores</button></span>}
        {read('read: dark dots far from any ring are the desks a new stair or core would help; click a dot, a box at the side or a core chip for its numbers')}</>}
      {q === 2 && <>
        {keyVals.length > 0 && <span className="lg sizekey" aria-label="circle size key">circle size = {PS} lost {perRun(model.config)}{keyVals.map((x) => { const d = 2 * q2Radius(x, worst?.delay.mean ?? 1); return <span key={x}><i className="szc" style={{ width: d, height: d }} />{fmt(x, 0)}</span>; })}</span>}
        {read('read: the bigger and darker a circle, the more time people lose queueing there; click a circle or a box at the side for its numbers')}</>}
      {q === 3 && <>
        {walk(`walk to nearest ${amenityLabel(amenityTag)}`)}
        {!hasWalk && <span className="lg muted">walk times are computed for shared amenities only; {amenityLabel(amenityTag)} rooms are outlined with how full each gets</span>}
        {rooms.length <= MAX_TINTED && hasWalk
          ? <span className="lg">grey tint + letter = which room is nearest{rooms.map((r, i) => <span key={r.id}><i className="letter">{catchLetter(i)}</i><i className="sw" style={{ background: CATCH[i % CATCH.length] }} />{displayName(r)}</span>)}</span>
          : <span className="lg muted">{rooms.length} rooms of this kind: outlined and named on the plan, not tinted</span>}
        {read('read: dark dots are the desks farthest from it; click a dot for its walk; the callout under each room says how full it gets at its peak')}
      </>}
      {q === 4 && <>
        <span className="lg">{encKinds === 'pc' ? 'planned + chance encounters' : 'sitting near each other'} <span>0</span><i className="ramp" style={{ background: `linear-gradient(90deg, ${RAMPS.encounters.join(',')})` }} /><span>≥ {fmt(encMax ?? 0, 1)} per 1 m² cell {perRun(model.config)}</span><span className="muted">(top = 98th percentile outside WCs)</span></span>
        <span className="lg">{!showWc && <><i className="sw hatch" />WC (hatched, left out)</>}{setShowWc && <label className="checks"><input type="checkbox" checked={!!showWc} onChange={(e) => setShowWc(e.target.checked)} />show WCs (not modelled reliably)</label>}</span>
        {read(`read: darker squares are where people ${encKinds === 'pc' ? 'meet (planned or by chance)' : 'sit near each other'} most; click a square for its numbers`)}
      </>}
      {people && <span className="lg"><i className="tick" />{people}</span>}
      {clusterHint && !dim3d && (onFanOut ? <button className="lg ghost linkish" onClick={onFanOut} title="fan the pins out on the plan">{clusterHint}</button> : <span className="lg muted">{clusterHint}</span>)}
      <details className="how"><summary>how computed</summary><p>{how}</p></details>
    </div>
  );
}

/** 1, 2 or 5 × a power of ten at or below v (size-key values). */
function niceRound(v: number): number {
  if (!(v > 0)) return 0;
  const p = 10 ** Math.floor(Math.log10(v)), k = v / p;
  return (k >= 5 ? 5 : k >= 2 ? 2 : 1) * p;
}

/** The short line of a Pass chip: the finding's sentence up to its first clause, and why no change is needed. */
function passText(f: Finding): string {
  const head = f.text.split(/[;:(]/)[0].trim().replace(/\.$/, '');
  const why = (f.noLever ?? '').replace(/,? so (the relative core rule carries )?no lever\.?$/, '').replace(/^≈ /, '≈ ').replace(/\.$/, '');
  return why ? `${head} — ${why}` : head;
}
