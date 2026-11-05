// AI read at import, the frozen record (spec §11.9 "Frozen"). The decisions live in the reviewed stated plan: the final
// values in their fields and the records in native_source.ai_read. A re-run, a seed, a stage or an export never calls the AI;
// reading the record back needs no request.
import type { AiReadRecord } from './proposals';

const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The frozen AI-read records of a stated plan (empty when none were made). */
export function aiReadRecords(plan: unknown): AiReadRecord[] {
  if (!rec(plan) || !rec(plan.native_source) || !Array.isArray(plan.native_source.ai_read)) return [];
  return plan.native_source.ai_read.filter((r): r is AiReadRecord => rec(r) && typeof r.id === 'string' && typeof r.path === 'string'
    && ['accepted', 'edited', 'rejected'].includes(r.decision as string));
}

/** AI5 wording of a record or proposal on the plan: "AI suggests ‹value› — ‹reason›". */
export const aiSuggests = (value: unknown, reason: string) => `AI suggests ${typeof value === 'string' ? value : JSON.stringify(value)} — ${reason}`;
