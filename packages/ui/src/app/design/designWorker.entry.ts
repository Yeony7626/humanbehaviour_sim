// Browser Worker entry for the design-metrics worker.
import { attachDesign } from './designWorker';

attachDesign({ post: (m) => self.postMessage(m), onMessage: (cb) => { self.onmessage = (e) => cb(e.data); } });
