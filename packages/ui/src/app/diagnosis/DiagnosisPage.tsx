// Live plan review: one selected finding, its drawing and one suggested move.
// Ranking, evidence, confidence and all alternate moves remain available through
// the finding selector and disclosures. Every result comes from diagnosis/derive.ts.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Diagnosis, Header, Move, Problem, CurvePoint, ConfWord } from './derive';
import { fx, layoutNotDrawnOf } from './derive';
import { CONFIDENCE_LABEL, type Confidence } from '../design/confidence';
import { hhmm } from '../../charts/core';
import type { Plan, TrajectoryStore } from '@behavior-sim/sim-core';
import { previewMove, seatingChange } from './movePreview';
import { StudyCanvas } from './StudyCanvas';
import { DEFAULT_LAYERS } from '../../view/PlanRenderer';
import type { VariantComparison } from './variantCards';
import { STATUS_TEXT, type CardCompare } from './compare';
import { PAIRING_TEXT, weakestPairing, type PairingLevel } from '../../whatif/pairing';
import { cardWording, stageLabel, type Instability } from '../../fidelity/wording';
import { meterOf } from '../../fidelity/meter';
import { MeterChip, StageLabel, UnstableFlag } from '../../fidelity/FidelityChips';
import { hasEmptyPopulation } from './population';
import { floorGroups, floorNameOf } from '../../view/floors';
import { StudyComparisons, studyRunLabel } from './studyComparison';
import { ComparisonControl, measuredDelta, measuredValue } from './ComparisonControl';

const VARIANT_DRAWING_LAYERS = { ...DEFAULT_LAYERS, field: 'none' as const, actors: false, queues: false, livePairs: false, headings: false, labels: false };
const VARIANT_DRAWING_OVERLAY = { q: null, model: null, findings: [], selected: null, amenityTag: '', encKinds: 'pc' as const };
const FINDING_COUNT_UNITS: Record<Problem['kind'], string> = {
  egress: 'places over the limit', core: 'desk places', amenity: 'desk places', cafe: 'people', held: 'people',
  queue: 'waits / day', rooms: 'people above capacity', overfull: 'people above capacity', far: 'starting locations',
  'through-dwell': 'arrivals / day', exposed: 'unit entries', pinch: 'waits / day', 'vertical-wait': 'waits / day', encounter: '',
};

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
export function StudyArrow() { return <svg className="study-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>; }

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
        title={mv.action?.kind === 'suggest-layouts' ? 'Opens Suggest layouts: rule-generated options ranked by the simulation; nothing is applied until you pick one' : mv.action?.kind === 'element' ? 'Opens What-if with this element placed on the plan' : mv.action?.kind === 'plan-edit' ? `Opens What-if with this move as plan edits (template ${mv.action.template}); adjust its parameters there` : 'Opens What-if'}>{mv.action?.kind === 'suggest-layouts' ? 'Suggest layouts' : 'Test this'}<StudyArrow /></button>}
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

