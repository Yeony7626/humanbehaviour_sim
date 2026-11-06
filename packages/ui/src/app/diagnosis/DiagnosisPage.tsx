// Live plan review: one selected finding, its drawing and one suggested move.
// Ranking, evidence, confidence and all alternate moves remain available through
// the finding selector and disclosures. Every result comes from diagnosis/derive.ts.
import type { ReactNode } from 'react';
import type { Diagnosis, Header, Move, Problem, CurvePoint, ConfWord } from './derive';
import { fx, layoutNotDrawnOf } from './derive';
import { CONFIDENCE_LABEL, type Confidence } from '../design/confidence';
import { hhmm } from '../../charts/core';
import type { Plan } from '@behavior-sim/sim-core';
import type { VariantComparison } from './variantCards';
import { STATUS_TEXT, type CardCompare } from './compare';
import { PAIRING_TEXT, weakestPairing, type PairingLevel } from '../../whatif/pairing';
import { VariantPlan } from './VariantPlan';
import { cardWording, stageLabel, type Instability } from '../../fidelity/wording';
import { meterOf } from '../../fidelity/meter';
import { MeterChip, StageLabel, UnstableFlag } from '../../fidelity/FidelityChips';
import { hasEmptyPopulation } from './population';
import { floorGroups, floorNameOf } from '../../view/floors';

/** Stage of the numbers shown (fidelity dial, §11.6): k simulated days of the level's target. */
export interface DiagStage { k: number; target: number }

export interface DiagSide { key: 'self' | 'other'; /** "B · open-plan benching". */ name: string; diag: Diagnosis; header: Header; model?: { records: readonly { population?: { generated?: number } }[] } }

/** "**29 people**" → <b>29 people</b>. */
export function Rich({ text }: { text: string }) {
  const parts = text.split('**');
  return <>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : <span key={i}>{p}</span>))}</>;
}

const CONF_CLASS: Record<Confidence['cls'], string> = { geometry: 'geo', sourced: 'src', assumption: 'asm', artefact: 'art' };
function Chip({ c }: { c: Confidence }) {
  return <span className={`dchip ${CONF_CLASS[c.cls]}`} data-confidence={c.cls} title={c.tip}>{CONFIDENCE_LABEL[c.cls]}</span>;
}
function Robust({ r }: { r: Problem['robust'] }) {
  if (!r) return <span className="drob nt">robustness not checked yet (A/B → Check robustness)</span>;
  return <span className={`drob ${r.status === 'holds' ? 'ok' : r.status === 'depends' ? 'dep' : 'nt'}`}>{r.status === 'holds' ? '✓ ' : r.status === 'depends' ? '△ ' : ''}{r.text}</span>;
}
function Word({ w }: { w: ConfWord }) { return w ? <b className={`cw ${w}`}>{w}</b> : null; }

/** People in a room through the day, bars over the seat line (red = more people than seats). */
export function OccupancyChart({ curve, seats, start_s, duration_s }: { curve: readonly CurvePoint[]; seats: number; start_s: number; duration_s: number }) {
  const w = 300, h = 74, max = Math.max(seats * 1.6, ...curve.map((p) => p.n)), bw = w / Math.max(1, curve.length), y = (v: number) => h - (v / max) * h;
  const ticks = [9, 12, 15, 18].map((hr) => ({ hr, x: ((hr * 3600 - start_s) / duration_s) * w })).filter((t) => t.x > 0 && t.x < w);
  return (
    <svg className="dchart" viewBox={`0 -4 ${w} ${h + 18}`} width={w} height={h + 22} role="img" aria-label={`People in the room through the day against ${seats} seats`}>
      <line x1={0} x2={w} y1={y(seats)} y2={y(seats)} className="seatline" />
      <text x={w} y={y(seats) - 4} textAnchor="end">{seats} seats</text>
      {curve.map((p, i) => <rect key={i} x={i * bw + 0.5} y={y(p.n)} width={Math.max(0.5, bw - 1)} height={h - y(p.n)} className={p.n > seats ? 'over' : 'bar'}><title>{`${hhmm(start_s + p.t_s)}: ${fx(p.n, 1)} people`}</title></rect>)}
      <line x1={0} x2={w} y1={h} y2={h} className="axis" />
      {ticks.map((t) => <text key={t.hr} x={t.x} y={h + 12} textAnchor="middle">{t.hr}:00</text>)}
    </svg>
  );
}

