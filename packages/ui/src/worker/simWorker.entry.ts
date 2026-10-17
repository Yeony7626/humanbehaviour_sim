// Browser Worker entry: binds the adapter to the DedicatedWorkerGlobalScope. `new Worker(new URL('./simWorker.entry.ts', import.meta.url), { type: 'module' })`.
import { attachSim } from './simWorker';

attachSim({
  post: (msg, transfer = []) => self.postMessage(msg, transfer),
  onMessage: (cb) => { self.onmessage = (e) => cb(e.data); },
  now: () => performance.now(),
  schedule: (fn, ms) => setTimeout(fn, ms),
  cancel: (h) => clearTimeout(h as number),
});
