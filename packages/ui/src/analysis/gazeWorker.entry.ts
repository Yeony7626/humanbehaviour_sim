// Browser Worker entry for the gaze analysis worker (tier-1 re-gaze, spec §3): `new Worker(new URL('./gazeWorker.entry.ts', import.meta.url), { type: 'module' })`.
import { attachGazeAnalysis } from './gazeWorker';

attachGazeAnalysis({
  post: (msg, transfer = []) => self.postMessage(msg, transfer),
  onMessage: (cb) => { self.onmessage = (e) => cb(e.data); },
  now: () => performance.now(),
});