function MoveRow({ mv, onTest }: { mv: Move; onTest: (m: Move) => void }) {
  return (
    <li>
      <div><b>{mv.title}</b><span className="eff">{mv.effect}</span></div>
      {mv.action?.kind === 'new-plan' ? <span className="newplan" data-testid="move-new-plan">{mv.action.note}</span>
        : mv.action && <button className="test" onClick={(e) => { e.stopPropagation(); onTest(mv); }}
        title={mv.action?.kind === 'suggest-layouts' ? 'Opens Suggest layouts: rule-generated options ranked by the simulation; nothing is applied until you pick one' : mv.action?.kind === 'element' ? 'Opens What-if with this element placed on the plan' : mv.action?.kind === 'plan-edit' ? `Opens What-if with this move as plan edits (template ${mv.action.template}); adjust its parameters there` : 'Opens What-if'}>{mv.action?.kind === 'suggest-layouts' ? 'Suggest layouts →' : 'Test this →'}</button>}
    </li>
  );
}

/** A card's line under a tier-2 variant: base → variant (person-min a day) and the §11.2 status. */
function VariantLine({ name, c, k, u }: { name: string; c: CardCompare; /** Paired days behind the status. */ k: number; u?: Instability }) {
  const pm = (v: number | null) => (v === null || !Number.isFinite(v) ? '–' : fx(v / 60));
  const ci = c.delta && Number.isFinite(c.delta.ci) ? ` (Δ ${c.delta.mean >= 0 ? '+' : '−'}${fx(Math.abs(c.delta.mean) / 60, 1)} ± ${fx(c.delta.ci / 60, 1)} person-min, ${c.delta.n} paired days)` : '';
  const w = cardWording(c, { k, unstable: !!u?.unstable });
  return <p className={`vstatus ${c.status.replace(/[^a-z]+/g, '-')}`} data-testid="card-variant-status" data-status={c.status} data-clearly={w.clearly || undefined}><span className="lbl">{name}</span>{pm(c.base)} → {pm(c.variant)} person-min a day · <b>{w.clearly ? 'clearly ' : ''}{STATUS_TEXT[c.status]}</b>{ci}<StageLabel label={w.label} /><UnstableFlag u={u} /></p>;
}

