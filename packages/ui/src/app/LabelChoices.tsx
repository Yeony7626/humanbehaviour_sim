// Labels read in context (spec §11.5 "Synonyms and collisions", §1.3 rule 14; owner 2026-10-22, D1–D10, step 2).
// A room label with two meanings ("Lounge": café / kitchen or residential amenity) is resolved by the plan's context and
// listed here, beside the plan, never in its loader warnings. The user picks a meaning once per label: the pick is written
// into the stated file as a plan-level `synonyms` entry (`"^‹escaped label›$": tag`) and the edited file is opened as a
// plan of its own (a new plan.hash, like any edit of the stated file, §1.3 rule 12).
import { useMemo } from 'react';
import { LIBRARY, LIBRARY_HASH, choiceEntry, collisionText, labelReport, type ProgrammeTag, type SynonymAmbiguous } from '@behavior-sim/sim-core';

/** The stated file with the pick of a label written as a plan-level synonym (the one-time choice, §11.5). */
export function withLabelChoice(rawPlan: unknown, label: string, tag: ProgrammeTag): unknown {
  const raw = structuredClone(rawPlan) as Record<string, unknown>;
  const [k, v] = choiceEntry(label, tag);
  raw.synonyms = { ...((raw.synonyms as Record<string, ProgrammeTag> | undefined) ?? {}), [k]: v };
  return raw;
}

/** One line per colliding label (several rooms of one label share the line and the pick). */
export function collisionsByLabel(ws: readonly SynonymAmbiguous[]): { label: string; rooms: string[]; w: SynonymAmbiguous }[] {
  const out = new Map<string, { label: string; rooms: string[]; w: SynonymAmbiguous }>();
  for (const w of ws) { const k = w.label.trim().toLowerCase(), x = out.get(k); if (x) x.rooms.push(w.room); else out.set(k, { label: w.label, rooms: [w.room], w }); }
  return [...out.values()];
}

export function LabelChoices(props: { rawPlan: unknown; onChoose: (raw: unknown, label: string, tag: ProgrammeTag) => void }) {
  const rows = useMemo(() => { try { return collisionsByLabel(labelReport(props.rawPlan)); } catch { return []; } }, [props.rawPlan]);
  if (!rows.length) return null;
  return (
    <details className="label-choices" data-testid="label-choices">
      <summary>{rows.length} room label{rows.length > 1 ? 's' : ''} read in context</summary>
      <ul>
        {rows.map(({ label, rooms, w }) => (
          <li key={label}>
            <span>{collisionText(w)}{rooms.length > 1 ? ` · ${rooms.length} rooms` : ''}.</span>{' '}
            {[...new Set(w.senses.map((s) => s.step2_tag))].map((tag) => (
              <button key={tag} className={tag === w.chosen ? 'on' : ''} title={`write "${label}" → ${tag} into this plan (once; opens the edited plan)`} onClick={() => props.onChoose(withLabelChoice(props.rawPlan, label, tag), label, tag)}>
                {tag === w.chosen ? `keep ${tag}` : `read as ${tag}`}
              </button>
            ))}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** "Programme library 1.0 · 1a2b3c4d" (§2.6 "Library hash"). */
export const libraryFooter = () => `Programme library ${LIBRARY.library_version} · ${LIBRARY_HASH.slice(0, 8)}`;
