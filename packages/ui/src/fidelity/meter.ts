// Confidence meter (spec §11.6, owner 2026-10-23): per result, the weakest of three ordinal parts, Low / Medium / High
// (A). No numeric score; the parts are always shown beside it.
//   fidelity:   High when k ≥ 5 and not unstable; Low when k < 5 or unstable (stage k of the level's target: "3 of 5 days");
//   class:      the existing confidence.ts class: geometry, sourced → High; assumption → Medium; artefact → no meter;
//   robustness: holds → High; not tested → Medium; depends → Low (the assumption named).
// Geometry results are High with no stage.
import type { ConfidenceClass } from '../app/design/confidence';
import type { RobustStatus } from '../ab/robustness';

export type MeterLevel = 'Low' | 'Medium' | 'High';
export interface MeterInput {
  /** Stage reached (seeds behind the number); ignored for geometry. */ k: number;
  /** The level's target seed count ("of 5 days"). */ target: number;
  unstable: boolean;
  cls: ConfidenceClass;
  /** Robustness of the verdict: 'pending' counts as not tested. Absent = not tested. */ robust?: RobustStatus;
  /** The assumption a "depends" names. */ dependsOn?: string;
}
export interface MeterPart { name: 'fidelity' | 'class' | 'robustness'; level: MeterLevel; text: string }
export interface Meter { level: MeterLevel; parts: MeterPart[]; text: string }

const ORDER: Record<MeterLevel, number> = { Low: 0, Medium: 1, High: 2 };
const weakest = (xs: readonly MeterLevel[]): MeterLevel => xs.reduce((a, b) => (ORDER[b] < ORDER[a] ? b : a), 'High' as MeterLevel);
const CLASS_TEXT: Record<ConfidenceClass, string> = { geometry: 'geometry · exact', sourced: 'sourced behaviour', assumption: 'assumption-driven', artefact: 'artefact' };

/** The meter, or null for an artefact (greyed as today, no meter). */
export function meterOf(x: MeterInput): Meter | null {
  if (x.cls === 'artefact') return null;
  if (x.cls === 'geometry') {
    const parts: MeterPart[] = [{ name: 'class', level: 'High', text: CLASS_TEXT.geometry }];
    return { level: 'High', parts, text: 'High · geometry, exact (no stage)' };
  }
  const fid: MeterPart = {
    name: 'fidelity',
    level: x.k >= 5 && !x.unstable ? 'High' : 'Low',
    text: `${x.k} of ${x.target} day${x.target === 1 ? '' : 's'}${x.unstable ? ' · unstable' : ''}`,
  };
  const cls: MeterPart = { name: 'class', level: x.cls === 'assumption' ? 'Medium' : 'High', text: CLASS_TEXT[x.cls] };
  const r = x.robust === 'holds' ? 'holds' : x.robust === 'depends' ? 'depends' : 'not tested';
  const rob: MeterPart = { name: 'robustness', level: r === 'holds' ? 'High' : r === 'depends' ? 'Low' : 'Medium', text: r === 'depends' ? `depends on ${x.dependsOn ?? 'an assumption'}` : r };
  const parts = [fid, cls, rob], level = weakest(parts.map((p) => p.level));
  return { level, parts, text: `${level} · ${parts.map((p) => p.text).join(' · ')}` };
}
