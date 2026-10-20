// A/B scorecard rows and the plain summary (pure: no React, no canvas), shared by the Scorecard view, the CSV and the
// headless reports. Moved out of AbView.tsx with the owner decisions of 2026-10-20: materiality band (item 2), the café
// peak ÷ seats row (item 4), the 3-line plain summary (item 4), per-arrived-person basis with descriptive totals and
// encounter rates and a density-adjusted row (items 1, 6).
import { fmt } from '../charts/format';
import { amenityLabel, PS_DAY, worstElement, type DesignModel, type MetricDef, type Question } from '../app/design/model';
import { pairedDelta, statOf, type Delta, type Stat } from '../app/design/stats';
import { material, materialKind } from '../app/design/thresholds';

/** One scorecard row: a registry metric, or its per-person companion (`perPerson`: 'arrived' = per person who arrived,
 *  the primary row with the verdict; 'present' = per mean person present, grey, no verdict), or n/a on one level.
 *  `descriptive`: a total that scales with headcount — shown, never a verdict (R4-FIX6a). */
export interface Row { key: string; def: MetricDef; label: string; unit: string; sa?: Stat; sb?: Stat; d: Delta; better: boolean | null; perPerson?: 'arrived' | 'present'; na?: string; descriptive?: boolean; /** Chip after the label (def.chip). */ chip?: string }

/** Unit of a total divided by people ("person-seconds lost a day" ÷ people = "s a day per person"). */
export const perPersonUnit = (u: string) => (u === PS_DAY ? 's lost a day per person' : u === 'per day' ? 'per person per day' : `${u} per person`);
/** A def gets per-person companions when it is a headcount total and not already per area (R3-FIX3). */
export const hasPerPerson = (def: MetricDef) => !!def.total && !/100 m²/.test(def.unit);
/** Per seed (paired): value_i ÷ denominator_i (NaN where the denominator is missing or 0). */
export const perSeed = (values: readonly number[], den: readonly number[]) => values.map((v, i) => (den[i] > 0 ? v / den[i] : NaN));
/** Δ of a share row in percentage points (R3-FIX3 ii). */
export const deltaUnit = (def: MetricDef) => (def.unit === '%' ? ' percentage points' : '');
/** Δ % is left blank for % rows (a difference of percentages is in pp, R4-FIX6b). */
export const showRel = (def: MetricDef) => def.unit !== '%';

/** The one verdict of a scorecard row (R5-FIX8): the rendered cell AND the tally use it. A total that scales with
 *  headcount, an informational or secondary row, a row without a direction and desk utilisation (the scenario drives it)
 *  are descriptive: a grey tag, no pill, out of the tally. A clear difference inside the materiality band is 'same'
 *  (shown "≈ same", owner decision 2026-10-20, item 2). */
export type RowVerdict = 'better' | 'worse' | 'same' | 'descriptive' | 'secondary' | 'na' | 'none';
export function rowVerdict(x: Pick<Row, 'def' | 'better' | 'perPerson' | 'na' | 'descriptive' | 'd'>): RowVerdict {
  if (x.na) return 'na';
  if (x.perPerson === 'present') return 'secondary';
  if (x.descriptive || x.def.info || !x.def.better || x.def.key.startsWith('utilisation')) return 'descriptive';
  if (x.d.verdict === 'no data' || x.d.verdict === 'single seed') return 'none';
  if (x.d.material === false) return 'same';
  return x.better === true ? 'better' : x.better === false ? 'worse' : 'same';
}
/**
 * Quick look (owner decision 2026-10-20): one paired day per plan has no CI, so `rowVerdict` gives 'none'. The quick
 * look still shows the direction that day suggests — the materiality band applied, the better direction of the row — as
 * a PROVISIONAL verdict, replaced when the N paired seeds arrive. Null when the row has a real verdict or no direction.
 */
