// AI read at import (spec §11.9; owner 2026-11-04, "Yes, add AI read"; AI1–AI6 at the defaults). UI only: sim-core gains
// nothing and the worker never calls it. Off by default (AI3); with AI read off the import and review are the rules-only path.
// One request per import (AI4); `send` is the authenticated local-bridge call (AI1: the bridge holds the key; the browser never
// sees it). Proposals are reviewed and frozen into the stated plan; a re-run never calls the AI.
import { buildAiReadRequest, estimateAiRead, type AiReadRequest, type AiReadSettings } from './request';
import { parseAiReadResponse, type AiNote, type AiProposal } from './parse';
import type { NativeDraft } from '../native/review';

export { AI_READ_MODEL, AI_READ_DEFAULTS, AI_READ_MAX_INPUT_TOKENS, AI_READ_MAX_OUTPUT_TOKENS, AI_FIELDS, aiReadPayload, buildAiReadRequest, estimateAiRead, openQuestions, type AiReadRequest, type AiReadSettings } from './request';
export { parseAiReadResponse, invalidValue, pathOf, type AiProposal, type AiNote } from './parse';
export { applyAiDecisions, valueAt, type AiDecision, type AiReadRecord, type AiOpenProposal } from './proposals';
export { aiReadRecords, aiSuggests } from './freeze';

/**
 * Run the AI read of one import: null when AI read is off (no request is built or sent); otherwise one request, one `send`,
 * then the parse. A request over the AI4 input cap is not sent (one note instead).
 */
export async function runAiRead(draft: NativeDraft, settings: AiReadSettings, send: (request: AiReadRequest) => Promise<string>): Promise<{ proposals: AiProposal[]; notes: AiNote[] } | null> {
  if (!settings.enabled) return null;
  const request = buildAiReadRequest(draft, settings);
  if (!estimateAiRead(request).within_cap) return { proposals: [], notes: [{ code: 'AI_RESPONSE_MALFORMED', reason: 'The plan is too large for one AI read (AI4 cap); no request was sent.' }] };
  let text: string;
  try { text = await send(request); }
  catch (error) { return { proposals: [], notes: [{ code: 'AI_RESPONSE_MALFORMED', reason: `The AI read could not be completed: ${(error as Error).message}` }] }; }
  return parseAiReadResponse(draft, text, request.model);
}
