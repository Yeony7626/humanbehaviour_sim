// Whole-building review rows (spec §11.8 W8, W10, W11; W4 style: prefilled, labelled, with evidence, editable):
//  - W8 public space uses of recognised outdoor rooms (remove a use, edit its ceiling);
//  - W10 street entrances from open room edges (remove one; edit kind / segment through the door edit);
//  - W11 the rooms and links drawn "Residential (not simulated)", with their rule and evidence, and the CORE_NO_GRADE answer.
import type { NativeReviewResult, NativeDraft } from './review';
import { answerCoreNoGrade, editNativeRoom, isBuildingDraft, nativeOpenEdges, publicSpaceStatus, removeOpenEdge } from './review';
import { CONTEXT_LABEL, classifyResidentialContext } from './residentialContext';

export function BuildingUsesPanel(p: { draft: NativeDraft; ready: NativeReviewResult; commit: (edit: (next: NativeDraft) => void) => boolean; replace: (next: NativeDraft) => void; onError: (message: string) => void }) {
  const { draft, ready } = p;
  if (!isBuildingDraft(draft)) return null;
  const allEdges = nativeOpenEdges(draft), edges = allEdges.filter((e) => !e.removedEntirely), gone = allEdges.filter((e) => e.removedEntirely);
  const rows = publicSpaceStatus(draft), ctx = classifyResidentialContext(draft);
  const name = (id: string) => draft.rooms.find((r) => r.id === id)?.label || draft.vertical_links.find((l) => l.id === id)?.id || id;
  const coreNoGrade = ready.issues.some((i) => i.startsWith('CORE_NO_GRADE'));
  const run = (f: () => NativeDraft) => { try { p.replace(f()); } catch (e) { p.onError((e as Error).message); } };
  if (!rows.length && !allEdges.length && !ctx.reasons.length) return null;
  return <fieldset className="native-editor" aria-label="Whole building uses">
    <legend>Whole building</legend>
    {rows.length > 0 && <details className="native-diagnostics" open><summary>Public space · {rows.filter((r) => !r.reason).length} used of {rows.length}</summary><ul>{rows.map((row) => {
      const room = draft.rooms.find((r) => r.id === row.room)!;
      if (row.reason) return <li key={row.room}>{row.label}</li>;
      if (room.publicUse === null) return <li key={row.room}>{row.roomLabel}: use removed. <button className="link" onClick={() => p.commit((n) => editNativeRoom(n, row.room, { publicUse: undefined }))}>Restore from the room name</button></li>;
      return <li key={row.room}><strong>{row.roomLabel}</strong>: {room.publicUse?.label ?? row.label}. <span className="muted">{room.publicUse?.evidence ?? row.evidence}</span>{' '}
        <label>Area per person at peak (m²)<input type="number" min={0.1} step={0.1} value={room.ceiling_m2_per_person ?? ''} onChange={(e) => { const v = Number(e.target.value); if (v > 0) p.commit((n) => editNativeRoom(n, row.room, { ceiling_m2_per_person: v })); }} /></label>{' '}
        <button className="link" onClick={() => p.commit((n) => editNativeRoom(n, row.room, { publicUse: null }))}>Remove use</button></li>;
    })}</ul></details>}
    {edges.length > 0 && <details className="native-diagnostics" open><summary>Street entrances from open room edges · {edges.length}</summary><ul>{edges.map((row) => <li key={row.door}>
      <strong>{name(row.room)}</strong> · {row.door}: {row.label}. <span className="muted">{row.evidence}</span> Edit its kind (steps / ramp) or ends in the Openings tab.{' '}
      <button className="link" onClick={() => run(() => removeOpenEdge(draft, row.door))}>Remove entrance</button></li>)}</ul></details>}
    {gone.length > 0 && <details className="native-diagnostics" open><summary>Open edges with no entrance · {gone.length}</summary><ul>{gone.map((row, i) => <li key={`gone-${i}`}>
      <strong>{name(row.room)}</strong>: {row.label}. <span className="muted">{row.evidence}</span></li>)}</ul></details>}
    {ctx.reasons.length > 0 && <details className="native-diagnostics"><summary>{CONTEXT_LABEL} · {ctx.rooms.length} rooms, {ctx.links.length} links{ctx.levels.length ? ` · floors ${ctx.levels.map((l) => draft.levels.find((x) => x.id === l)?.name ?? l).join(', ')}` : ''}</summary>
      <p>Drawn hatched in every view; nobody walks there and no finding names it. From the stops served.</p>
      <ul>{ctx.reasons.map((r) => <li key={r.id}><strong>{name(r.id)}</strong> · rule {r.rule}: {r.evidence}</li>)}</ul>
      {ctx.notes.map((n, i) => <p key={i} className="native-field-note">{n}</p>)}</details>}
    {coreNoGrade && <p className="native-field-note">An office has no route from a street entrance. Fix the source or add the door / stop, or{' '}
      <button className="link" onClick={() => run(() => answerCoreNoGrade(draft, 'run-anyway'))}>run anyway</button> (its office workers get no route).</p>}
  </fieldset>;
}
