// Hover glossary (P6 visual review round 4, R4-FIX2d): technical shorthand keeps its short form on screen and explains
// itself on hover, in plain words. Round 5 (R5-FIX9): first-read text no longer uses "p·s", "p/min/m" or "pp"; the
// remaining terms explain themselves on hover.
import { useState, type ReactNode } from 'react';
import { LIBRARY } from '@behavior-sim/sim-core';

/** "per working day": the office entry's `nouns.day` (programme library, §11.5; owner 2026-10-22, D1–D10, step 2). */
const OFFICE_DAY = LIBRARY.entries.find((e) => e.id === 'office')!.judge.nouns.day;

export const GLOSSARY: Record<string, string> = {
  'person-seconds': 'time lost waiting, added up over people (10 people waiting 3 s each = 30 person-seconds)',
  'crowding grade': 'crowding grade A (free) to F (jammed)',
  LOS: 'crowding grade A (free) to F (jammed)',
  p90: 'busiest 10 %',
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

/** Plain-word glossary of the words the results use (UX loop 1, R6e), with the "= same" / "≈ same" legend. */
export const HEADER_GLOSSARY: [string, string][] = [
  ['simulated day', 'one simulated working day: the same plan and scenario, with its own arrivals and choices. Several days give an average and a range.'],
  ['average, range ±x', 'the average over the simulated days, and how far it would likely move with more days (95 % confidence interval).'],
  ['busiest 10 %', 'the value that only the worst tenth of desks, waits or people reach (90th percentile).'],
  ['person-seconds', 'time lost, added up over people: 10 people waiting 3 s each = 30 person-seconds.'],
  ['provisional', 'from one simulated day only: the direction may change when the other days finish.'],
  ['= same', 'the two plans give exactly the same number (the same geometry, or no difference at all).'],
  ['≈ same', 'there is a difference, but it is too small to act on (under 1 s or 5 %), or within the day-to-day spread.'],
  ['✓ Pass', 'a check that needs no change: within its limit, or too close to it to matter.'],
  ['crowding grade A–F', 'how much space each person has where people stand: A = free walking … F = jammed (Fruin walkway levels).'],
  ['seconds looked at per m²', 'how long eyes rest on each square metre of floor or wall, per 100 hours of people on the floor.'],
  ["minutes in passers' view", `how long a desk or room is seen by people walking or standing nearby, per ${OFFICE_DAY}.`],
  ['◆ exact · ● measured · ○ assumed · △ model note', 'what a number rests on: the plan geometry (exact), measured behaviour from published studies, an assumption (hover the pill for which), or a model artefact. Hover any pill for its sources.'],
  ['Base / Variant', 'in What-if: Base is the plan as drawn; Variant is your edited copy of it.'],
  ['plan A / plan B', 'in Compare two plans: two different plans, simulated with the same people on the same days.'],
];

export function GlossaryButton() {
  const [open, setOpen] = useState(false);
  return (
    <span className="glossbtn">
      <button aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>Glossary</button>
      {open && (
        <div className="glosspop" role="dialog" aria-label="Glossary">
          <dl>{HEADER_GLOSSARY.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
          <button className="ghost inline" onClick={() => setOpen(false)}>close</button>
        </div>
      )}
    </span>
  );
}
