# ui

Vite + React + Canvas shell. Talks to `sim-core` only through the worker protocol (contract 3, `sim-core/src/protocol.ts`).

Phase 2 contents
- `src/worker/simWorker.ts` — transport-agnostic worker adapter (`attachSim({post, onMessage, now, schedule, cancel})`): owns the wall clock, `speed`, frame batching, keyframes and transfer. `simWorker.entry.ts` binds it to the browser Worker; `test/simWorkerNode.ts` binds it to `worker_threads` for the gate.
- `src/worker/workerClient.ts` — UI-side typed client (`init / start / pause / step / speed / seek / abort`, `waitFor`).
- `src/debug/DebugView.tsx` — throwaway Phase 2 debug view: rooms, doors, link stops, targets and actor dots of one level, driven by the worker on `office-floor` with three scripted actors. Replaced in Phase 6.

Commands: `npm run dev -w packages/ui` (debug view), `npm test -w packages/ui` (P2 worker gate), `npm run typecheck -w packages/ui`.