export function provisionalVerdict(x: Pick<Row, 'def' | 'better' | 'perPerson' | 'na' | 'descriptive' | 'd'>): 'better' | 'worse' | 'same' | null {
  if (x.d.verdict !== 'single seed' || rowVerdict(x) !== 'none' || !Number.isFinite(x.d.mean)) return null;
  if (x.d.material === false || x.d.mean === 0) return 'same';
  if (!x.def.better) return null;
  return (x.def.better === 'lower') === (x.d.mean < 0) ? 'better' : 'worse';
}
/** The verdict a view shows: `rowVerdict`, or in a quick look the provisional one where the row has no CI. */
export function shownVerdict(x: Pick<Row, 'def' | 'better' | 'perPerson' | 'na' | 'descriptive' | 'd'>, provisional = false): RowVerdict {
  const v = rowVerdict(x);
  return provisional && v === 'none' ? provisionalVerdict(x) ?? v : v;
}

/** "≈ same" (inside the materiality band) vs "= same" (the runs do not show a difference). */
export const sameMark = (x: Pick<Row, 'd'>) => (x.d.material === false ? '≈ same' : '= same');

/** The per-question summary (R4-FIX6e; R5-FIX8 from `rowVerdict`, the same predicate as the cells). */
export function questionTally(rows: readonly Pick<Row, 'def' | 'better' | 'perPerson' | 'na' | 'descriptive' | 'd'>[], q: Question, provisional = false): { better: number; worse: number; same: number } {
  const t = { better: 0, worse: 0, same: 0 };
  for (const x of rows) {
    if (x.def.q !== q) continue;
    const v = shownVerdict(x, provisional);
    if (v === 'better') t.better++; else if (v === 'worse') t.worse++; else if (v === 'same') t.same++;
  }
  return t;
}
/** What a row is about, in words for the question sentence (R5-FIX8). */
export function rowPhrase(def: MetricDef): string {
  const m = /^amenity_(.+)_(mean|p90)_s$/.exec(def.key);
  if (m) return m[2] === 'mean' ? `walks to the ${amenityLabel(m[1])}` : `the longest walks to the ${amenityLabel(m[1])}`;
  const P: Record<string, string> = {
    core_walk_mean_s: 'walks to cores', core_walk_p90_s: 'the longest walks to cores', core_cross_share: 'desks crossing the plate', lift_wait_mean_s: 'lift waits', lift_wait_p95_s: 'long lift waits',
    egress_max_m: 'the farthest walk to an exit stair', egress_mean_m: 'walks to an exit stair', egress_over_sprinklered: 'desks beyond the exit travel limit',
    queue_delay_total_ps: 'time lost queueing', queue_delay_worst_ps: 'time lost at the worst element', queue_max: 'the longest queue', queue_wait_mean_s: 'queue waits', queue_wait_p95_s: 'long queue waits',
    held_total_ps: 'time held in a crowd', held_worst_ps: 'time held in a crowd in the worst zone', cafe_peak_per_seat: 'café crowding (peak ÷ seats)',
    rooms_over_capacity: 'rooms over capacity', encounters_per_ph: 'encounters', chance_encounters_per_person_hour: 'chance encounters', copresence_share: 'sitting near a teammate',
    encounters_nonwc_per_ph: 'planned + chance encounters outside the WCs', encounters_nonwc_density: 'planned + chance encounters outside the WCs (density-adjusted)',
  };
  return P[def.key] ?? def.label.toLowerCase();
}
const uniqWords = (xs: string[]) => [...new Set(xs)];
const listWords = (xs: readonly string[]) => (xs.length <= 1 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** One sentence per question from its rows (R5-FIX8): "Q1: B is better on walks to cores; worse on lift waits; the
 *  rest is the same". */
export function questionSentence(rows: readonly Row[], q: Question, provisional = false): string {
  const mine = rows.filter((x) => x.def.q === q), v = (k: RowVerdict) => uniqWords(mine.filter((x) => shownVerdict(x, provisional) === k).map((x) => rowPhrase(x.def)));
  const b = v('better'), w = v('worse'), same = mine.filter((x) => shownVerdict(x, provisional) === 'same').length;
  const pre = provisional ? 'provisional, 1 day: ' : '';
  if (!b.length && !w.length) return `Q${q}: ${pre}${same ? 'no difference worth acting on between A and B' : 'descriptive rows only, no verdict'}.`;
  return `Q${q}: ${pre}${[b.length ? `B is better on ${listWords(b)}` : '', w.length ? `${b.length ? 'worse' : 'B is worse'} on ${listWords(w)}` : '', same ? 'the rest is the same' : ''].filter(Boolean).join('; ')}.`;
}

/** Materiality of a delta (item 2) against A's mean, in the row's unit. */
export function withMaterial(d: Delta, ref: number | undefined, unit: string): Delta {
  return Number.isFinite(d.mean) ? { ...d, material: material(d.mean, ref ?? NaN, materialKind(unit)) } : d;
}

/** The scorecard rows of A vs B (shared by the view, the CSV and the headless reports). */
export function scorecardRows(a: DesignModel, b: DesignModel): Row[] {
  const defs = new Map<string, MetricDef>();
  for (const d of [...a.defs, ...b.defs]) if (!defs.has(d.key)) defs.set(d.key, d);
  const singleLevel = a.people.levels === 1 && b.people.levels === 1;
  const verdictOf = (def: MetricDef, d: Delta) => (!def.better || def.info || !d.clear || d.material === false ? null : def.better === 'lower' ? d.mean < 0 : d.mean > 0);
  const rows: Row[] = [];
  for (const def of [...defs.values()].filter((d) => a.metrics[d.key] || b.metrics[d.key])) {
    if (def.multiLevel && singleLevel) {
      rows.push({ key: def.key, def, label: def.label, unit: def.unit, d: { mean: NaN, ci: NaN, rel: NaN, clear: false, verdict: 'no data' }, better: null, na: 'n/a: single level modelled' });
      continue;
    }
    const sa = a.metrics[def.key], sb = b.metrics[def.key];
    const d = withMaterial(pairedDelta(a.values[def.key] ?? [], b.values[def.key] ?? [], def.kind === 'geometry'), sa?.mean, def.unit);
    const per = hasPerPerson(def);
    const base = namedLabel(def, a, b);
    const label = def.total ? `${base} — total` : base;
    // A total that scales with headcount is descriptive (R4-FIX6a): its per-arrived-person row below carries the verdict.
    rows.push({ key: def.key, def, label, unit: def.unit, sa, sb, d, better: def.total ? null : verdictOf(def, d), descriptive: !!def.total, chip: def.chip });
    if (per) {
      const va = perSeed(a.values[def.key] ?? [], a.people.arrived_distinct ?? []), vb = perSeed(b.values[def.key] ?? [], b.people.arrived_distinct ?? []);
      const pu = perPersonUnit(def.unit), sva = statOf(va), dp = withMaterial(pairedDelta(va, vb), sva.mean, pu);
      rows.push({ key: `${def.key}__per_arrived_person`, def, label: `${base} — per person who arrived`, unit: pu, sa: sva, sb: statOf(vb), d: dp, better: verdictOf(def, dp), perPerson: 'arrived' });
      const pa = perSeed(a.values[def.key] ?? [], a.people.present_mean), pb = perSeed(b.values[def.key] ?? [], b.people.present_mean), dq = pairedDelta(pa, pb);
      rows.push({ key: `${def.key}__per_present_person`, def, label: `${base} — per mean person present (concurrent)`, unit: pu, sa: statOf(pa), sb: statOf(pb), d: dq, better: null, perPerson: 'present' });
    }
  }
  return rows;
}

/** A row label that names the element / zone / room behind it on each side ("(A: Coffee Bar · B: Coffee Bar)"). */
function namedLabel(def: MetricDef, a: DesignModel, b: DesignModel): string {
  const two = (x: string | undefined, y: string | undefined) => `${def.label} (A: ${x ?? 'none'} · B: ${y ?? 'none'})`;
  if (def.key === 'queue_delay_worst_ps') { const wa = worstElement(a), wb = worstElement(b); return wa || wb ? two(wa?.name, wb?.name) : def.label; }
  if (def.key === 'held_worst_ps') { const ha = a.held?.[0], hb = b.held?.[0]; return ha || hb ? two(ha?.name, hb?.name) : def.label; }
  if (def.key === 'cafe_peak_per_seat') return two(a.cafe ? `${a.cafe.name}, ${a.cafe.seats} seats` : undefined, b.cafe ? `${b.cafe.name}, ${b.cafe.seats} seats` : undefined);
  return def.label;
}

/** A value in plain words for the summary: shares in %, seconds and metres with their unit. */
function plainValue(x: Row, s: Stat | undefined): string {
  if (!s || !Number.isFinite(s.mean)) return '—';
  const v = s.mean * (x.def.scale ?? 1);
  if (x.def.unit === '%') return `${fmt(v, 0)} %`;
  const u = x.unit === 's' || /^s /.test(x.unit) ? ' s' : x.unit === 'm' ? ' m' : '';
  return `${fmt(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : 3)}${u}`;
}

/** Size of a difference for the summary ranking (A): a share row by its difference in share points (6 → 0 % of desks is
 *  0.06), any other row by |B − A| ÷ max(|A|, |B|) (0 … 1, symmetric, so neither side's small base dwarfs the rest). */
const sizeOf = (x: Row) => {
  const A = x.sa?.mean ?? NaN, B = x.sb?.mean ?? NaN, m = Math.max(Math.abs(A), Math.abs(B));
  if (!Number.isFinite(A) || !Number.isFinite(B)) return 0;
  return x.def.unit === '%' ? Math.abs(B - A) : m > 0 ? Math.abs(B - A) / m : 0;
};
/** Metric family: the mean and the 90th-percentile row of one walk are one family (one summary line). */
const familyOf = (key: string) => key.replace(/_(mean|p90|p95)(_s|_m)?$/, '').replace(/_(max|mean)_m$/, '');
/** The rows behind the plain summary (item 4): rows with a verdict (material), largest difference first, one per metric
 *  family, up to `n`. */
export function summaryPicks(rows: readonly Row[], n = 3, provisional = false): Row[] {
  const cand = rows.filter((x) => { const v = shownVerdict(x, provisional); return v === 'better' || v === 'worse'; }).sort((p, q) => sizeOf(q) - sizeOf(p));
  const out: Row[] = [], fam = new Set<string>();
  for (const x of cand) {
    if (out.length >= n || fam.has(familyOf(x.def.key))) continue;
    out.push(x); fam.add(familyOf(x.def.key));
  }
  return out;
}
/**
 * The plain summary at the top of the scorecard (owner decision 2026-10-20, item 4): the (up to) three largest
 * differences that carry a verdict (summaryPicks), one plain line each: "Café crowding (peak ÷ seats): B better — B 60 %
 * vs A 142 %, about 42 % of A".
 */
export function summaryLines(rows: readonly Row[], n = 3, provisional = false): string[] {
  const out: string[] = [];
  for (const x of summaryPicks(rows, n, provisional)) {
    const A = x.sa?.mean ?? NaN, B = x.sb?.mean ?? NaN, r = A ? B / A : NaN;
    const size = !Number.isFinite(r) ? '' : r >= 1.8 ? `, about ${fmt(r, 1)}× A` : r > 0 && r <= 0.6 ? `, about ${fmt(100 * r, 0)} % of A` : `, ${r > 1 ? '+' : '−'}${fmt(Math.abs(100 * (r - 1)), 0)} %`;
    const who = `${shownVerdict(x, provisional) === 'better' ? 'B better' : 'B worse'}${provisional && rowVerdict(x) === 'none' ? ' (provisional, 1 day)' : ''}`;
    const phrase = rowPhrase(x.def), Phrase = phrase[0].toUpperCase() + phrase.slice(1);
    out.push(`${Phrase}${x.perPerson === 'arrived' ? ' per person' : ''}: ${who} — B ${plainValue(x, x.sb)} vs A ${plainValue(x, x.sa)}${size}${x.chip ? ` (${x.chip})` : ''}.`);
  }
  return out;
}
