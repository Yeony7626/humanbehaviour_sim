// Hover glossary (P6 visual review round 4, R4-FIX2d): technical shorthand keeps its short form on screen and explains
// itself on hover, in plain words.
import type { ReactNode } from 'react';

export const GLOSSARY: Record<string, string> = {
  'p·s': 'person-seconds lost waiting (10 people × 1 s = 10 p·s)',
  'p/min/m': 'people per minute per metre of door width',
  'crowding grade': 'crowding grade A (free) to F (jammed)',
  LOS: 'crowding grade A (free) to F (jammed)',
  p90: 'slowest tenth',
  'slowest tenth': 'the 10 % of desks with the longest walks (90th percentile)',
  pp: 'percentage points: the difference between two percentages',
};

/** A glossary term with its hover explanation. */
export function Gloss({ t, children }: { t: keyof typeof GLOSSARY | string; children?: ReactNode }) {
  return <abbr className="gloss" title={GLOSSARY[t] ?? t}>{children ?? t}</abbr>;
}

const TERMS = /(p·s|p\/min\/m|\bLOS\b|\bp90\b|slowest tenth)/g;
/** Text with every glossary term wrapped in a hover explanation. */
export function Glossed({ text }: { text: string }) {
  const parts = text.split(TERMS);
  return <>{parts.map((p, i) => (GLOSSARY[p] ? <Gloss key={i} t={p} /> : p))}</>;
}