export function ProblemCard({ p, selected, onSelect, onFocus, onTest, start_s, duration_s, vs, plan, stage, chosenMove, spatialCost, testing }: { p: Problem; selected: boolean; onSelect: (id: string) => void; onFocus?: (id: string) => void; onTest: (p: Problem, m: Move) => void; start_s: number; duration_s: number; vs?: { name: string; c: CardCompare; k: number; u?: Instability }; /** The card's plan (layout-not-drawn lines, spec 11.4.1). */ plan?: Plan; stage?: DiagStage; chosenMove?: Move; spatialCost?: string; testing?: ReactNode }) {
  const lnd = plan ? layoutNotDrawnOf(plan, p) : [];
  // Fidelity dial (§11.6): geometry cards are exact (High, no stage); simulated cards carry the Draft label below 5 days.
  const exact = /^exact/.test(p.seeds), label = !exact && stage ? stageLabel(stage.k) : null;
  const meter = stage ? meterOf({ k: stage.k, target: stage.target, unstable: false, cls: exact ? 'geometry' : p.confidence.cls, robust: p.robust?.status }) : null;
  const move = chosenMove ?? p.moves[0], otherMoves = p.moves.filter(m => m !== move);
  return (
    <article className={`dcard${selected ? ' sel' : ''}`} data-rank={p.rank} data-testid={`diag-card-${p.rank}`} aria-label={`Problem ${p.rank}: ${p.title}`}>
      <section className="study-observation"><span className="study-number">1</span><div><h3>{p.tag} · {plan ? floorNameOf(plan, p.level) : p.level}</h3><p><Rich text={p.why} /></p></div></section>
      <section className="study-observation"><span className="study-number">2</span><div><h3>{vs ? STATUS_TEXT[vs.c.status] : 'The effect remains to be tested'}</h3><p>{move?.effect}</p>{move?.action && <p className="move-state">{vs ? 'Design intention · measured consequences below' : 'Suggested effect · not yet tested on this plan'}</p>}</div></section>
      {testing}
      <section className="study-observation"><span className="study-number">3</span><div><h3>{spatialCost ?? 'Check the space this move needs'}</h3><p>{vs ? 'Seating is counted from the drawings. Weigh this cost against the measured effect.' : 'Geometry only; the movement benefit is not yet measured.'}</p></div></section>
      <button className="study" onClick={() => (onFocus ?? onSelect)(p.id)}>Show me the area <StudyArrow /></button>
      {move?.action && (move.action.kind === 'new-plan'
        ? <p className="newplan" data-testid="move-new-plan">{move.action.note}</p>
        : <button className="test primary-move" aria-label={move.action.kind === 'suggest-layouts' ? 'Suggest layouts →' : testing ? 'Adjust this move in the editor' : 'Test this →'} onClick={() => onTest(p, move)}>{move.action.kind === 'suggest-layouts' ? 'Suggest layouts' : testing ? 'Adjust in editor' : 'Test this'}<StudyArrow /></button>)}
      <details className="evidence" key={`evidence-${p.id}`}><summary>Run provenance &amp; definitions</summary>
      <p><strong>{move?.title}</strong></p>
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
  plan: ReactNode | ((preview: { plan: Plan | null; move: Move | undefined; note: string; roomIds: string[]; letter: string; tested: boolean }) => ReactNode); planHead: string;
  rawPlan?: unknown; previewStore?: TrajectoryStore;
  comparisons?: StudyComparisons;
  onTest: (p: Problem, m: Move) => void;
  /** Open the existing furniture-suggestion workflow for a supported room in the selected finding. */
  onSuggestLayouts?: () => void;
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
  const [choice, setChoice] = useState<{ finding: string; index: number } | null>(null);
  const moveIndex = choice && choice.finding === selected?.id ? choice.index : 0;
  const move = selected?.moves[moveIndex] ?? selected?.moves[0];
  const previews = useMemo(() => props.diagPlan && selected ? selected.moves.map(m => previewMove(props.diagPlan!, props.rawPlan, m, props.previewStore)) : [], [props.diagPlan, props.rawPlan, selected, props.previewStore]);
  const preview = previews[moveIndex] ?? previews[0];
  const controller = props.comparisons;
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!controller) return;
    const off = controller.onChange(() => refresh(n => n + 1));
    return off;
  }, [controller]);
  const run = controller?.get(preview?.plan), result = controller?.compare(run) ?? null;
  const v = props.variant, pairing = v ? weakestPairing(v.pairing) : null;
  const comparison = selected && v?.cmp.statuses.get(selected.id);
  const measured = selected && result?.statuses.get(selected.id);
  const emptyPopulation = d.simulated && hasEmptyPopulation(side.model?.records ?? []);
  return (
    <div className="diagnosis studio-review" data-testid="diagnosis">
      <div className="dtop">
        {two && <div className="dseg" role="group" aria-label="Plan shown">{(['self', 'other'] as const).map((k) => <button key={k} aria-pressed={shown === k} onClick={() => props.setShown(k)}>{opt(k).name}</button>)}</div>}
      </div>
      <header className="review-title">
        <div><p className="results-eyebrow">Results · {side.name}</p><h2>{selected?.title ?? (emptyPopulation ? 'No people were simulated' : d.simulated ? 'No ranked problem on this plan' : 'Start with the plan geometry')}</h2><p className="study-project-caption">{props.subtitle}</p></div>
        {selected && <label className="finding-select">Finding <select aria-label="Review findings" value={selected.id} onChange={e => { props.onSelect(e.target.value); setChoice(null); }}>{d.problems.map(p => <option key={p.id} value={p.id}>{p.rank} · {p.tag}</option>)}</select></label>}
      </header>
      {selected && <section className="live-finding-summary" aria-label="Current finding and measurements">
        <p className="live-finding-location"><strong>Where</strong> <Rich text={selected.where} />{props.diagPlan && ` · ${floorNameOf(props.diagPlan, selected.level)}`}</p>
        <p className="live-finding-takeaway"><Rich text={selected.why} /></p>
        <dl className="live-finding-measures">
          <div><dt>Combined time for this finding</dt><dd>{selected.score === null ? 'Not quantified' : <>{fx(selected.score / 60, 1)} <small>person-min / day</small></>}</dd></div>
          <div><dt>Count behind this finding</dt><dd>{selected.kind === 'encounter' ? 'Descriptive only' : <>{fx(selected.people)} <small>{FINDING_COUNT_UNITS[selected.kind]}</small></>}</dd></div>
          <div><dt>Time per counted person / activity</dt><dd>{selected.perPerson_s === null ? 'Not quantified' : <>{fx(selected.perPerson_s, 1)} <small>seconds · see basis below</small></>}</dd></div>
        </dl>
        <p className="live-unit-note">Combined time: 10 people delayed 1 minute = 10 person-minutes, not one person’s wait. {selected.rankBasis}</p>
        <div className="finding-certainty"><Chip c={selected.confidence} /><span>{selected.seeds}</span>{!/^exact/.test(selected.seeds) && <StageLabel label={props.stage ? stageLabel(props.stage.k) : null} />}</div>
        <p className="live-unit-note">{selected.robust?.status === 'holds' ? selected.robust.text : 'Sensitivity to different assumptions is not established.'}</p>
        <details className="live-evidence" key={selected.id}><summary>Assumptions &amp; sources</summary>
          {selected.confidence.artefact && <p className="live-unit-note">{selected.confidence.artefact}</p>}
          <ul>{selected.confidence.drivers.map(driver => <li key={driver.id}>{driver.what} <span>— {driver.source}</span></li>)}</ul>
          {selected.confidence.note && <p className="live-unit-note">{selected.confidence.note}</p>}
        </details>
      </section>}
      {!d.simulated && <p className="review-stage" role="status">Geometry only so far. Movement findings appear as simulated days finish.</p>}
      {emptyPopulation && <p className="review-stage" role="status">This run generated no people. Check room uses, capacity and arrival settings, then run again. Geometry checks remain available; movement, queues and interactions have not been tested.</p>}
      <div className="dmain">
        <section className="planpane" aria-label="Plan and findings">
          {selected && <div className="study-options" role="group" aria-label="Compare design moves"><span>Compare existing with</span>
            {selected.moves.map((m, i) => <button key={m.title} aria-pressed={i === moveIndex} onClick={() => setChoice({ finding: selected.id, index: i })}>
              {String.fromCharCode(66 + i)} · {m.title}
            </button>)}
          </div>}
          {controller && move && selected && <ComparisonControl compact controller={controller} preview={preview} name={move.title} run={run} comparison={result} findingId={selected.id} roomIds={selected.rooms.map(r => r.id)} />}
          {!props.compact && <div className="review-drawing">{typeof props.plan === 'function' ? props.plan({ plan:run?.plan ?? preview?.plan ?? null, move, note:run ? studyRunLabel(run) : preview?.note ?? '', roomIds: selected?.rooms.map(r => r.id) ?? [], letter:String.fromCharCode(66+moveIndex), tested:!!result }) : props.plan}</div>}
          {v && <section className="variant-drawing">
            <h3>Compare the design move · {v.name}</h3>
            <p className="sub">Geometry at a shared scale. Rust marks show edits: dashed for removed, solid for added. Measured consequences follow below.</p>
            {floorGroups(v.plan).map((f, _i, all) => <div className={`results-variant-pair${all.length > 1 ? ' multi-floor' : ''}`} key={f.members[0]}>
              <figure><figcaption><span className="study-letter">A</span><div><strong>Existing arrangement</strong><small>{f.name}</small></div></figcaption><StudyCanvas plan={v.basePlan} base={v.basePlan} proposed={v.plan} levels={f.members} roomIds={[]} study={false} marks layers={VARIANT_DRAWING_LAYERS} overlay={VARIANT_DRAWING_OVERLAY} label={`Existing arrangement, ${f.name}; same extent as the proposed drawing`} /></figure>
              <figure><figcaption><span className="study-letter proposal">B</span><div><strong>{v.name}</strong><small>{f.name}</small></div></figcaption><StudyCanvas plan={v.plan} base={v.basePlan} proposed={v.plan} levels={f.members} roomIds={[]} study={false} marks layers={VARIANT_DRAWING_LAYERS} overlay={VARIANT_DRAWING_OVERLAY} label={`${v.name}, ${f.name}; rust marks show changes to existing geometry`} /></figure>
            </div>)}
          </section>}
        </section>
        <aside className="next-move" aria-label="Suggested design move">
          <h2 className="reading-heading">What the runs tell us</h2>
          {selected ? <ProblemCard key={selected.id} p={selected} plan={props.diagPlan} selected onSelect={props.onSelect} onFocus={props.onFocusProblem} onTest={props.onTest} start_s={props.start_s} duration_s={props.duration_s}
            chosenMove={move} spatialCost={props.diagPlan ? seatingChange(props.diagPlan, preview?.plan ?? null) : undefined} stage={props.stage}
            testing={controller && move ? <ComparisonControl controller={controller} preview={preview} name={move.title} run={run} comparison={result} findingId={selected.id} roomIds={selected.rooms.map(r => r.id)} /> : undefined}
            vs={measured && run ? {name:run.name,c:measured,k:run.set.stageK,u:run.unstable.get(selected.id)} : !controller && comparison && v ? { name: v.name, c: comparison, k: v.k ?? (v.full ? v.seeds.length : 1), u: v.unstable?.get(selected.id) } : undefined} />
            : emptyPopulation ? <div className="review-empty"><h3>Check who uses this floor.</h3><p>An empty run cannot show how this plan works with people.</p><button onClick={props.onDetails}>Open run details<StudyArrow /></button></div>
            : <div className="review-empty"><h3>{d.simulated ? 'Keep exploring the plan.' : 'The simulation is adding evidence.'}</h3><p>{d.simulated ? 'Open the overview to see what already works, or test a change.' : 'Walk distances and exits are available first. Queues, crowding and interactions follow.'}</p><button onClick={props.onWhatIf}>Explore a change<StudyArrow /></button></div>}
          {selected && props.onSuggestLayouts && <button className="compare-layouts" onClick={props.onSuggestLayouts}>Compare furniture layouts</button>}
          {selected && props.diagPlan && <div className="study-locator"><StudyCanvas plan={props.diagPlan} base={props.diagPlan} levels={floorGroups(props.diagPlan).find(f => f.members.includes(selected.level))?.members ?? [selected.level]} roomIds={selected.rooms.map(r => r.id)} study={false} marks={false} locator layers={{...DEFAULT_LAYERS,field:'none',actors:false,queues:false,livePairs:false,headings:false,labels:false}} overlay={{q:null,model:null,findings:[],selected:null,amenityTag:'',encKinds:'pc'}} label="Whole-floor locator showing the selected study area" /><p>{selected.tag}<br />{props.planHead}</p></div>}
          {selected && props.mapLink && <p className="map-link">{props.mapLink(selected)}</p>}
          {props.guide}
        </aside>
      </div>
      {selected && props.diagPlan && <section className="study-comparison" aria-label="Design move consequences">
        <h2>Compare the benefit with the space you give up.</h2>
        <p className="explain">Existing evidence comes from {props.stage?.k ?? 0} simulated days. Proposed effects are hypotheses until tested; geometry and seating changes are drawn from the plan.</p>
        <div className="study-table-wrap" role="region" aria-label="Design move comparison table" tabIndex={0}><table>
          <thead><tr><th>Design move</th><th>Time lost in this finding<br />person-min/day</th><th>Change from existing<br />person-min/day</th><th>Seating cost</th></tr></thead>
          <tbody><tr><td><strong>A · Existing arrangement</strong><small>Keep the existing arrangement</small></td><td>{selected.score === null ? 'Not quantified' : fx(selected.score / 60, 1)}<small>{selected.seeds}</small></td><td>Reference</td><td>{seatingChange(props.diagPlan, props.diagPlan)}</td></tr>
            {selected.moves.map((m, i) => { const r=controller?.get(previews[i]?.plan), c=controller?.compare(r)?.statuses.get(selected.id); return <tr key={m.title} className={i === moveIndex ? 'selected' : ''}>
              <td><button onClick={() => setChoice({ finding:selected.id, index:i })}><strong>{String.fromCharCode(66+i)} · {m.title}</strong></button><small>{r ? studyRunLabel(r) : previews[i]?.note}</small></td><td>{c ? measuredValue(c) : 'Not yet simulated'}</td><td>{c ? measuredDelta(c) : 'Not yet measured'}{c && <small>{STATUS_TEXT[c.status]}{r?.set.stageK && stageLabel(r.set.stageK) ? ` · ${stageLabel(r.set.stageK)}` : ''}</small>}{r?.unstable.get(selected.id)?.text && <small>{r.unstable.get(selected.id)!.text}</small>}</td><td>{seatingChange(props.diagPlan!, previews[i]?.plan ?? null)}</td>
            </tr>; })}
            {v && comparison && <tr><td><strong>Tested · {v.name}</strong><small>{STATUS_TEXT[comparison.status]}</small></td><td>{comparison.variant === null ? 'Not quantified' : fx(comparison.variant / 60, 1)}</td><td>{comparison.delta ? `${comparison.delta.mean >= 0 ? '+' : ''}${fx(comparison.delta.mean / 60, 1)}${comparison.delta.n > 1 ? ` ± ${fx(comparison.delta.ci / 60, 1)}` : ' · 1 day'}` : 'No paired estimate'}</td><td>{seatingChange(v.basePlan, v.plan)}</td></tr>}
          </tbody>
        </table></div><p className="study-decision"><strong>{move?.title}.</strong> {measured ? `${measuredValue(measured)}. ${measuredDelta(measured)}. ${run?.unstable.get(selected.id)?.text ?? ''} Review the seating cost and any new findings before choosing.` : move?.effect} Person-minutes describe this finding; they are not a whole-floor total. Keep the existing arrangement as a valid option until a measured improvement supports a change.</p>
      </section>}
      {v && <details className="variant-evidence" open>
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
      <div className="review-links"><button className="linkish" onClick={props.onDetails} data-testid="diag-details">All metric tables<StudyArrow /></button><button className="linkish" onClick={props.onWhatIf}>Explore a change<StudyArrow /></button></div>
    </div>
  );
}
