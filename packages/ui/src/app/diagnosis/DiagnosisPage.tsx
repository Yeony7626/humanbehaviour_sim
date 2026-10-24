// Plan diagnosis page (owner decisions 2026-10-21 / 2026-10-22; approved mockup "diagnosis.html"): recommendation first,
// ranked problem cards with benchmarks and design moves, "Test this →" into the What-if, what already works, details
// behind a link. Presentation only: every number comes from diagnosis/derive.ts.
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

/** Stage of the numbers shown (fidelity dial, §11.6): k simulated days of the level's target. */
export interface DiagStage { k: number; target: number }

export interface DiagSide { key: 'self' | 'other'; /** "B · open-plan benching". */ name: string; diag: Diagnosis; header: Header }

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
        : (mv.action || mv.manual) && <button className="test" onClick={(e) => { e.stopPropagation(); onTest(mv); }}
        title={mv.action?.kind === 'suggest-layouts' ? 'Opens Suggest layouts: rule-generated options ranked by the simulation; nothing is applied until you pick one' : mv.action?.kind === 'element' ? 'Opens What-if with this element placed on the plan' : mv.action?.kind === 'plan-edit' ? `Opens What-if with this move as plan edits (template ${mv.action.template}); adjust its parameters there` : `Opens What-if's Plan tools: ${mv.manual}`}>{mv.action?.kind === 'suggest-layouts' ? 'Suggest layouts →' : 'Test this →'}</button>}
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

export function ProblemCard({ p, selected, onSelect, onTest, start_s, duration_s, vs, plan, stage }: { p: Problem; selected: boolean; onSelect: (id: string) => void; onTest: (p: Problem, m: Move) => void; start_s: number; duration_s: number; vs?: { name: string; c: CardCompare; k: number; u?: Instability }; /** The card's plan (layout-not-drawn lines, spec 11.4.1). */ plan?: Plan; stage?: DiagStage }) {
  const lnd = plan ? layoutNotDrawnOf(plan, p) : [];
  // Fidelity dial (§11.6): geometry cards are exact (High, no stage); simulated cards carry the Draft label below 5 days.
  const exact = /^exact/.test(p.seeds), label = !exact && stage ? stageLabel(stage.k) : null;
  const meter = stage ? meterOf({ k: stage.k, target: stage.target, unstable: false, cls: exact ? 'geometry' : p.confidence.cls, robust: p.robust?.status }) : null;
  return (
    <article className={`dcard${selected ? ' sel' : ''}`} data-rank={p.rank} data-testid={`diag-card-${p.rank}`} tabIndex={0} aria-label={`Problem ${p.rank}: ${p.title}`}
      onClick={() => onSelect(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(p.id); } }}>
      <header><span className="num">{p.rank}</span><h3>{p.title}</h3></header>
      {vs && <VariantLine name={vs.name} c={vs.c} k={vs.k} u={vs.u} />}
      <p className="where"><span className="lbl">Where</span><Rich text={p.where} /></p>
      <p className="why"><span className="lbl">Why it matters</span><Rich text={p.why} /></p>
      {lnd.map((l) => <p key={l.room} className="lnd" data-testid="card-layout-not-drawn">{l.line}</p>)}
      {p.chart && (
        <figure className="cf">
          <OccupancyChart curve={p.chart.curve} seats={p.chart.seats} start_s={start_s} duration_s={duration_s} />
          <figcaption>People in the room through the day, {p.chart.seeds > 1 ? `${p.chart.seeds}-seed mean` : '1 simulated day'} · red = more people than seats</figcaption>
        </figure>
      )}
      <div className="bench"><span className="lbl">Compared with</span><ul>{p.bench.map((b) => <li key={b}>{b}</li>)}</ul></div>
      <div className="moves"><span className="lbl">Design moves</span><ol>{p.moves.map((m) => <MoveRow key={m.title} mv={m} onTest={(mv) => onTest(p, mv)} />)}{lnd.map((l) => <MoveRow key={'lnd-' + l.room} mv={l.move} onTest={(mv) => onTest(p, mv)} />)}</ol></div>
      <footer>
        <Chip c={p.confidence} />
        {p.confidence.assumptions.length > 0 && <span className="asm-t">assumes {p.confidence.assumptions.map((a) => a.replace(/\s*\(.*$/, '').replace(/:.*/, '')).join('; ')}</span>}
        <Robust r={p.robust} />
        <span className="seeds">{p.seeds}</span>
        <StageLabel label={label} />
        <MeterChip m={meter} />
      </footer>
      <p className="basis">{p.code ? 'Ranked first: a building-code failure.' : p.score !== null ? `Ranked on ${fx(p.score / 60)} person-minutes a day (${fx(p.people)} ${p.people === 1 ? 'person' : 'people'} × ${fx(p.perPerson_s ?? 0, 1)} s) — ${p.rankBasis}.` : `Ranked after the quantified problems: ${p.rankBasis}.`}</p>
    </article>
  );
}

export interface DiagnosisPageProps {
  title: string; subtitle: string;
  sides: { self: DiagSide; other: DiagSide | null };
  shown: 'self' | 'other'; setShown: (s: 'self' | 'other') => void;
  selected: string | null; onSelect: (id: string) => void;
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
}

