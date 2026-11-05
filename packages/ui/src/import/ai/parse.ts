// AI read at import, the response (spec §11.9 "Proposable paths", "Proposal"). A response is
// `{"proposals":[{id, path, value, reason, evidence}]}`. Every proposal on the whitelist with a known room id and an
// in-range value becomes an open proposal; anything else is dropped with `AI_PROPOSAL_REJECTED {path, reason}`. A response
// that is not that JSON gives one review note and no proposal.
import { ACCESS_CLASSES, PROGRAMME_TAGS } from '@behavior-sim/sim-core';
import type { NativeDraft } from '../native/review';

/** §11.9 "Proposal": shown as a labelled assumption, `open` until the user acts. */
export interface AiProposal { id: string; path: string; value: unknown; reason: string; evidence: string[]; model: string; state: 'open' }
export interface AiNote { code: 'AI_PROPOSAL_REJECTED' | 'AI_RESPONSE_MALFORMED'; path?: string; reason: string }

const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 4096): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const PATH = /^rooms\/([^./][^.]*)\.(tag|access|capacity|unit\.bedrooms)$/;
const MAX_PROPOSALS = 500;

/** Why a value is out of range for its whitelisted field, or null when it is valid (§1.2, §1.4). */
export function invalidValue(field: string, value: unknown, room: NativeDraft['rooms'][number]): string | null {
  if (field === 'tag') return typeof value === 'string' && (PROGRAMME_TAGS as readonly string[]).includes(value) ? null : 'not a programme tag (§1.4)';
  if (field === 'access') return typeof value === 'string' && (ACCESS_CLASSES as readonly string[]).includes(value) ? null : 'not an access class (§1.4)';
  if (field === 'capacity') return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 100_000 ? null : 'capacity must be a whole number from 0 to 100,000';
  if (field === 'unit.bedrooms') {
    if (!(Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 20)) return 'bedrooms must be a whole number from 0 to 20';
    return room.tag === 'unit' ? null : 'bedrooms apply to a unit only';
  }
  return 'not a proposable field';
}

/** Split a whitelisted path into its room id and field, or null. */
export function pathOf(path: string): { room: string; field: (typeof FIELDS)[number] } | null {
  const m = PATH.exec(path);
  return m ? { room: m[1], field: m[2] as (typeof FIELDS)[number] } : null;
}
const FIELDS = ['tag', 'access', 'capacity', 'unit.bedrooms'] as const;

/** Parse one recorded or live response text against the draft it was asked about. */
export function parseAiReadResponse(draft: NativeDraft, text: string, model: string): { proposals: AiProposal[]; notes: AiNote[] } {
  let body: unknown;
  try { body = JSON.parse(text); } catch { return { proposals: [], notes: [{ code: 'AI_RESPONSE_MALFORMED', reason: 'The AI read response is not valid JSON; no proposal was made. Review the plan by the rules as usual.' }] }; }
  if (!rec(body) || !Array.isArray(body.proposals) || body.proposals.length > MAX_PROPOSALS)
    return { proposals: [], notes: [{ code: 'AI_RESPONSE_MALFORMED', reason: 'The AI read response has no bounded proposals list; no proposal was made.' }] };
  const proposals: AiProposal[] = [], notes: AiNote[] = [], ids = new Set<string>(), paths = new Set<string>();
  const reject = (path: unknown, reason: string) => notes.push({ code: 'AI_PROPOSAL_REJECTED', ...(typeof path === 'string' ? { path } : {}), reason });
  for (const p of body.proposals) {
    if (!rec(p)) { reject(undefined, 'a proposal is not an object'); continue; }
    if (!str(p.path, 512)) { reject(p.path, 'a proposal needs a path'); continue; }
    const at = pathOf(p.path);
    if (!at) { reject(p.path, 'the path is not proposable (§11.9: only rooms/<id>.tag, .access, .capacity, .unit.bedrooms)'); continue; }
    const room = draft.rooms.find((r) => r.id === at.room);
    if (!room) { reject(p.path, `unknown room id ${at.room}`); continue; }
    if (room.reviewRole) { reject(p.path, 'a lift shaft or upper-unit context is not proposable'); continue; }
    if (!str(p.id, 200) || ids.has(p.id)) { reject(p.path, 'a proposal needs a unique id'); continue; }
    if (!str(p.reason)) { reject(p.path, 'a proposal needs a reason'); continue; }
    if (!Array.isArray(p.evidence) || p.evidence.length > 100 || !p.evidence.every((e) => str(e, 200))) { reject(p.path, 'evidence must be a list of native ids'); continue; }
    const bad = invalidValue(at.field, p.value, room);
    if (bad) { reject(p.path, bad); continue; }
    if (paths.has(p.path)) { reject(p.path, 'a second proposal for the same field'); continue; }
    ids.add(p.id); paths.add(p.path);
    proposals.push({ id: p.id, path: p.path, value: p.value, reason: p.reason, evidence: [...p.evidence as string[]], model, state: 'open' });
  }
  return { proposals, notes };
}
