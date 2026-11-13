export type NoteStatus = 'session' | 'saved' | 'unavailable' | 'invalid';
const key = (scope: string) => `${scope}:review-note:v1`;
export function readReviewNote(scope: string | null): { note: string; status: NoteStatus } {
  if (!scope) return { note: '', status: 'session' };
  let raw: string | null;
  try { raw = localStorage.getItem(key(scope)); }
  catch { return { note: '', status: 'unavailable' }; }
  if (raw === null) return { note: '', status: 'session' };
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('note' in value) || typeof value.note !== 'string') return { note: '', status: 'invalid' };
    return { note: value.note, status: 'saved' };
  } catch { return { note: '', status: 'invalid' }; }
}
export function saveReviewNote(scope: string | null, note: string): NoteStatus {
  if (!scope) return 'session';
  try { localStorage.setItem(key(scope), JSON.stringify({ note })); return 'saved'; }
  catch { return 'unavailable'; }
}
export function reviewNoteMessage(status: NoteStatus): string {
  if (status === 'saved') return 'Review note saved in this browser for this plan, applied scenario, seeds and build. It survives reload here; clearing browser data removes it. Download the review summary to share or keep a separate copy.';
  if (status === 'invalid') return 'The saved review note could not be read. No old note has been replaced. Add a note and download the review summary before leaving.';
  if (status === 'unavailable') return 'Browser storage is unavailable or full. The review note is kept only while this study remains open; download the review summary before reloading.';
  return 'Your note is separate from measured findings. Until a matching study can be saved, it remains in this open study only. Download the review summary before reloading.';
}