export function DiagnosisPage(props: DiagnosisPageProps) {
  const { sides, shown } = props, side = shown === 'other' && sides.other ? sides.other : sides.self, d = side.diag, h = side.header, two = !!sides.other;
  const opt = (k: 'self' | 'other') => (k === 'self' ? sides.self : sides.other!);
  const sel = props.selected ?? d.problems[0]?.id ?? null;
  return (
    <div className="diagnosis" data-testid="diagnosis">
      <div className="dtop">
        <h2>{props.title}</h2><span className="sub">{props.subtitle}</span>
        {two && <div className="dseg" role="group" aria-label="Plan shown">{(['self', 'other'] as const).map((k) => <button key={k} aria-pressed={shown === k} onClick={() => props.setShown(k)}>{opt(k).name}</button>)}</div>}
        <span className="dlinks"><button className="linkish" onClick={props.onWhatIf}>What-if</button><button className="linkish" onClick={props.onDetails} data-testid="diag-details">Details: metric tables →</button></span>
      </div>
      <section className={`drec${two ? '' : ' single'}`} aria-label="recommendation">
        <div className="head">
          <div className="eyebrow">{two ? `${sides.self.name.split(' · ')[0]} vs ${sides.other!.name.split(' · ')[0]} · recommendation` : 'This plan'}</div>
          <p className="big">{h.capacity}</p>
          <p>{h.recommendation}</p>
          {h.levels.length > 0 && <ul className="confw">{h.levels.map((l) => <li key={l.text}><Word w={l.word} /><span>{l.text}</span></li>)}</ul>}
          {props.partner}
        </div>
        {two && h.trades.length > 0 && (
          <table className="trade">
            <thead><tr><th>Trade-off</th><th>What {side.name.split(' · ')[0]} gives or costs</th><th>Lever</th><th>Confidence · robustness</th></tr></thead>
            <tbody>{h.trades.map((t) => <tr key={t.key}><td>{t.topic}</td><td>{t.costs}</td><td className="l">{t.lever}</td><td className="c"><Word w={t.word} /> <Chip c={t.confidence} /><br /><Robust r={t.robust} /></td></tr>)}</tbody>
          </table>
        )}
        {two && !h.trades.length && <p className="muted">No material difference between the two options carries a verdict yet.</p>}
      </section>
      <div className="dmain">
        <div className="planpane">
          <div className="planhead"><b>{side.name}</b><span>{props.planHead}</span></div>
          {props.plan}
          {props.variant && <figure className="vplan"><figcaption><b>{props.variant.name}</b> · the edited plan, the base dashed under it</figcaption>
            {props.variant.plan.levels.map((l) => <VariantPlan key={l.id} plan={props.variant!.plan} base={props.variant!.basePlan} levelId={l.id} width={560} height={props.variant!.plan.levels.length > 1 ? 300 : 420} label={`${props.variant!.name}, level ${l.id}: edited plan with the base outline dashed`} />)}</figure>}
          <div className="dlegend"><span><i className="pinx sel" />selected problem: its rooms and {d.capacity.noun} are coloured</span><span><i className="pinx" />other problems by rank — click a card or a pin</span><span>drawn to true scale</span></div>
        </div>
        <div className="dcards">
          <div className="cardshead"><h3>{d.problems.length ? `${d.problems.length} problem${d.problems.length > 1 ? 's' : ''} on ${side.name.split(' · ')[0]}, worst first` : `No ranked problem on ${side.name.split(' · ')[0]}`}</h3><span>ranked by people affected × time lost a day, then by how sure we are</span></div>
          {!d.simulated && <p className="muted pad">Showing the plan geometry (walks, exits) now; queues, crowding and the café appear when the simulated days are in.</p>}
          {props.variant && (() => {
            const v = props.variant, pr = weakestPairing(v.pairing);
            return <div className="vhead" data-testid="diag-variant-head"><b>What-if “{v.name}”</b> vs this plan · {v.full ? `${v.seeds.length} simulated days paired by seed (${v.seeds.join(', ')})` : (v.k ?? 1) > 1 ? `${v.k} of ${v.target ?? v.seeds.length} simulated days paired by seed (${v.seeds.slice(0, v.k).join(', ')}) — refining` : `quick look, 1 simulated day (seed ${v.seeds[0]}) — direction only, no ± yet`}{pr ? <> · pairing <b>{pr}</b> <span className="muted">({PAIRING_TEXT[pr]})</span></> : null}
              <button className="linkish" onClick={v.onExport} data-testid="diag-export-applied">Export applied plan.json</button></div>;
          })()}
          {d.problems.map((p) => <ProblemCard key={p.id} p={p} plan={props.diagPlan} selected={p.id === sel} onSelect={props.onSelect} onTest={props.onTest} start_s={props.start_s} duration_s={props.duration_s}
            stage={props.stage} vs={props.variant?.cmp.statuses.get(p.id) ? { name: props.variant.name, c: props.variant.cmp.statuses.get(p.id)!, k: props.variant.k ?? (props.variant.full ? props.variant.seeds.length : 1), u: props.variant.unstable?.get(p.id) } : undefined} />)}
          {props.variant && props.variant.cmp.added.length > 0 && <div className="vnew" data-testid="diag-variant-new"><h4>New with “{props.variant.name}” — a cost of the move</h4>
            <ul>{props.variant.cmp.added.map((p) => <li key={p.id} data-status="new"><b>{p.title}</b> · {p.score !== null ? `${fx(p.score / 60)} person-min a day` : 'not quantified'} · <span className="muted">{p.seeds}</span></li>)}</ul></div>}
        </div>
      </div>
      <details className="works" data-testid="diag-works">
        <summary><b>What already works on {side.name.split(' · ')[0]}</b>{d.works.map((w) => <span key={w.head} className="ok">✓ {w.head}</span>)}</summary>
        <ul>{d.works.map((w) => <li key={w.head}>✓ <b>{w.head}</b> — {w.detail}</li>)}</ul>
      </details>
      <div className="dfoot"><span>{props.foot}</span><button className="linkish strong" onClick={props.onDetails}>Details: all metric tables →</button></div>
    </div>
  );
}
