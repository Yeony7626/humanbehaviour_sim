// The fidelity dial's marks on a result (spec §11.6, owner 2026-10-23): the confidence meter (Low / Medium / High with
// its three parts always beside it), the Draft label below 5 days, and the "unstable" flag naming the stages.
import type { Meter } from './meter';
import type { Instability } from './wording';

export function MeterChip({ m }: { m: Meter | null }) {
  if (!m) return null;
  return (
    <span className={`meter m-${m.level.toLowerCase()}`} data-testid="confidence-meter" data-meter={m.level}
      title={`Confidence meter: the weakest of fidelity reached, confidence class and robustness. ${m.parts.map((p) => `${p.name}: ${p.text} (${p.level})`).join('; ')}`}>
      <b>{m.level}</b>{m.parts.map((p) => <i key={p.name} className={`mp m-${p.level.toLowerCase()}`}>{p.text}</i>)}
    </span>
  );
}

export function StageLabel({ label }: { label: string | null }) {
  return label ? <i className="stagelabel" data-testid="stage-label">{label}</i> : null;
}

export function UnstableFlag({ u }: { u: Pick<Instability, 'unstable' | 'text'> | null | undefined }) {
  return u?.unstable ? <span className="unstable" data-testid="unstable-flag" title="The direction of this result flipped between two stages: more simulated days are needed before acting on it.">⚠ {u.text}</span> : null;
}
