import type { Replay } from './Replay';

/** The worker and playhead belong to the session, not a mounted view. Finish an old view's request before accepting
 *  a new view's seek so a late advance can never overwrite that seek. Rejections do not poison the queue. */
export function orderedReplay(replay: Replay): Replay {
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <T,>(operation: () => Promise<T>): Promise<T> => {
    const result = tail.then(operation);
    tail = result.catch(() => undefined);
    return result;
  };
  return { ...replay, seek: t => enqueue(() => replay.seek(t)), advance: n => enqueue(() => replay.advance(n)), pullTo: t => enqueue(() => replay.pullTo(t)) };
}
