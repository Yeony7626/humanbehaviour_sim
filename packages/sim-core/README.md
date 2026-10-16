# sim-core

Pure TypeScript simulation core. Rules (enforced by lint gate from Phase 2):

- no DOM, no React, no `Math.random`, no `Date.now`
- deterministic by seed: same plan + config + seed + build hash ⇒ byte-identical log
- tested in Node with vitest; the UI consumes it only through the worker adapter

Public API shape (settled in `docs/spec.md`): `createSim(plan, config) → { step(), snapshot(), log, events, accumulators, runRecord }`.

Created in Phase 1.