export function ProblemCard({ p, selected, onSelect, onFocus, onTest, start_s, duration_s, vs, plan, stage }: { p: Problem; selected: boolean; onSelect: (id: string) => void; onFocus?: (id: string) => void; onTest: (p: Problem, m: Move) => void; start_s: number; duration_s: number; vs?: { name: string; c: CardCompare; k: number; u?: Instability }; /** The card's plan (layout-not-drawn lines, spec 11.4.1). */ plan?: Plan; stage?: DiagStage }) {
  const lnd = plan ? layoutNotDrawnOf(plan, p) : [];
  // Fidelity dial (§11.6): geometry cards are exact (High, no stage); simulated cards carry the Draft label below 5 days.
  const exact = /^exact/.test(p.seeds), label = !exact && stage ? stageLabel(stage.k) : null;
  const meter = stage ? meterOf({ k: stage.k, target: stage.target, unstable: false, cls: exact ? 'geometry' : p.confidence.cls, robust: p.robust?.status }) : null;
  const [move, ...otherMoves] = p.moves;
  return (
    <article className={`dcard${selected ? ' sel' : ''}`} data-rank={p.rank} data-testid={`diag-card-${p.rank}`} aria-label={`Problem ${p.rank}: ${p.title}`}>
      <p className="finding-location"><span className="location-mark" aria-hidden="true" />{p.tag} · {plan ? floorNameOf(plan, p.level) : p.level}</p>
      <h3 className="move-title">{move?.title ?? 'Inspect this part of the plan'}</h3>
      {move?.effect && <p className="move-effect">{move.effect}</p>}
      <button className="study" onClick={() => (onFocus ?? onSelect)(p.id)}>Show me the area <span aria-hidden="true">→</span></button>
      {move?.action && (move.action.kind === 'new-plan'
        ? <p className="newplan" data-testid="move-new-plan">{move.action.note}</p>
        : <button className="test primary-move" onClick={() => onTest(p, move)}>{move.action.kind === 'suggest-layouts' ? 'Suggest layouts →' : 'Test this →'}</button>)}
      <div className="finding-certainty" aria-label="Evidence status">
        <Chip c={p.confidence} />
        <StageLabel label={label} />
        {!exact && <span>{p.seeds}</span>}
        {p.robust?.status === 'depends' && <span className="drob dep">Depends on assumptions</span>}
        {!exact && (!p.robust || p.robust.status === 'not tested' || p.robust.status === 'pending') && <span>Robustness unchecked</span>}
        <UnstableFlag u={vs?.u} />
      </div>
      {lnd.length > 0 && <p className="layout-caution">Layout not drawn in {lnd.length} {lnd.length === 1 ? 'room' : 'rooms'} — see evidence.</p>}
      {vs && <VariantLine name={vs.name} c={vs.c} k={vs.k} u={vs.u} />}
      <details className="evidence" key={`evidence-${p.id}`}>
        <summary>Why this matters</summary>
        <p className="where"><span className="lbl">Where</span><Rich text={p.where} /></p>
        <p className="why"><Rich text={p.why} /></p>
        {lnd.map((l) => <p key={l.room} className="lnd" data-testid="card-layout-not-drawn">{l.line}</p>)}
        {p.chart && <figure className="cf">
          <OccupancyChart curve={p.chart.curve} seats={p.chart.seats} start_s={start_s} duration_s={duration_s} />
          <figcaption>People in the room through the day, {p.chart.seeds > 1 ? `${p.chart.seeds}-seed mean` : '1 simulated day'} · red = more people than seats</figcaption>
        </figure>}
        <div className="bench"><span className="lbl">Compared with</span><ul>{p.bench.map((b) => <li key={b}>{b}</li>)}</ul></div>
        <p className="basis">{p.code ? 'Ranked first: a building-code failure.' : p.score !== null ? `Ranked on ${fx(p.score / 60)} person-minutes a day (${fx(p.people)} ${p.people === 1 ? 'person' : 'people'} × ${fx(p.perPerson_s ?? 0, 1)} s) — ${p.rankBasis}.` : `Ranked after the quantified problems: ${p.rankBasis}.`}</p>
        <div className="evidence-source">
          <p>{p.confidence.tip}</p>
          {p.confidence.assumptions.length > 0 && <ul>{p.confidence.assumptions.map(a => <li key={a}>{a}</li>)}</ul>}
          <Robust r={p.robust} /><MeterChip m={meter} />
        </div>
      </details>
      {(otherMoves.length > 0 || lnd.length > 0) && <details className="other-moves" key={`moves-${p.id}`}>
        <summary>Other design moves <span>{otherMoves.length + lnd.length}</span></summary>
        <div className="moves"><ol>{otherMoves.map((m) => <MoveRow key={m.title} mv={m} onTest={(mv) => onTest(p, mv)} />)}{lnd.map((l) => <MoveRow key={'lnd-' + l.room} mv={l.move} onTest={(mv) => onTest(p, mv)} />)}</ol></div>
      </details>}
    </article>
  );
}

export interface DiagnosisPageProps {
  title: string; subtitle: string;
  sides: { self: DiagSide; other: DiagSide | null };
  shown: 'self' | 'other'; setShown: (s: 'self' | 'other') => void;
  selected: string | null; onSelect: (id: string) => void;
  /** Frame the selected problem on the drawing, independently of choosing it. */
  onFocusProblem?: (id: string) => void;
  /** Shared studio guide, supplied by the app shell. */
  guide?: ReactNode;
  plan: ReactNode; planHead: string;
  onTest: (p: Problem, m: Move) => void;
  /** The plan shown (layout-not-drawn lines and the suggest-layouts move on the cards). */
  diagPlan?: Plan;
  onDetails: () => void; onWhatIf: () => void;
  /** Without a partner: what to do to get one (button or note). */
  partner?: ReactNode;
  start_s: number; duration_s: number;
  foot: string;
  /** A tier-2 variant run from "Test this →" (§11.2 "Compare on the diagnosis"): statuses on the base cards. */
  variant?: { name: string; cmp: VariantComparison; plan: Plan; basePlan: Plan; pairing: PairingLevel[]; seeds: number[]; full: boolean; onExport: () => void;
    /** Paired days behind the statuses, the level's target, and the unstable flag per card id over the reached stages (§11.6). */ k?: number; target?: number; unstable?: Map<string, Instability> };
  /** Stage of the base numbers shown (fidelity dial, §11.6). */
  stage?: DiagStage;
  /** "What the plan does" (navigation design 2026-11-03): the findings column beside the quiet plan: no drawing; the A/B
   *  toggle (kept: it is two buttons) and the tier-2 statuses stay on the cards (spec §11.2). */
  compact?: boolean;
  /** "See it on the map" under the selected finding; null = no link. */
  mapLink?: (p: Problem) => ReactNode;
}

