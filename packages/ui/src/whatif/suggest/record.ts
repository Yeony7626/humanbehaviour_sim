// Suggestion record and "Use this layout" (spec §11.2 "Suggested layouts as variants", §11.4.6; owner 2026-10-22,
// suggest layouts). The record is keyed by record_hash = SHA-256 of the canonical JSON of
// { suggest_version: "1.0", base_plan_hash, config_hash, build_hash, seeds, space, opts }; its bytes are canonical JSON,
// so the same input gives equal bytes. "Use this layout" makes an ordinary variant whose edits are exactly the candidate's.
import { canonicalJson, hashOf, sha256Hex, type Plan, type SpaceRef, type Variant, type VariantEdit } from '@behavior-sim/sim-core';
import { kvGet, kvPut } from '../../runset/kv';
import type { SuggestResult } from './run';

export const SUGGEST_VERSION = '1.0';
export interface SuggestKey { base_plan_hash: string; config_hash: string; build_hash: string; seeds: number[]; space: SpaceRef; opts: Record<string, unknown> }
export interface SuggestRecord { record_hash: string; bytes: Uint8Array }
export interface SuggestOrigin { suggest: { space: SpaceRef; candidate_id: string; kit: string; rank: number; record_hash: string } }

export const recordHash = (key: SuggestKey | Record<string, unknown>) => sha256Hex(canonicalJson({ suggest_version: SUGGEST_VERSION, ...key }));

/** The record bytes: canonical JSON of the key, its hash and the body (candidates, ranked ids, assumptions). */
export function suggestionRecord(key: SuggestKey | Record<string, unknown>, body: Record<string, unknown>): SuggestRecord {
  const record_hash = recordHash(key);
  const doc = { suggest_version: SUGGEST_VERSION, ...key, record_hash, ...body };
  return { record_hash, bytes: new TextEncoder().encode(canonicalJson(doc)) };
}

/** Kept in IndexedDB by record_hash (nothing is saved where IndexedDB is missing). */
export const saveSuggestionRecord = (r: SuggestRecord) => kvPut(`suggest-record|${r.record_hash}`, r.bytes);
export const loadSuggestionRecord = (record_hash: string) => kvGet<Uint8Array>(`suggest-record|${record_hash}`);

/** "Use this layout" on rank k (1-based in result.final): a variant with exactly the candidate's edits and origin.suggest. */
export function useLayout(base: Plan, result: SuggestResult, rank: number): { variant: Variant; origin: SuggestOrigin } {
  const r = result.final[rank - 1] ?? result.screening[rank - 1];
  if (!r) throw new Error(`no suggestion at rank ${rank}`);
  const cand = result.candidates.find((c) => c.id === r.id);
  if (!cand) throw new Error(`no candidate ${r.id}`);
  const variant: Variant = {
    variant_version: '1.0', id: `suggest-${cand.id}`, name: `Suggested layout ${rank}: ${cand.kit} (${cand.space.id})`,
    base: { plan_id: base.id, plan_hash: hashOf(base) },
    edits: structuredClone(cand.edits) as VariantEdit[],
  };
  return { variant, origin: { suggest: { space: cand.space, candidate_id: cand.id, kit: cand.kit, rank, record_hash: result.record.record_hash } } };
}
