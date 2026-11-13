// Suggest layouts panel (spec §11.4.4–11.4.6; owner 2026-10-22, suggest layouts): for one space, rule-generated
// furniture options screened on the base quick-look seed, the top 3 run on the base seed list and ranked by people ×
// time lost in the space and next door (then exposure). Header "Simulation-ranked suggestion"; nothing is applied
// until "Use this layout"; "Ignore" closes and changes nothing. "Furnish by rule" is the rule-picked candidate 0
// (assumed), never ranked by a run.
import { FIDELITY } from '../../fidelity/levels';
import { levelOfN, levelText } from '../../fidelity/text';
import { stageLabel } from '../../fidelity/wording';
import { StageLabel, UnstableFlag } from '../../fidelity/FidelityChips';
import { useEffect, useMemo, useRef, useState } from 'react';
import { applyEditsStated, applyVariant, furnishBaseline, generateLayouts, hashOf, isPassable, layoutKits, layoutNotDrawn, type LayoutCandidate, type Plan, type PartialRunConfig, type SpaceRef, type Variant, type VariantEdit } from '@behavior-sim/sim-core';
import { jobs, minText } from '../../app/jobs';
import { displayName } from '../../app/names';
import { compareCards, STATUS_TEXT, type Card, type CardCompare } from '../../app/diagnosis/compare';
import { relevantRooms, EXPOSURE_SENSITIVE, type Ranked, type SeedScore } from './rank';
import { runSuggest, suggestRunCount, SUGGEST_ASSUMPTIONS, type SuggestResult } from './run';
import { saveSuggestionRecord, useLayout, type SuggestOrigin } from './record';
import { headlessScore, type ScoreCard } from './score';
import { StudyCanvas } from '../../app/diagnosis/StudyCanvas';
import { DEFAULT_LAYERS } from '../../view/PlanRenderer';

export const SUGGEST_LABEL = 'Simulation-ranked suggestion';
export const FURNISH_LABEL = 'furnished by rule (assumed)';

export interface SuggestPanelProps {
  space: SpaceRef;
  plan: Plan; rawPlan: unknown; config: PartialRunConfig; env: { build_hash?: string; engine?: string }; config_hash: string;
  quick_seed: number; seeds: number[];
  /** The base runs per seed (reused, never re-run); null while the base run set is not in. */
  baseScores: Record<string, SeedScore> | null;
  /** Measured wall seconds of the base quick look (the ETA unit, §11.4.4). */
  quick_wall_s: number | null;
  onUse: (v: Variant, origin: SuggestOrigin | null, note: string) => void;
  onClose: () => void;
}

/** "double benches, rows along the long side, 1.6 m pitch". */
export function kitWords(c: LayoutCandidate): string {
  const kits = layoutKits.filter((k) => k.kit === c.kit && k.tag === c.tag);
  const k = kits[0];
  const pitch = k ? k.options[Math.floor(c.variant.option / 4)] : undefined;
  const name: Record<string, string> = { 'bench-double': 'double benches', 'bench-single': 'single benches', 'desk-room': 'desks on the far wall', table: 'one meeting table', 'counter-tables': 'counter and two-seat tables', 'sofa-group': 'sofa and armchairs', 'reception-counter': 'reception counter' };
  const spine = ['spine at the door', 'spine at one end', 'spine at the other end', 'no spine'][c.variant.option % 4];
  return `${name[c.kit] ?? c.kit}, rows along the ${c.variant.orientation} side, from the ${c.variant.anchor_edge === 0 ? 'far' : 'near'} wall${pitch && (c.kit.startsWith('bench') || c.kit === 'desk-room') ? `, ${pitch} m pitch` : ''}, ${spine}`;
}

const pm = (s: number) => `${s >= 0 ? '+' : '−'}${(Math.abs(s) / 60).toFixed(0)}`;
function deltaText(r: Ranked): string {
  const v = r.vs_base;
  if (!Number.isFinite(v.mean)) return 'no base comparison';
  if (v.n < 2 || !Number.isFinite(v.ci)) return `Δ ${pm(v.mean)} person-min a day vs base · 1 seed — direction only`;
  return `Δ ${pm(v.mean)} ± ${(v.ci / 60).toFixed(0)} person-min a day vs base (${v.n} paired days)`;
}

