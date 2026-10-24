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
function Thumb({ base, applied, R, c, hover }: { base: Plan; applied: Plan; R: string[]; c: LayoutCandidate; hover: boolean }) {
  const rooms = applied.rooms.filter((r) => R.includes(r.id));
  const pts = rooms.flatMap((r) => r.polygon);
  if (!pts.length) return null;
  const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
  const W = 240, s = W / Math.max(1e-6, x1 - x0, y1 - y0), H = (y1 - y0) * s;
  const P = (p: [number, number]) => `${((p[0] - x0) * s).toFixed(1)},${((y1 - p[1]) * s).toFixed(1)}`;
  const poly = (ps: [number, number][]) => ps.map(P).join(' ');
  const added = new Set(c.edits.filter((e: any) => !e.kind && e.op === 'add').map((e: any) => e.element.id as string));
  const room = applied.rooms.find((r) => r.id === c.space.id);
  return (
    <svg className="sthumb" width={W} height={H + 2} viewBox={`-1 -1 ${W + 2} ${H + 2}`} role="img" aria-label={`Layout ${c.id}`}>
      {base.rooms.filter((r) => R.includes(r.id)).map((r) => <polygon key={`b-${r.id}`} points={poly(r.polygon)} className="sbase" />)}
      {rooms.map((r) => <polygon key={r.id} points={poly(r.polygon)} className={r.id === c.space.id ? 'sroom sel' : 'sroom'} />)}
      {hover && c.keep_clear.map((k, i) => <polygon key={`k${i}`} points={poly(k.polygon as [number, number][])} className={`skc ${k.reason}`} />)}
      {hover && c.aisles.map((a, i) => <polygon key={`a${i}`} points={poly(a.polygon as [number, number][])} className={`saisle ${a.class}`} />)}
      {applied.obstacles.filter((o) => o.polygon && o.level === room?.level && o.polygon.some((p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1)).map((o) => <polygon key={o.id} points={poly(o.polygon!)} className={added.has(o.id) ? 'sfurn' : 'sobs'} />)}
      {applied.targets.filter((t) => t.room === c.space.id).map((t) => <circle key={t.id} cx={(t.point[0] - x0) * s} cy={(y1 - t.point[1]) * s} r={2} className={`st ${t.type}`} />)}
    </svg>
  );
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
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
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

  return (
    <div className="suggestOverlay" role="dialog" aria-label={`Suggest layouts for ${name}`} data-testid="suggest-panel">
      <section className="panel suggest">
        <header>
          <h3><span className="slabel" data-testid="suggest-label">{SUGGEST_LABEL}</span> · layouts for {name}</h3>
          <button className="ghost" onClick={() => { abort.current?.abort(); props.onClose(); }} data-testid="suggest-ignore">Ignore</button>
        </header>
        {notDrawn && <p className="sub">Places in {name} are a density lattice (layout not drawn).</p>}
        <p className="sub">{k ? `${k} rule-generated option${k === 1 ? '' : 's'}, each with ${gen.candidates[0].places.desk + gen.candidates[0].places.seat} places` : 'No option fits this room.'}{gen.notes.length ? ` · ${gen.notes.join(' · ')}` : ''}</p>
        {!notDrawn && <label className="sub"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> replace the drawn furniture (columns, partitions and screens are kept)</label>}
        {phase.k === 'idle' && (
          <div className="sactions">
            <button disabled={!k || !props.baseScores} onClick={start} data-testid="suggest-run">Run the suggestion: {runs.screening} screening + {runs.final} final runs ({eta})</button>
            {!props.baseScores && <span className="muted">needs the base run set (all {props.seeds.length} days) first</span>}
            <button className="ghost" disabled={!k} onClick={furnish} data-testid="furnish-rule" title="Candidate 0 of the fixed order, not ranked by a run">Furnish by rule (assumed)</button>
            <button className="ghost" onClick={furnishAll}>Furnish all layout-not-drawn rooms by rule</button>
          </div>
        )}
        {phase.k === 'running' && <p className="sub" data-testid="suggest-progress">{phase.text} · in Jobs (cancel keeps what finished)</p>}
        {phase.k === 'error' && <p className="err">{phase.text}</p>}
        {res && (
          <>
            {res.status === 'cancelled' && <p className="warn">Cancelled: screened on 1 seed.</p>}
            <p className="sub" data-testid="suggest-basis">Ranking basis: people affected × time lost, problems in {name} and next-door rooms, {res.final.length ? props.seeds.length : 1} seed{res.final.length && props.seeds.length > 1 ? 's' : ''}{sensitive ? '; then exposure' : ''}.{finalists === 0 ? ' Draft: screening only (no finals).' : ''} <StageLabel label={stageLabel(res.final.length ? props.seeds.length : 1)} /> <UnstableFlag u={res.unstable ? { unstable: true, text: res.unstable.text } : null} /></p>
            {res.final[0]?.vs_next?.within_noise && <p className="warn" data-testid="suggest-noise">Top two within noise: choose on design grounds.</p>}
            <div className="scards">
              {shown.map((r) => {
                const c = res.candidates.find((x) => x.id === r.id)!, a = applied.get(c.id);
                const st = props.baseScores ? statusesInR(props.baseScores, res.runs[c.id].per_seed, inR) : [];
                const better = st.filter((x) => x.status === 'gone' || x.status === 'smaller'), worse = st.filter((x) => x.status === 'larger' || x.status === 'new');
                return (
                  <article key={r.id} className="scard" data-testid={`suggest-card-${r.rank}`} onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)}>
                    <header><span className="num">{r.rank}</span><b>{kitWords(c)}</b></header>
                    {a && <Thumb base={plan} applied={a} R={R} c={c} hover={hover === r.id} />}
                    <p>{c.places.desk + c.places.seat} places · {r.code_failure ? 'code failure · ' : ''}{(r.S / 60).toFixed(0)} person-min a day lost in {name} and next door</p>
                    <p>{deltaText(r)}{sensitive && r.exposure !== null ? ` · exposure ${r.exposure.toFixed(2)}` : ''}</p>
                    <p className="ok">Improved: {better.length ? better.map((x) => `${x.id} (${STATUS_TEXT[x.status]})`).join(', ') : '–'}</p>
                    <p className="bad">Worse: {worse.length ? worse.map((x) => `${x.id} (${STATUS_TEXT[x.status]})`).join(', ') : '–'}</p>
                    <button onClick={() => { const u = useLayout(plan, res, r.rank); props.onUse(u.variant, u.origin, `${SUGGEST_LABEL} ${r.rank} for ${name}: ${kitWords(c)}. Edit it as any variant.`); }} data-testid={`suggest-use-${r.rank}`}>Use this layout</button>
                  </article>
                );
              })}
            </div>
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
