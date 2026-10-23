// The diagnosis cards of a base and its tier-2 variant, ready for `compareCards` (spec §11.2 "Compare on the diagnosis";
// owner 2026-10-22, tier 2). Each card carries its score (person-s a day) and, for a simulated card, its score per seed:
// the card re-derived on that seed's model alone, with the findings of the full set (so a card is present on every seed
// of its side, and only the numbers move with the seed). Geometry cards are exact (one number).
import { buildModel, type DesignModel } from '../design/model';
import { findings as deriveFindings } from '../design/findings';
import { diagnose, type Diagnosis, type Problem } from './derive';
import { compareCards, type Card, type CardCompare } from './compare';

const EXACT = /^exact/;

/** Per card id: the card's score on each seed's model alone (simulated cards only). */
export function perSeedScores(model: DesignModel, name: string): Map<string, Record<string, number>> {
  const out = new Map<string, Record<string, number>>();
  if (model.n < 1 || !model.runs.length) return out;
  const fs = deriveFindings(model);
  model.runs.forEach((run, i) => {
    const rec = model.records[i];
    if (!rec) return;
    const one = buildModel(model.plan, model.config, model.static, [run], [rec]);
    for (const p of diagnose({ model: one, findings: fs, name }).problems) {
      if (p.score === null || !Number.isFinite(p.score)) continue;
      const m = out.get(p.id) ?? {};
      m[String(rec.seed)] = p.score;
      out.set(p.id, m);
    }
  });
  return out;
}

/** The comparison cards of one diagnosis (geometry exact, simulated with per-seed scores). */
export function cardsOf(d: Diagnosis, model: DesignModel, name: string): Card[] {
  const per = d.simulated ? perSeedScores(model, name) : new Map<string, Record<string, number>>();
  return d.problems.map((p) => {
    const exact = EXACT.test(p.seeds);
    return { id: p.id, exact, score: p.score, ...(!exact && per.has(p.id) ? { per_seed: per.get(p.id)! } : {}) };
  });
}

export interface VariantComparison {
  /** Status per base card id (base order). */
  statuses: Map<string, CardCompare>;
  /** Cards only the variant has ("new": a cost of the move), after the base cards. */
  added: Problem[];
  variant: Diagnosis;
  /** Seeds behind the variant's numbers (1 = quick look). */
  n: number;
}

/**
 * Base vs variant diagnosis, both derived as single plans (no partner rows, so a card never appears or goes because of
 * the A/B partner). `merged`: removed room id → the room that kept its id.
 */
export function compareDiagnoses(base: { model: DesignModel; name: string }, variant: { model: DesignModel; name: string }, merged: Readonly<Record<string, string>> = {}): VariantComparison {
  const bd = diagnose({ model: base.model, name: base.name }), vd = diagnose({ model: variant.model, name: variant.name });
  const rows = compareCards({ cards: cardsOf(bd, base.model, base.name) }, { cards: cardsOf(vd, variant.model, variant.name) }, merged);
  const statuses = new Map(rows.filter((r) => r.status !== 'new').map((r) => [r.id, r]));
  const added = rows.filter((r) => r.status === 'new').map((r) => vd.problems.find((p) => p.id === r.id)!).filter(Boolean);
  return { statuses, added, variant: vd, n: variant.model.n };
}
