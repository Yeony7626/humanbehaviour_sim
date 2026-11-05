// AI read at import, the review decisions (spec §11.9 "Proposal", "Frozen"). Each proposal is accepted, edited or rejected
// by the user; nothing is accepted silently. A decided value is written into its field of the reviewed draft (so plan.hash
// covers it, as any review edit) and the decision into native_source.ai_read (provenance, read by no model code). An
// undecided proposal stays in native_source.ai_proposals as `open`, and an open proposal blocks the run as missing details do.
import { applyDraftEdit, editNativeRoom, type NativeDraft, type NativeRoom } from '../native/review';
import { invalidValue, pathOf, type AiProposal } from './parse';

export type AiDecision = { decision: 'accepted' } | { decision: 'rejected' } | { decision: 'edited'; value: unknown };
/** §11.9 "Frozen": the record of one decided proposal. */
export interface AiReadRecord { id: string; path: string; proposed: unknown; reason: string; model: string; decision: 'accepted' | 'edited' | 'rejected'; final: unknown; evidence: string[] }
/** An open proposal as kept in the draft (shown as "AI suggests ‹value› — ‹reason›", AI5). */
export interface AiOpenProposal extends AiProposal { label: string }

const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The value at a whitelisted path of a draft (undefined when the field is unset). */
export function valueAt(draft: NativeDraft, path: string): unknown {
  const at = pathOf(path);
  const room = at && draft.rooms.find((r) => r.id === at.room);
  if (!at || !room) return undefined;
  return at.field === 'unit.bedrooms' ? room.unit?.bedrooms : room[at.field as 'tag' | 'access' | 'capacity'];
}

function change(room: NativeRoom, field: string, value: unknown): Partial<NativeRoom> {
  if (field === 'unit.bedrooms') return { unit: { ...(room.unit ?? { bedrooms: 0 }), bedrooms: value as number } };
  return { [field]: value } as Partial<NativeRoom>;
}

/**
 * Apply the user's decisions to the proposals of one AI read. `decisions[id]` absent = the proposal stays open. With no
 * proposal the draft is returned unchanged (AI read off: exactly the rules-only draft).
 */
export function applyAiDecisions(draft: NativeDraft, proposals: readonly AiProposal[], decisions: Record<string, AiDecision | undefined>, rules: NativeDraft = draft): NativeDraft {
  if (!proposals.length) return structuredClone(draft);
  return applyDraftEdit(draft, (next) => {
    // A review that changes a decision later passes the rules-only draft as `rules`: an open or rejected proposal's field
    // goes back to its rules-only value there (a field the rules leave unset is removed).
    if (rules !== draft) for (const p of proposals) {
      const d = decisions[p.id], at = pathOf(p.path), room = at && next.rooms.find((r) => r.id === at.room);
      if (!at || !room || (d && d.decision !== 'rejected')) continue;
      const v = valueAt(rules, p.path);
      if (at.field === 'unit.bedrooms') { if (room.unit) editNativeRoom(next, room.id, change(room, at.field, v ?? 0)); }
      else if (v === undefined) delete (room as Record<string, unknown>)[at.field];
      else editNativeRoom(next, room.id, change(room, at.field, v));
    }
    const source: Record<string, unknown> = rec(next.native_source) ? next.native_source : (next.native_source = {}) as Record<string, unknown>;
    const records: AiReadRecord[] = Array.isArray(source.ai_read) ? (source.ai_read as AiReadRecord[]).filter((r) => !proposals.some((p) => p.id === r.id)) : [];
    const open: AiOpenProposal[] = [];
    for (const p of proposals) {
      const at = pathOf(p.path), room = at && next.rooms.find((r) => r.id === at.room);
      if (!at || !room) throw new Error(`AI proposal ${p.id}: ${p.path} is not a room field of this plan.`);
      const d = decisions[p.id];
      if (!d) { open.push({ ...p, state: 'open', label: `${room.label ?? room.id} (${at.field})` }); continue; }
      let final: unknown = valueAt(rules, p.path);
      if (d.decision === 'accepted' || d.decision === 'edited') {
        final = d.decision === 'accepted' ? p.value : d.value;
        const bad = invalidValue(at.field, final, room);
        if (bad) throw new Error(`${room.label ?? room.id}: ${bad}.`);
        editNativeRoom(next, room.id, change(room, at.field, final));
      }
      records.push({ id: p.id, path: p.path, proposed: p.value, reason: p.reason, model: p.model, decision: d.decision, final, evidence: [...p.evidence] });
    }
    if (records.length) source.ai_read = records; else delete source.ai_read;
    if (open.length) source.ai_proposals = open; else delete source.ai_proposals;
  });
}
