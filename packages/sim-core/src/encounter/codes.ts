// Observer codes per snapshot (spec §10, S37 S38): per actor sitting · standing · walking · interacting, plus
// "visiting" (standing actor ≤ 1.5 m from a sitting actor at a desk, group ≤ 3) and "chatting" (all sitting, ≥ 2 within
// 1.5 m). Queued actors stand (2); routing, moving, riding and stair actors walk (3) (D).
import type { EncActor } from './detector';

export const CODE = { absent: 0, sitting: 1, standing: 2, walking: 3, interacting: 4 } as const;

export interface ObserverCodes { codes: Uint8Array; visiting: number[][]; chatting: number[][] }

const near = (a: EncActor, b: EncActor, r: number) => a.level === b.level && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r + 1e-12;

/** `atDesk[id]` = the actor dwells at a desk target; `interacting` from the encounter detector's last step. */
export function observerCodes(actors: EncActor[], interacting: Uint8Array, atDesk: (id: number) => boolean, r = 1.5): ObserverCodes {
  const codes = new Uint8Array(actors.length);
  for (const a of actors) {
    if (a.state === 0) continue;
    codes[a.id] = interacting[a.id] ? CODE.interacting : a.state === 6 ? CODE.sitting : a.state === 7 || a.state === 3 ? CODE.standing : CODE.walking;
  }
  const sitting = actors.filter((a) => a.state === 6), standing = actors.filter((a) => a.state === 7);
  const visiting: number[][] = [];
  for (const s of sitting) {
    if (!atDesk(s.id)) continue;
    const v = standing.filter((t) => near(s, t, r)).map((t) => t.id);
    if (v.length >= 1 && v.length <= 2) visiting.push([s.id, ...v]);
  }
  // Chatting: connected groups of sitting actors within r of each other, size ≥ 2.
  const chatting: number[][] = [], seen = new Set<number>();
  for (const s of sitting) {
    if (seen.has(s.id)) continue;
    const group = [s], q = [s];
    seen.add(s.id);
    while (q.length) {
      const c = q.pop()!;
      for (const t of sitting) if (!seen.has(t.id) && near(c, t, r)) { seen.add(t.id); group.push(t); q.push(t); }
    }
    if (group.length >= 2) chatting.push(group.map((g) => g.id).sort((x, y) => x - y));
  }
  return { codes, visiting, chatting };
}
