// Stage wording (spec §11.6, owner 2026-10-23): Draft labels below k = 5, the "unstable" flag, and the decision-grade
// "clearly" qualifier. Pure: every view renders `text` / `label` from here, so what the gate reads is what is shown.
// Today's verdict classes (`rowVerdict`, card statuses) are never changed; "clearly" is an added qualifier only.
import { material, materialKind } from '../app/design/thresholds';
import { rowVerdict, sameMark, shownVerdict, type Row, type RowVerdict } from '../ab/scorecard';
import { EXACT_THRESHOLD_PS, type CardCompare, type CardStatus } from '../app/diagnosis/compare';

export const LABEL_1 = 'no ± yet · Draft · 1 day · direction only';
export const LABEL_3 = 'Draft · 3 days · provisional';

/** The Draft label of a simulated number at stage k (null from k = 5 on: Standard and above). */
export function stageLabel(k: number): string | null {
  if (k >= 5) return null;
  return k <= 1 ? LABEL_1 : k === 3 ? LABEL_3 : `Draft · ${k} days · provisional`;
}

/** "1 day", "3 days", … */
export const daysText = (k: number) => `${k} day${k === 1 ? '' : 's'}`;

export interface Instability { unstable: boolean; between: [number, number] | null; text: string | null }
export type StagedResult = { k: number; row: Row } | { k: number; card: CardCompare } | { k: number; d: -1 | 0 | 1 };

/** Direction class of a row: 0 inside the materiality band (scorecard `material`) or at 0, else the sign of Δ̄. */
export const rowDirection = (r: Row): -1 | 0 | 1 => {
  const m = r.d.mean;
  if (!Number.isFinite(m) || m === 0 || r.d.material === false) return 0;
  return m < 0 ? -1 : 1;
};
/** Direction class of a card: 0 when |Δ̄| is under 1 person-minute a day (or no paired delta), else its sign. */
export const cardDirection = (c: CardCompare): -1 | 0 | 1 => {
  const m = c.delta?.mean;
  if (m === undefined || !Number.isFinite(m) || Math.abs(m) < EXACT_THRESHOLD_PS) return 0;
  return m < 0 ? -1 : 1;
};
/** Direction class of a plain score difference against a band (suggest / what-if card scores). */
export const bandDirection = (delta: number, band = EXACT_THRESHOLD_PS): -1 | 0 | 1 => (!Number.isFinite(delta) || Math.abs(delta) < band ? 0 : delta < 0 ? -1 : 1);

export const unstableText = (j: number, k: number) => `unstable: changed direction between ${j} and ${k} days`;

/**
 * Unstable flag over the reached stages of one result, ascending k: two consecutive reached stages with non-zero,
 * different direction classes. Sticky: the first flip is kept and named whatever later stages show.
 */
export function instability(stages: readonly StagedResult[]): Instability {
  let prev: { k: number; d: number } | null = null;
  for (const s of stages) {
    const d = 'row' in s ? rowDirection(s.row) : 'card' in s ? cardDirection(s.card) : s.d;
    if (prev && prev.d !== 0 && d !== 0 && prev.d !== d) return { unstable: true, between: [prev.k, s.k], text: unstableText(prev.k, s.k) };
    prev = { k: s.k, d };
  }
  return { unstable: false, between: null, text: null };
}

export interface StageCtx { k: number; unstable: boolean }

/** §11.6 decision grade: k ≥ 5, CI wholly one side of 0 with its near end outside the band, not unstable. */
function decisionGrade(mean: number, ci: number, k: number, unstable: boolean, outside: (near: number) => boolean): boolean {
  if (k < 5 || unstable || !Number.isFinite(mean) || !Number.isFinite(ci) || !(Math.abs(mean) > ci)) return false;
  return outside(Math.sign(mean) * (Math.abs(mean) - ci));
}

export interface RowWording { verdict: RowVerdict; clearly: boolean; label: string | null; text: string }
export function rowWording(row: Row, { k, unstable }: StageCtx): RowWording {
  const verdict = rowVerdict(row), exact = row.d.verdict === 'geometry: exact';
  const label = exact ? null : stageLabel(k);
  const clearly = !exact && (verdict === 'better' || verdict === 'worse') && row.sa !== undefined
    && decisionGrade(row.d.mean, row.d.ci, k, unstable, (near) => material(near, row.sa!.mean, materialKind(row.unit)));
  const shown = exact ? verdict : shownVerdict(row, k <= 1);
  const words = clearly ? `clearly ${verdict}` : shown === 'same' ? sameMark(row) : shown;
  return { verdict, clearly, label, text: [words, label].filter(Boolean).join(' · ') };
}

export interface CardWording { status: CardStatus; clearly: boolean; label: string | null; text: string }
export function cardWording(card: CardCompare, { k, unstable }: StageCtx): CardWording {
  const exact = !card.delta, label = exact ? null : stageLabel(k);
  const clearly = !exact && (card.status === 'smaller' || card.status === 'larger')
    && decisionGrade(card.delta!.mean, card.delta!.ci, k, unstable, (near) => Math.abs(near) >= EXACT_THRESHOLD_PS);
  return { status: card.status, clearly, label, text: [clearly ? `clearly ${card.status}` : card.status, label].filter(Boolean).join(' · ') };
}