/** Card statuses (§11.2) restricted to R: per card id, base vs candidate scores per seed. */
function statusesInR(base: Record<string, SeedScore>, cand: Record<string, SeedScore>, inR: (c: ScoreCard) => boolean): CardCompare[] {
  const side = (per: Record<string, SeedScore>): Card[] => {
    const by = new Map<string, Card & { s: Record<string, number> }>();
    for (const [seed, s] of Object.entries(per)) for (const c of s.cards as ScoreCard[]) {
      if (!inR(c)) continue;
      const x = by.get(c.id) ?? { id: c.id, exact: !!c.exact, score: c.score, s: {} };
      if (c.score !== null && Number.isFinite(c.score)) x.s[seed] = c.score;
      by.set(c.id, x);
    }
    return [...by.values()].map(({ s, ...c }) => {
      const v = Object.values(s);
      return { ...c, score: v.length ? v.reduce((a, b) => a + b, 0) / v.length : c.score, ...(!c.exact && v.length ? { per_seed: s } : {}) };
    });
  };
  const seeds = Object.keys(cand);
  const b = Object.fromEntries(seeds.filter((s) => base[s]).map((s) => [s, base[s]]));
  return compareCards({ cards: side(b) }, { cards: side(cand) });
}

/** A thumbnail of R from the applied plan, the base outline dashed; aisles and keep-clear on hover. */
function Thumb({ base, applied, c, hover, existing = false }: { base: Plan; applied: Plan; R: string[]; c: LayoutCandidate; hover: boolean; existing?: boolean }) {
  const room = base.rooms.find(r => r.id === c.space.id);
  if (!room) return null;
  return <StudyCanvas base={base} plan={existing ? base : applied} proposed={applied} levels={[room.level]} roomIds={[room.id]} study marks
    layers={{ ...DEFAULT_LAYERS, field:'none', actors:false, headings:false, livePairs:false, queues:false, labels:false }}
    overlay={{ q:null, model:null, findings:[], selected:null, amenityTag:'', encKinds:'pc' }}
    clearances={!existing && hover ? [...c.keep_clear, ...c.aisles] : undefined}
    label={existing ? 'Existing arrangement' : 'Proposed layout '+c.id} />;
}

type Phase = { k: 'idle' } | { k: 'running'; text: string } | { k: 'done'; res: SuggestResult } | { k: 'error'; text: string };