export function DiagnosisPage(props: DiagnosisPageProps) {
  const { sides, shown } = props, side = shown === 'other' && sides.other ? sides.other : sides.self, d = side.diag, h = side.header, two = !!sides.other;
  const opt = (k: 'self' | 'other') => (k === 'self' ? sides.self : sides.other!);
  const selected = d.problems.find(p => p.id === props.selected) ?? d.problems[0];
  const v = props.variant, pairing = v ? weakestPairing(v.pairing) : null;
  const comparison = selected && v?.cmp.statuses.get(selected.id);
  const emptyPopulation = d.simulated && hasEmptyPopulation(side.model?.records ?? []);
  return (
    <div className="diagnosis studio-review" data-testid="diagnosis">
      <div className="dtop">
        <span className="review-context">{props.subtitle}</span>
        {two && <div className="dseg" role="group" aria-label="Plan shown">{(['self', 'other'] as const).map((k) => <button key={k} aria-pressed={shown === k} onClick={() => props.setShown(k)}>{opt(k).name}</button>)}</div>}
      </div>
      <header className="review-title">
        <div><h2>{selected?.title ?? (emptyPopulation ? 'No people were simulated' : d.simulated ? 'No ranked problem on this plan' : 'Start with the plan geometry')}</h2><p>{side.name}</p></div>
        {selected && <span className="finding-count">Finding {d.problems.indexOf(selected) + 1} of {d.problems.length}</span>}
      </header>
      {!d.simulated && <p className="review-stage" role="status">Geometry only so far. Movement findings appear as simulated days finish.</p>}
      {emptyPopulation && <p className="review-stage" role="status">This run generated no people. Check room uses, capacity and arrival settings, then run again. Geometry checks remain available; movement, queues and interactions have not been tested.</p>}
      <div className="dmain">
        <section className="planpane" aria-label="Plan and findings">
          {d.problems.length > 0 && <div className="issue-tabs" role="group" aria-label="Review findings">
            {d.problems.map(p => <button key={p.id} aria-pressed={p.id === selected?.id} onClick={() => props.onSelect(p.id)} title={p.title} aria-label={`Finding ${p.rank}: ${p.tag}. ${p.title}`}>
              <span className="issue-rank">{p.rank}</span>{p.tag}
            </button>)}
          </div>}
          {!props.compact && <><div className="review-drawing">{props.plan}</div>
          <div className="dlegend"><span><i className="pinx sel" aria-hidden="true" />selected finding</span><span><i className="pinx" aria-hidden="true" />other findings by rank</span><span>drawn to true scale</span></div>
          <p className="planhead">{props.planHead}</p></>}
          {v && <details className="variant-drawing">
            <summary>Edited plan · {v.name}</summary>
            <figure className="vplan"><figcaption>The edited plan, with the base dashed beneath it</figcaption>
              {floorGroups(v.plan).map((f, _i, all) => <VariantPlan key={f.members[0]} plan={v.plan} base={v.basePlan} levelId={f.members.length > 1 ? f.members : f.members[0]} width={560} height={all.length > 1 ? 300 : 420} label={`${v.name}, level ${f.members.length > 1 ? f.name : f.members[0]}: edited plan with the base outline dashed`} />)}
            </figure>
          </details>}
        </section>
        <aside className="next-move" aria-label="Suggested design move">
          {selected ? <ProblemCard key={selected.id} p={selected} plan={props.diagPlan} selected onSelect={props.onSelect} onFocus={props.onFocusProblem} onTest={props.onTest} start_s={props.start_s} duration_s={props.duration_s}
            stage={props.stage} vs={comparison && v ? { name: v.name, c: comparison, k: v.k ?? (v.full ? v.seeds.length : 1), u: v.unstable?.get(selected.id) } : undefined} />
            : emptyPopulation ? <div className="review-empty"><h3>Check who uses this floor.</h3><p>An empty run cannot show how this plan works with people.</p><button onClick={props.onDetails}>Open run details →</button></div>
            : <div className="review-empty"><h3>{d.simulated ? 'Keep exploring the plan.' : 'The simulation is adding evidence.'}</h3><p>{d.simulated ? 'Open the overview to see what already works, or test a change.' : 'Walk distances and exits are available first. Queues, crowding and interactions follow.'}</p><button onClick={props.onWhatIf}>Explore a change →</button></div>}
          {selected && props.mapLink && <p className="map-link">{props.mapLink(selected)}</p>}
          {props.guide}
        </aside>
      </div>
      {v && <details className="variant-evidence">
        <summary>What-if comparison · {v.name}{v.cmp.added.length > 0 && <span>{v.cmp.added.length} new {v.cmp.added.length === 1 ? 'problem' : 'problems'}</span>}</summary>
        <div className="vhead" data-testid="diag-variant-head"><b>What-if “{v.name}”</b> vs this plan · {v.full ? `${v.seeds.length} simulated days paired by seed (${v.seeds.join(', ')})` : (v.k ?? 1) > 1 ? `${v.k} of ${v.target ?? v.seeds.length} simulated days paired by seed (${v.seeds.slice(0, v.k).join(', ')}) — refining` : `quick look, 1 simulated day (seed ${v.seeds[0]}) — direction only, no ± yet`}{pairing ? <> · pairing <b>{pairing}</b> <span className="muted">({PAIRING_TEXT[pairing]})</span></> : null}
          <button className="linkish" onClick={v.onExport} data-testid="diag-export-applied">Export applied plan.json</button>
        </div>
        <div className="variant-statuses">{d.problems.map(p => { const c = v.cmp.statuses.get(p.id); return c ? <div key={p.id}><button className="linkish" onClick={() => props.onSelect(p.id)}>{p.title}</button><VariantLine name={v.name} c={c} k={v.k ?? (v.full ? v.seeds.length : 1)} u={v.unstable?.get(p.id)} /></div> : null; })}</div>
        {v.cmp.added.length > 0 && <div className="vnew" data-testid="diag-variant-new"><h4>New with “{v.name}” — a cost of the move</h4>
          <ul>{v.cmp.added.map(p => <li key={p.id} data-status="new"><b>{p.title}</b> · {p.score !== null ? `${fx(p.score / 60)} person-min a day` : 'not quantified'} · <span className="muted">{p.seeds}</span></li>)}</ul>
        </div>}
      </details>}
      <details className="review-overview">
        <summary>Plan overview <span>{h.capacity}</span></summary>
        <section className={`drec${two ? '' : ' single'}`} aria-label="recommendation">
          <div className="head">
            <h3>{props.title}</h3><p className="big">{h.capacity}</p><p>{emptyPopulation ? 'No movement verdict: this run generated no people. Review the population assumptions before judging the plan.' : h.recommendation}</p>
            {h.levels.length > 0 && <ul className="confw">{h.levels.map(l => <li key={l.text}><Word w={l.word} /><span>{l.text}</span></li>)}</ul>}
            {props.partner}
          </div>
          {two && h.trades.length > 0 && <div className="trade-wrap" role="region" aria-label="Plan trade-offs" tabIndex={0}>
            <table className="trade" aria-label={`Trade-offs for ${side.name}`}>
              <thead><tr><th scope="col">Trade-off</th><th scope="col">What {side.name.split(' · ')[0]} gives or costs</th><th scope="col">Lever</th><th scope="col">Confidence · robustness</th></tr></thead>
              <tbody>{h.trades.map(t => <tr key={t.key}><td>{t.topic}</td><td>{t.costs}</td><td className="l">{t.lever}</td><td className="c"><Word w={t.word} /> <Chip c={t.confidence} /><br /><Robust r={t.robust} /></td></tr>)}</tbody>
            </table>
          </div>}
          {two && !h.trades.length && <p className="muted">No material difference between the two options carries a verdict yet.</p>}
        </section>
        <details className="works" data-testid="diag-works">
          <summary><b>What already works on {side.name.split(' · ')[0]}</b><span>{d.works.length} strengths</span></summary>
          <ul>{d.works.map(w => <li key={w.head}><b>{w.head}</b> — {w.detail}</li>)}</ul>
        </details>
        <p className="dfoot">{props.foot}</p>
      </details>
      <div className="review-links"><button className="linkish" onClick={props.onDetails} data-testid="diag-details">All metric tables →</button><button className="linkish" onClick={props.onWhatIf}>Explore a change →</button></div>
    </div>
  );
}
