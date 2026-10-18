// Browser Worker entry for the analysis worker: `new Worker(new URL('./vgaWorker.entry.ts', import.meta.url), { type: 'module' })`.
import { attachAnalysis } from './vgaWorker';

attachAnalysis({
  post: (msg, transfer = []) => self.postMessage(msg, transfer),
  onMessage: (cb) => { self.onmessage = (e) => cb(e.data); },
});