export function SuggestPanel(props: SuggestPanelProps) {
  const { space, plan, rawPlan } = props;
  const room = plan.rooms.find((r) => r.id === space.id);
  const name = room ? displayName(room, room.id) : space.id;
  const [replace, setReplace] = useState(false);
  const opts = useMemo(() => (replace ? { replace_drawn: true } : {}), [replace]);
  const gen = useMemo(() => generateLayouts(rawPlan, space, opts), [rawPlan, space, opts]);
  const R = useMemo(() => relevantRooms(plan, space.id, isPassable), [plan, space.id]);
  const notDrawn = layoutNotDrawn(plan, space.id);
  const [phase, setPhase] = useState<Phase>({ k: 'idle' });
  const [hover, setHover] = useState<string | null>(null);
  const [clearances, setClearances] = useState(false);
  const [selectedOption, setSelectedOption] = useState(0);
  const dialog = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const scroll = document.body.style.overflow; document.body.style.overflow = 'hidden';
    dialog.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => { document.body.style.overflow = scroll; before?.focus(); };
  }, []);
  // Fidelity dial (§2.8): Draft = screening only; Standard / Thorough = top 3 on the base seed list (5 / 10 days).
  const finalists = FIDELITY[levelOfN(props.seeds.length) ?? 'standard'].suggest.finalists;
  const k = gen.candidates.length, runs = suggestRunCount(k, props.seeds, props.quick_seed, finalists), nRuns = runs.screening + runs.final;
  const eta = props.quick_wall_s ? minText((nRuns * props.quick_wall_s) / 60) : 'ETA after the base quick look';
  const applied = useMemo(() => new Map(gen.candidates.map((c) => {
    const a = applyVariant(plan, { variant_version: '1.0', id: c.id, base: { plan_id: plan.id, plan_hash: hashOf(plan) }, edits: c.edits as VariantEdit[] }, rawPlan);
    return [c.id, Array.isArray(a) ? null : a] as const;
  })), [gen, plan, rawPlan]);

  const start = async () => {
    if (!props.baseScores || !room) return;
    const ac = new AbortController(); abort.current = ac;
    const stated = new Map(gen.candidates.map((c) => [hashOf(applied.get(c.id)!), applyEditsStated(structuredClone(rawPlan), c.edits)]));
    let p = { phase: 'screening' as 'screening' | 'final', done: 0, total: k, runs_left: nRuns };
    let state: 'running' | 'done' | 'cancelled' | 'error' = 'running';
    const per = props.quick_wall_s ?? NaN;
    jobs.add({ id: 'suggest-screen', kind: 'whatif', name: `Suggest layouts ${name}: screening (${k} × 1 seed)`, work: k, progress: () => (p.phase === 'final' ? 1 : p.done / Math.max(1, k)),
      phase: () => (p.phase === 'final' || state === 'done' ? 'done' : state), cancel: () => ac.abort(), etaOf: () => (p.phase === 'screening' ? p.runs_left * per : 0), note: 'never applied automatically · cancel keeps what finished' });
    setPhase({ k: 'running', text: `screening ${k} candidates on the quick-look seed ${props.quick_seed}` });
    try {
      const res = await runSuggest({ plan, stated: rawPlan, quick_seed: props.quick_seed, seeds: props.seeds, config_hash: props.config_hash, build_hash: props.env.build_hash ?? '', scores: props.baseScores, finalists }, space, opts, {
        score: headlessScore({ config: props.config, env: props.env, roomId: space.id, tag: room.tag, statedOf: (a) => stated.get(hashOf(a)) }),
        signal: ac.signal,
        onStage: (st) => { const top = st.ranked[0], c = top ? gen.candidates.find((x) => x.id === top.id) : undefined; setPhase({ k: 'running', text: `final: ranking at ${st.k} of ${props.seeds.length} days · rank 1 now: ${c ? kitWords(c) : '–'} · ${stageLabel(st.k) ?? 'refining'}` }); },
        onProgress: (q) => {
          if (q.phase === 'final' && p.phase === 'screening')
            jobs.add({ id: 'suggest-final', kind: 'whatif', name: `Suggest layouts ${name}: final (${Math.min(finalists, k)} × ${props.seeds.length} seeds)`, work: Math.max(1, runs.final), progress: () => (p.phase === 'final' ? p.done / Math.max(1, runs.final) : 0),
              phase: () => state, cancel: () => ac.abort(), etaOf: () => p.runs_left * per,
              stage: () => `${levelText(props.seeds.length)} · final ${Math.floor(p.done / Math.max(1, Math.min(finalists, k)))} of ${props.seeds.length} days` });
          p = q;
          setPhase({ k: 'running', text: q.phase === 'screening' ? `screening: ${q.done} of ${q.total} candidates` : `final: ${q.done} of ${q.total} runs` });
        },
      });
      state = res.status === 'complete' ? 'done' : 'cancelled';
      void saveSuggestionRecord(res.record);
      setPhase({ k: 'done', res });
    } catch (e) {
      state = ac.signal.aborted ? 'cancelled' : 'error';
      setPhase(ac.signal.aborted ? { k: 'idle' } : { k: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const furnish = () => {
    const edits = furnishBaseline(rawPlan, space);
    if (!edits.length) return;
    props.onUse({ variant_version: '1.0', id: `furnish-${space.id}`, name: `${name} ${FURNISH_LABEL}`, base: { plan_id: plan.id, plan_hash: hashOf(plan) }, edits: edits as VariantEdit[] }, null, `${name}: ${FURNISH_LABEL}. Rule-picked candidate 0 (kit sizes and clearances A); not ranked by a run.`);
  };
  const furnishAll = () => {
    const ids = plan.rooms.filter((r) => layoutNotDrawn(plan, r.id)).map((r) => r.id);
    const edits = ids.flatMap((id) => furnishBaseline(rawPlan, { kind: 'room', id }));
    if (!edits.length) return;
    props.onUse({ variant_version: '1.0', id: 'furnish-all', name: `all layout-not-drawn rooms ${FURNISH_LABEL}`, base: { plan_id: plan.id, plan_hash: hashOf(plan) }, edits: edits as VariantEdit[] }, null, `${ids.length} layout-not-drawn rooms ${FURNISH_LABEL}.`);
  };

  const res = phase.k === 'done' ? phase.res : null;
  const shown = res ? (res.final.length ? res.final : res.screening).slice(0, 3) : [];
  const inR = (c: ScoreCard) => c.rooms.some((r) => R.includes(r.id)) || plan.rooms.some((r) => R.includes(r.id) && r.level === c.level && !!c.pin && pointIn(c.pin, r.polygon));
  const sensitive = room ? EXPOSURE_SENSITIVE.includes(room.tag) : false;
  const first = gen.candidates[selectedOption] ?? gen.candidates[0], firstPlan = first && applied.get(first.id);
  const existingPlaces = plan.targets.filter(t => t.room === space.id && (t.type === 'desk' || t.type === 'seat')).length;
  const pair = (c: LayoutCandidate, a: Plan, show: boolean, letter = String.fromCharCode(66+selectedOption)) => <div className="suggest-pair">
    <figure><figcaption>A · Existing arrangement</figcaption><Thumb base={plan} applied={a} R={R} c={c} hover={false} existing /></figure>
    <figure><figcaption>{letter} · Proposed arrangement</figcaption><Thumb base={plan} applied={a} R={R} c={c} hover={show} /></figure>
  </div>;

  return (
    <div ref={dialog} className="suggestOverlay" role="dialog" aria-modal="true" aria-label={`Suggest layouts for ${name}`} data-testid="suggest-panel" onKeyDown={e => {
      if (e.key === 'Escape') { abort.current?.abort(); props.onClose(); }
      if (e.key === 'Tab') {
        const items = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? []);
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    }}>
      <section className="panel suggest">
        <header>
          <h3>Compare design moves for {name}<span className="slabel" data-testid="suggest-label">{res ? SUGGEST_LABEL : phase.k === 'running' ? 'Simulation ranking in progress' : 'Geometry preview · not yet simulation-ranked'}</span></h3>
          <button className="ghost" onClick={() => { abort.current?.abort(); props.onClose(); }} data-testid="suggest-ignore">Ignore</button>
        </header>
        {!notDrawn && <label className="suggest-replace"><input type="checkbox" checked={replace} disabled={phase.k === 'running'} onChange={e => {setReplace(e.target.checked);setPhase({k:'idle'});setSelectedOption(0);}} /> Preview replacement furniture · applied only if you choose a layout</label>}
        <details className="suggest-setup"><summary>Study setup and assumptions</summary>
        {notDrawn && <p className="sub">Places in {name} are a density lattice (layout not drawn).</p>}
        <p className="sub">{k ? `${k} rule-generated option${k === 1 ? '' : 's'}, each with ${gen.candidates[0].places.desk + gen.candidates[0].places.seat} places` : 'No option fits this room.'}{gen.notes.length ? ` · ${gen.notes.join(' · ')}` : ''}</p>
        {!notDrawn && <p className="sub">Replacement keeps columns, partitions and screens.</p>}
        <p className="suggest-keep">Keep the existing arrangement as an option. Compare the spatial change, its measured effect and the places retained before choosing. Nothing is applied automatically.</p>
        <p className="sub">Drawings focus on this room and its thresholds. The ranking also includes next-door rooms.</p>
        </details>
        {(phase.k === 'idle' || phase.k === 'error') && (
          <div className="sactions">
            <button disabled={!k || !props.baseScores} onClick={start} data-testid="suggest-run">Run the suggestion: {runs.screening} screening + {runs.final} final runs ({eta})</button>
            {!props.baseScores && <span className="muted">needs the base run set (all {props.seeds.length} days) first</span>}
            <button className="ghost" disabled={!k} onClick={furnish} data-testid="furnish-rule" title="Candidate 0 of the fixed order, not ranked by a run">Furnish by rule (assumed)</button>
            <button className="ghost" onClick={furnishAll}>Furnish all layout-not-drawn rooms by rule</button>
          </div>
        )}
        {phase.k === 'running' && <div className="suggest-inline-progress" role="status"><p className="sub" data-testid="suggest-progress">{phase.text} · this comparison stays here</p><button className="ghost" onClick={() => abort.current?.abort()}>Stop layout comparison</button></div>}
        {phase.k === 'error' && <p className="err">{phase.text}</p>}
        <label className="suggest-clearances"><input type="checkbox" checked={clearances} onChange={e => setClearances(e.target.checked)} /> Show proposed aisles and keep-clear areas</label>
        {!res && gen.candidates.length > 0 && <div className="study-options" role="group" aria-label="Preview layout options"><span>Compare existing with</span>{gen.candidates.slice(0,3).map((c,i) => <button key={c.id} aria-pressed={i===selectedOption} onClick={() => setSelectedOption(i)}>{String.fromCharCode(66+i)} · Layout {i+1}<small>{c.places.desk} desks · {c.places.seat} seats</small></button>)}</div>}
        {!res && firstPlan && <section className="suggest-preview"><h4>{selectedOption === 0 ? 'First' : `Option ${selectedOption+1}:`} rule-generated option · not yet simulation-ranked</h4>{pair(first, firstPlan, clearances)}<p className="sub">{kitWords(first)}. Existing: {existingPlaces} drawn desk / seat targets · proposed: {first.places.desk + first.places.seat} places. Kit sizes and clearances are assumptions.</p></section>}
        {!res && gen.candidates.length > 0 && <section className="study-comparison"><h2>Compare the benefit with the space you give up.</h2><div className="study-table-wrap"><table><thead><tr><th>Design move</th><th>Time lost in this room<br />and next door</th><th>Change from existing</th><th>Whole-floor time lost<br />person-min/day</th><th>Seating cost</th></tr></thead><tbody><tr><td><strong>A · Existing arrangement</strong></td><td>Run-set evidence</td><td>Reference</td><td>Not available</td><td>{existingPlaces} drawn places</td></tr>{gen.candidates.slice(0,3).map((c,i) => <tr key={c.id} className={i===selectedOption?'selected':''}><td><button onClick={() => setSelectedOption(i)}><strong>{String.fromCharCode(66+i)} · Layout {i+1}</strong></button></td><td>Not yet simulated</td><td>Not yet measured</td><td>Not yet simulated</td><td>{c.places.desk} desks + {c.places.seat} seats<small>{c.places.desk+c.places.seat-existingPlaces >= 0 ? '+' : ''}{c.places.desk+c.places.seat-existingPlaces} places</small></td></tr>)}</tbody></table></div></section>}
        {res && (
          <>
            {res.status === 'cancelled' && <p className="warn">Cancelled: screened on 1 seed.</p>}
            <p className="sub" data-testid="suggest-basis">Ranking basis: people affected × time lost, problems in {name} and next-door rooms, {res.final.length ? props.seeds.length : 1} seed{res.final.length && props.seeds.length > 1 ? 's' : ''}{sensitive ? '; then exposure' : ''}.{finalists === 0 ? ' Draft: screening only (no finals).' : ''} <StageLabel label={stageLabel(res.final.length ? props.seeds.length : 1)} /> <UnstableFlag u={res.unstable ? { unstable: true, text: res.unstable.text } : null} /></p>
            {res.final[0]?.vs_next?.within_noise && <p className="warn" data-testid="suggest-noise">Top two within noise: choose on design grounds.</p>}
            <div className="study-options" role="group" aria-label="Ranked layout options"><span>Compare existing with</span>{shown.map((r,i) => <button key={r.id} aria-pressed={i===Math.min(selectedOption,shown.length-1)} onClick={() => setSelectedOption(i)}>{String.fromCharCode(66+i)} · Ranked layout {r.rank}</button>)}</div>
            <div className="scards">
              {shown.map((r, i) => {
                const c = res.candidates.find((x) => x.id === r.id)!, a = applied.get(c.id);
                const st = props.baseScores ? statusesInR(props.baseScores, res.runs[c.id].per_seed, inR) : [];
                const better = st.filter((x) => x.status === 'gone' || x.status === 'smaller'), worse = st.filter((x) => x.status === 'larger' || x.status === 'new');
                return (
                  <article key={r.id} className={`scard${i===Math.min(selectedOption,shown.length-1)?' selected':''}`} data-testid={`suggest-card-${r.rank}`} onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)}>
                    <header><span className="num">{r.rank}</span><b>{kitWords(c)}</b></header>
                    {a && pair(c, a, clearances || hover === r.id, String.fromCharCode(66+i))}
                    <div className="suggest-consequence"><h4>What changes with this move</h4>
                    <p>{c.places.desk + c.places.seat} places · {r.code_failure ? 'code failure · ' : ''}{(r.S / 60).toFixed(0)} person-min a day lost in {name} and next door</p>
                    <p>Existing: {existingPlaces} drawn desk / seat targets · proposed: {c.places.desk} desks + {c.places.seat} seats.</p>
                    <p>{deltaText(r)}{sensitive && r.exposure !== null ? ` · exposure ${r.exposure.toFixed(2)}` : ''}</p>
                    <p className="ok">Improved: {better.length ? better.map((x) => `${x.id} (${STATUS_TEXT[x.status]})`).join(', ') : '–'}</p>
                    <p className="bad">Worse: {worse.length ? worse.map((x) => `${x.id} (${STATUS_TEXT[x.status]})`).join(', ') : '–'}</p>
                    <button onClick={() => { const u = useLayout(plan, res, r.rank); props.onUse(u.variant, u.origin, `${SUGGEST_LABEL} ${r.rank} for ${name}: ${kitWords(c)}. Edit it as any variant.`); }} data-testid={`suggest-use-${r.rank}`}>Use this layout</button>
                    </div>
                  </article>
                );
              })}
            </div>
            <section className="study-comparison"><h2>Compare the benefit with the space you give up.</h2><div className="study-table-wrap"><table><thead><tr><th>Design move</th><th>Time lost in this room<br />and next door · person-min/day</th><th>Change from existing</th><th>Whole-floor time lost<br />person-min/day</th><th>Seating cost</th></tr></thead><tbody>{shown.map((r,i) => { const c=res.candidates.find(c=>c.id===r.id)!; return <tr key={r.id} className={i===Math.min(selectedOption,shown.length-1)?'selected':''}><td><button onClick={()=>setSelectedOption(i)}><strong>{String.fromCharCode(66+i)} · Ranked layout {r.rank}</strong></button></td><td>{(r.S/60).toFixed(1)}</td><td>{deltaText(r)}</td><td>Not available</td><td>{c.places.desk} desks + {c.places.seat} seats<small>{c.places.desk+c.places.seat-existingPlaces >= 0 ? '+' : ''}{c.places.desk+c.places.seat-existingPlaces} places</small></td></tr>; })}</tbody></table></div></section>
            <p className="muted">Depends on: {SUGGEST_ASSUMPTIONS.join(' · ')}. Robustness: not tested.</p>
          </>
        )}
      </section>
    </div>
  );
}

function pointIn([x, y]: [number, number], p: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
