// Review metadata is small; models, Maps and typed arrays stay in IndexedDB's structured-clone cache.
import { configHash, hashOf, loadPlan, resolveConfig } from '@behavior-sim/sim-core';
import { cacheKey, type CachedSet } from '../../runset/cache';
import type { SeedSet, StageResult } from '../design/seedSet';
import { matchesRunConfigHash } from '../workspace/evidenceContext';
import type { RetainedDecision } from './studyComparison';

export type PersistenceStatus = 'loading' | 'idle' | 'saving' | 'saved' | 'unavailable' | 'invalid';
export interface SavedDecision {
  version: 1; scope: string; state: 'saving' | 'saved'; decision: RetainedDecision;
  option?: { key: string; cache: string; name: string; merged: Record<string, string> };
}
export interface SavedStudy extends CachedSet { rawPlan: unknown; stages: StageResult[] }

export function retentionKey(base: SeedSet, build: string | undefined): string | null {
  const key = build && cacheKey(base.rawPlan, base.config, base.seeds, build);
  return key ? `behavior-sim-review:v1:${key}` : null;
}

export function readDecision(key: string): { status: PersistenceStatus; value?: SavedDecision } {
  try {
    if (typeof localStorage === 'undefined') return { status: 'unavailable' };
    const text = localStorage.getItem(key);
    if (text === null) return { status: 'idle' };
    const v = JSON.parse(text) as SavedDecision;
    const d = v?.decision;
    if (v?.version !== 1 || v.scope !== key || !d || !['base', 'study'].includes(d.kind)
      || (d.findingId !== undefined && typeof d.findingId !== 'string')
      || (d.roomIds !== undefined && (!Array.isArray(d.roomIds) || !d.roomIds.every(id => typeof id === 'string')))
      || (d.kind === 'study' && (typeof d.key !== 'string' || typeof d.name !== 'string'))
      || (d.kind === 'base' && d.comparedKey !== undefined && typeof d.comparedKey !== 'string')) return { status: 'invalid' };
    const optionKey = d.kind === 'study' ? d.key : d.comparedKey;
    if (optionKey && (!v.option || v.option.key !== optionKey || typeof v.option.name !== 'string'
      || typeof v.option.cache !== 'string' || !v.option.merged || typeof v.option.merged !== 'object'
      || Object.values(v.option.merged).some(id => typeof id !== 'string'))) return { status: 'invalid' };
    if (v.state !== 'saved') return { status: 'invalid' };
    return { status: 'loading', value: v };
  } catch { return { status: 'invalid' }; }
}

export function writeDecision(key: string, value: SavedDecision): boolean {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

/** Validate all identity fields before SeedSet.restore, which itself is only a model hydrator. */
export function matchingSavedSet(c: CachedSet | null, set: SeedSet, build: string, key: string): c is CachedSet {
  try {
    if (!c || c.key !== key || !c.model || !c.summary || !Number.isFinite(c.duration) || c.duration <= 0) return false;
    const m = c.model, n = set.seeds.length, plan = loadPlan(set.rawPlan);
    if (Array.isArray(plan) || hashOf(m.plan) !== hashOf(plan)
      || configHash(m.config) !== configHash(resolveConfig(set.config))
      || m.n !== n || m.records.length !== n || new Set(set.seeds).size !== n
      || m.records.some((r, i) => r.seed !== set.seeds[i] || r.build_hash !== build
        || r.plan.hash !== hashOf(m.plan) || !matchesRunConfigHash(r.config.hash, m.config))) return false;
    const s = c.summary;
    return s.n === n && s.plan_hash === hashOf(m.plan) && s.build_hash === build
      && matchesRunConfigHash(s.config_hash, m.config) && s.seeds.length === n && s.seeds.every((seed, i) => seed === set.seeds[i]);
  } catch { return false; }
}

export function cacheSnapshot(set: SeedSet, key: string): CachedSet | null {
  if (set.state.phase !== 'done' || !set.model || !set.summary || set.isCancelled) return null;
  return { key, saved_at: new Date().toISOString(), model: set.model, findings: set.findings,
    summary: set.summary, flow: set.flow, duration: set.duration };
}

export const PERSISTENCE_MESSAGES: Record<PersistenceStatus, string> = {
  loading: 'Restoring the saved choice and checking its matching evidence…',
  idle: 'A kept choice is saved in this browser for this exact plan and scenario when storage is available.',
  saving: 'Saving the choice and tested evidence. Keep this page open until Saved appears.',
  saved: 'Saved in this browser with the matching tested evidence. Available after reload unless browser data is cleared.',
  unavailable: 'Browser storage is unavailable or full. This choice is kept for this open study only; download the review before reloading.',
  invalid: 'The saved choice could not be restored: saving was interrupted or matching evidence is missing or invalid. Review and keep a choice again.',
};
