// Compare on the diagnosis (spec §11.2 "Compare on the diagnosis"; owner 2026-10-22, tier 2): the variant's diagnosis
// is re-derived from its own runs; each base card shows base → variant and a status, matched by Problem.id.
//   geometry cards (exact): gone / smaller / larger (score differs by ≥ 1 person-minute a day) / unchanged;
//   simulated cards: gone / smaller / larger when the paired 95 % CI of the score excludes 0 / within noise;
//     one paired seed (quick look): "1 seed — direction only";
//     missing scores or no finite paired measurements: "Not quantified" (no uncertainty claim);
//   a variant card with no base id: new (a cost of the move, after the base cards).
import { tQuantile } from '../../runset/aggregate';

export type CardStatus = 'gone' | 'room replaced' | 'smaller' | 'larger' | 'unchanged' | 'within noise' | '1 seed — direction only' | 'Not quantified' | 'new';
export interface Card { id: string; exact: boolean; /** person-s a day */ score: number | null; per_seed?: Record<string, number> }
export interface CardSide { cards: readonly Card[] }
export interface CardCompare {
  id: string; status: CardStatus;
  base: number | null; variant: number | null;
  /** Paired mean difference over the common seeds, with the CI half-width when ≥ 2 pairs. */
  delta?: { mean: number; ci: number; n: number };
}

/** One person-minute a day: the geometry-card threshold. */
export const EXACT_THRESHOLD_PS = 60;

/**
 * Statuses of the base cards (base order), then the variant-only cards ("new"). `merged` maps a room id a merge removed
 * to the room that kept its id: a base card naming the removed room is matched to the kept room's card, else it is
 * "room replaced", not "gone".
 */
export function compareCards(base: CardSide, variant: CardSide, merged: Readonly<Record<string, string>> = {}): CardCompare[] {
  const V = new Map(variant.cards.map((c) => [c.id, c]));
  const out: CardCompare[] = [];
  const used = new Set<string>();
  for (const b of base.cards) {
    let v = V.get(b.id);
    const gone = Object.keys(merged).find((r) => b.id.endsWith(`-${r}`) || b.id === r);
    if (!v && gone) {
      v = V.get(b.id.slice(0, b.id.length - gone.length) + merged[gone]);
      if (!v) { out.push({ id: b.id, status: 'room replaced', base: b.score, variant: null }); continue; }
      used.add(v.id);
    }
    if (!v) { out.push({ id: b.id, status: 'gone', base: b.score, variant: null }); continue; }
    if (b.score === null || v.score === null || !Number.isFinite(b.score) || !Number.isFinite(v.score)) {
      out.push({ id: b.id, status: 'Not quantified', base: Number.isFinite(b.score) ? b.score : null, variant: Number.isFinite(v.score) ? v.score : null });
      continue;
    }
    if (b.exact) {
      const d = v.score - b.score;
      out.push({ id: b.id, status: Math.abs(d) >= EXACT_THRESHOLD_PS ? (d < 0 ? 'smaller' : 'larger') : 'unchanged', base: b.score, variant: v.score });
      continue;
    }
    const seeds = Object.keys(b.per_seed ?? {}).filter((s) => v.per_seed && s in v.per_seed && Number.isFinite(b.per_seed![s]) && Number.isFinite(v.per_seed[s]));
    const d = seeds.map((s) => v.per_seed![s] - b.per_seed![s]).filter(Number.isFinite), n = d.length;
    if (n <= 1) {
      out.push({ id: b.id, status: n === 1 ? '1 seed — direction only' : 'Not quantified', base: b.score, variant: v.score, ...(n === 1 ? { delta: { mean: d[0], ci: NaN, n } } : {}) });
      continue;
    }
    const mean = d.reduce((s, x) => s + x, 0) / n, sd = Math.sqrt(d.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1));
    const ci = (tQuantile(0.975, n - 1) * sd) / Math.sqrt(n);
    if (!Number.isFinite(mean) || !Number.isFinite(ci)) {
      out.push({ id: b.id, status: 'Not quantified', base: b.score, variant: v.score });
      continue;
    }
    out.push({ id: b.id, status: Math.abs(mean) > ci ? (mean < 0 ? 'smaller' : 'larger') : 'within noise', base: b.score, variant: v.score, delta: { mean, ci, n } });
  }
  const B = new Set(base.cards.map((c) => c.id));
  for (const v of variant.cards) if (!B.has(v.id) && !used.has(v.id)) out.push({ id: v.id, status: 'new', base: null, variant: v.score });
  return out;
}

/** Status words as shown on a card. */
export const STATUS_TEXT: Record<CardStatus, string> = {
  gone: 'gone', 'room replaced': 'room replaced', smaller: 'smaller', larger: 'larger', unchanged: 'unchanged', 'within noise': 'within noise',
  '1 seed — direction only': '1 seed — direction only', 'Not quantified': 'Not quantified', new: 'new — a cost of the move',
};
