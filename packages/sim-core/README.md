# sim-core

Pure TypeScript simulation core. Rules (enforced by the P2 lint gate `test/p2-lint.test.ts`):

- no DOM, no React, no `Math.random`, no `Date.now`, no timers, no I/O
- deterministic by seed: same plan + config + seed + build hash ⇒ byte-identical log
- tested in Node with vitest; the UI consumes it only through the worker adapter

Public API (`src/index.ts`, spec §6): `loadPlan`, `buildSpatial`, `staticMetrics` (Phase 1); `createSim(plan, config, env?) → Sim { step, t, frame, log, events, snapshots, accumulators, snapshot, keyframe, restore, runRecord }`, `resolveConfig / defaultConfig / configHash` (contract 2), `protocol` (contract 3 types + `encodeFrame / decodeFrame`), `createStreams` (xoshiro128** × 6 streams) (Phase 2).

Phase 2 layout: `src/{rng,hash,clock,config,sim,protocol}.ts`, `src/actor/{fsm,route,dwell}.ts`, `src/record/{log,events,keyframe,runRecord}.ts`. Until the Phase 3 generator exists, actors are scripted in `config.population.actors`.
