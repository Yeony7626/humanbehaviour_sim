// Non-gate evidence wording regressions: uncertainty needs a quantified estimate.
import { expect, it } from 'vitest';
import { compareCards, STATUS_TEXT, type Card } from '../src/app/diagnosis/compare';
import { cardWording } from '../src/fidelity/wording';

const card = (data: Partial<Card> = {}): Card => ({ id: 'held-room', exact: false, score: 120, ...data });
const compare = (base: Partial<Card>, proposed: Partial<Card>) => compareCards({ cards: [card(base)] }, { cards: [card(proposed)] })[0];

it('labels missing diagnosis measurements Not quantified instead of within noise', () => {
  for (const [base, proposed] of [[null, null], [120, null], [null, 120]] as const) {
    const result = compare({ score: base }, { score: proposed });
    expect(result.status).toBe('Not quantified');
    expect(result.delta).toBeUndefined();
    expect(STATUS_TEXT[result.status]).toBe('Not quantified');
    expect(cardWording(result, { k: 5, unstable: false }).text).toBe('Not quantified');
  }
});

it('does not infer uncertainty from absent or disjoint paired seeds', () => {
  expect(compare({}, {}).status).toBe('Not quantified');
  expect(compare({ per_seed: { '1': 120 } }, { per_seed: { '2': 120 } }).status).toBe('Not quantified');
});

it('ignores non-finite seed pairs and never publishes an invalid confidence interval', () => {
  const invalid = compare({ per_seed: { '1': NaN, '2': 120 } }, { per_seed: { '1': 120, '2': Infinity } });
  expect(invalid.status).toBe('Not quantified'); expect(invalid.delta).toBeUndefined();
  const oneValid = compare({ per_seed: { '1': NaN, '2': 120 } }, { per_seed: { '1': 120, '2': 130 } });
  expect(oneValid.status).toBe('1 seed — direction only'); expect(oneValid.delta).toMatchObject({ mean: 10, n: 1 });
});

it('preserves within noise for finite measured differences whose paired confidence interval includes zero', () => {
  const result = compare({ per_seed: { '1': 120, '2': 120, '3': 120 } }, { per_seed: { '1': 110, '2': 120, '3': 130 } });
  expect(result.status).toBe('within noise');
  expect(result.delta?.mean).toBe(0); expect(result.delta?.ci).toBeGreaterThan(0); expect(result.delta?.n).toBe(3);
});

it('does not treat missing exact geometry scores as zero or unchanged', () => {
  expect(compare({ exact: true, score: null }, { exact: true, score: null }).status).toBe('Not quantified');
  expect(compare({ exact: true, score: NaN }, { exact: true, score: 120 }).status).toBe('Not quantified');
  expect(compare({ exact: true, score: 120 }, { exact: true, score: 240 }).status).toBe('larger');
});
