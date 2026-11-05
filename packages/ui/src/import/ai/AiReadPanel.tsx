// AI read at import, the review's proposal layer (spec §11.9; AI3 off by default, AI4 cost shown first, AI5 wording, AI6 model
// editable). Each proposal reads "AI suggests ‹value› — ‹reason›" and is accepted, edited or rejected; an open one blocks the
// run (prepareNativeReview). The request goes through `send`, the authenticated local-bridge call that holds the key (AI1).
import { useState } from 'react';
import type { NativeDraft } from '../native/review';
import { AI_READ_DEFAULTS, applyAiDecisions, buildAiReadRequest, estimateAiRead, runAiRead, aiSuggests, type AiDecision, type AiNote, type AiProposal, type AiReadRequest } from './index';

export function AiReadPanel({ draft, onDraft, send }: {
  /** The draft shown in the review; decisions are applied to it. */
  draft: NativeDraft; onDraft: (next: NativeDraft) => void; send?: (request: AiReadRequest) => Promise<string>;
}) {
  const [base, setBase] = useState<NativeDraft | null>(null); // the rules-only draft the AI read was asked about
  const [enabled, setEnabled] = useState(AI_READ_DEFAULTS.enabled), [model, setModel] = useState(AI_READ_DEFAULTS.model);
  const [proposals, setProposals] = useState<AiProposal[]>([]), [notes, setNotes] = useState<AiNote[]>([]);
  const [decisions, setDecisions] = useState<Record<string, AiDecision>>({}), [busy, setBusy] = useState(false), [sent, setSent] = useState(false), [error, setError] = useState('');
  const estimate = enabled ? estimateAiRead(buildAiReadRequest(base ?? draft, { enabled, model })) : null;
  const decide = (id: string, d: AiDecision | undefined) => {
    const next = { ...decisions }; if (d) next[id] = d; else delete next[id];
    try { onDraft(applyAiDecisions(draft, proposals, next, base ?? draft)); setDecisions(next); setError(''); } catch (failure) { setError((failure as Error).message); }
  };
  const read = async () => {
    if (!send) return;
    setBusy(true); setError('');
    const asked = structuredClone(draft);
    const result = await runAiRead(asked, { enabled, model }, send);
    setBusy(false); setSent(true);
    if (!result) return;
    setBase(asked); setProposals(result.proposals); setNotes(result.notes); setDecisions({});
    onDraft(applyAiDecisions(draft, result.proposals, {}, asked));
  };
  return <fieldset className="native-editor ai-read">
    <legend>AI read (optional)</legend>
    <label><input type="checkbox" checked={enabled} disabled={sent} onChange={(e) => setEnabled(e.target.checked)} />Ask Claude to suggest room uses the model does not state</label>
    {enabled && <>
      <label>Model<input aria-label="AI read model" value={model} disabled={sent} onChange={(e) => setModel(e.target.value)} /></label>
      <p className="native-field-note">{`One request for this import: about ${estimate!.input_tokens.toLocaleString()} input tokens, at most ${estimate!.max_output_tokens.toLocaleString()} output tokens. Room names, uses, areas, levels and door connections are sent; no coordinates, outlines or file names.`}</p>
      {!send && <p className="native-field-note">AI read needs the local bridge with its key set; the browser never holds the key.</p>}
      {!sent && <button type="button" disabled={!send || busy || !estimate!.within_cap} onClick={() => void read()}>{busy ? 'Reading…' : 'Read with AI'}</button>}
    </>}
    {notes.map((n, i) => <p key={i} className="native-field-note">{n.code === 'AI_PROPOSAL_REJECTED' ? `Not used: ${n.path ?? 'a suggestion'} — ${n.reason}` : n.reason}</p>)}
    {proposals.length > 0 && <ul className="ai-read-proposals">{proposals.map((p) => {
      const room = draft.rooms.find((r) => p.path.startsWith(`rooms/${r.id}.`)), d = decisions[p.id];
      return <li key={p.id}><span>{`${room?.label ?? p.path}: ${aiSuggests(p.value, p.reason)}`}</span>
        <span className="native-inline-actions">
          <button type="button" aria-pressed={d?.decision === 'accepted'} onClick={() => decide(p.id, { decision: 'accepted' })}>Accept</button>
          <button type="button" aria-pressed={d?.decision === 'edited'} onClick={() => { const v = window.prompt(`Value for ${p.path}`, String(p.value)); if (v !== null) decide(p.id, { decision: 'edited', value: /^\d+$/.test(v) ? Number(v) : v }); }}>Edit</button>
          <button type="button" aria-pressed={d?.decision === 'rejected'} onClick={() => decide(p.id, { decision: 'rejected' })}>Reject</button>
          {d && <button type="button" onClick={() => decide(p.id, undefined)}>Undo</button>}
        </span>
        {!d && <em> open — decide before running</em>}</li>;
    })}</ul>}
    {error && <p className="native-field-note" role="alert">{error}</p>}
  </fieldset>;
}
