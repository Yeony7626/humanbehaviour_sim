// Confidence chip (owner decision 2026-10-20): a small label on every finding, Answer line and A/B scorecard row naming
// what the number rests on; an assumption-driven chip names its assumption; the tooltip lists every driving parameter
// and its source (design/confidence.ts).
import type { Confidence } from './design/confidence';

/** A short name of an assumption for the chip ("where lunch is eaten"); the full wording stays in the tooltip. */
export const shortName = (what: string) => what.replace(/^1\.5 m encounter radius.*/, '1.5 m encounter radius').replace(/\s*[:(].*$/, '');

/** The chip text: "assumption-driven · where lunch is eaten +1". */
export function chipText(c: Confidence): string {
  if (c.cls !== 'assumption' || !c.assumptions.length) return c.label;
  return `${c.label} · ${shortName(c.assumptions[0])}${c.assumptions.length > 1 ? ` +${c.assumptions.length - 1}` : ''}`;
}

/** The compact pill (UX loop 1, R6f): a mark and one word; the full provenance is the hover legend (title). */
export const CHIP_SHORT: Record<Confidence['cls'], string> = { geometry: '◆ exact', sourced: '● measured', assumption: '○ assumed', artefact: '△ model note' };

export function ConfidenceChip({ c }: { c: Confidence | null | undefined }) {
  if (!c) return null;
  return <i className={`conf conf-${c.cls}`} data-confidence={c.cls} title={`${chipText(c)}
${c.tip}`} aria-label={chipText(c)}>{CHIP_SHORT[c.cls]}</i>;
}
