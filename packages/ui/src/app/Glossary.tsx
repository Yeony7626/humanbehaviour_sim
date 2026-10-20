// Hover glossary (P6 visual review round 4, R4-FIX2d): technical shorthand keeps its short form on screen and explains
// itself on hover, in plain words. Round 5 (R5-FIX9): first-read text no longer uses "p·s", "p/min/m" or "pp"; the
// remaining terms explain themselves on hover.
import type { ReactNode } from 'react';

export const GLOSSARY: Record<string, string> = {
  'person-seconds': 'time lost waiting, added up over people (10 people waiting 3 s each = 30 person-seconds)',
  'crowding grade': 'crowding grade A (free) to F (jammed)',
  LOS: 'crowding grade A (free) to F (jammed)',
  p90: 'slowest tenth',
  'slowest tenth': 'the 10 % of desks with the longest walks (90th percentile)',
  'percentage points': 'the difference between two percentages',
};

/** A glossary term with its hover explanation. */
export function Gloss({ t, children }: { t: keyof typeof GLOSSARY | string; children?: ReactNode }) {
  return <abbr className="gloss" title={GLOSSARY[t] ?? t}>{children ?? t}</abbr>;
}

const TERMS = /(person-seconds|\bLOS\b|\bp90\b|slowest tenth|percentage points)/g;
/** Text with every glossary term wrapped in a hover explanation. */
export function Glossed({ text }: { text: string }) {
  const parts = text.split(TERMS);
  return <>{parts.map((p, i) => (GLOSSARY[p] ? <Gloss key={i} t={p} /> : p))}</>;
}
