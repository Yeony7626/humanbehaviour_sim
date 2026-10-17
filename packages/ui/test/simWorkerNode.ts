// Node worker_threads entry for the P2 worker gate: same adapter, parentPort transport.
import { parentPort } from 'node:worker_threads';
import { attachSim } from '../src/worker/simWorker';

const port = parentPort!;
attachSim({
  post: (msg, transfer = []) => port.postMessage(msg, transfer),
  onMessage: (cb) => port.on('message', cb),
  now: () => performance.now(),
  schedule: (fn, ms) => setTimeout(fn, ms),
  cancel: (h) => clearTimeout(h as NodeJS.Timeout),
});
