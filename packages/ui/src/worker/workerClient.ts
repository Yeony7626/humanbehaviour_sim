// UI-side client over the worker protocol: typed send, message fan-out, promise helpers. Transport injected (browser Worker or worker_threads).
import type { FromWorker, ToWorker } from '@behavior-sim/sim-core';

export interface ClientPort {
  post(msg: ToWorker): void;
  onMessage(cb: (msg: FromWorker) => void): void;
}

export type Listener = (msg: FromWorker) => void;
type Payload = ToWorker extends infer M ? (M extends ToWorker ? Omit<M, 'runId'> : never) : never; // distributive Omit

export function createClient(port: ClientPort, runId: string) {
  const listeners = new Set<Listener>();
  port.onMessage((msg) => { if (msg.runId === runId) for (const l of listeners) l(msg); });
  const send = (msg: Payload) => port.post({ ...msg, runId } as ToWorker);
  const waitFor = <T extends FromWorker['type']>(type: T) =>
    new Promise<Extract<FromWorker, { type: T }>>((resolve, reject) => {
      const l: Listener = (m) => {
        if (m.type === type) { listeners.delete(l); resolve(m as Extract<FromWorker, { type: T }>); }
        else if (m.type === 'error') { listeners.delete(l); reject(new Error(`${m.code}: ${m.message}`)); }
      };
      listeners.add(l);
    });
  return {
    runId, send, waitFor,
    on(l: Listener) { listeners.add(l); return () => listeners.delete(l); },
    init(plan: unknown, config: Extract<ToWorker, { type: 'init' }>['config'], env?: Extract<ToWorker, { type: 'init' }>['env'], movement?: Extract<ToWorker, { type: 'init' }>['movement']) {
      const ready = waitFor('ready');
      send(movement ? { type: 'init', plan, config, env, movement } : { type: 'init', plan, config, env });
      return ready;
    },
    start: (headless?: boolean) => send({ type: 'start', headless }),
    pause: () => send({ type: 'pause' }),
    step: (n: number) => send({ type: 'step', n }),
    speed: (factor: number) => send({ type: 'speed', factor }),
    seek: (t_s: number) => { const p = waitFor('seeked'); send({ type: 'seek', t_s }); return p; },
    abort: () => send({ type: 'abort' }),
  };
}

export type Client = ReturnType<typeof createClient>;

/** Browser transport over a dedicated Worker. */
export const browserPort = (w: Worker): ClientPort => ({
  post: (msg) => w.postMessage(msg),
  onMessage: (cb) => { w.onmessage = (e) => cb(e.data); },
});
