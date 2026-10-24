// The page's run controls outside every hash (spec §2.8, §2.4 stress hook; owner 2026-10-23): the fidelity level and
// the stress overlay chosen in the run bar. The level only decides how many seeds and which wording; the overlay is a
// named change of existing run-config fields (its own config.hash). `?fidelity=draft|standard|thorough` and
// `?stress=busy-day` set them from the URL (scripted runs, screenshots). Changing the level never discards runs: the
// per-seed store (runset/cache.ts) serves every seed already simulated.
import { useEffect, useState } from 'react';
import { FIDELITY, type Fidelity } from './levels';
import { stressById, type StressOverlay } from '../scenario/stress';

const qs = (k: string) => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get(k) : null);

class FidelityStore {
  level: Fidelity;
  stress: StressOverlay | null;
  private listeners = new Set<() => void>();
  constructor() {
    const q = qs('fidelity');
    this.level = q === 'draft' || q === 'thorough' || q === 'standard' ? q : 'standard';
    this.stress = stressById(qs('stress'));
  }
  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const l of this.listeners) l(); }
  setLevel(l: Fidelity) { if (l !== this.level) { this.level = l; this.emit(); } }
  setStress(s: StressOverlay | null) { if (s?.id !== this.stress?.id) { this.stress = s; this.emit(); } }
  /** Seeds of the current level (run sets: diagnosis, A/B each side, tier-2 what-if). */
  get seeds() { return FIDELITY[this.level].seeds; }
}

/** The page's one fidelity store. */
export const fidelity = new FidelityStore();

export function useFidelity() {
  const [, tick] = useState(0);
  useEffect(() => fidelity.onChange(() => tick((n) => n + 1)), []);
  return fidelity;
}
