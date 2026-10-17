# behavior-sim — standing rules for any agent working in this folder

## What this is
A floor-plan human-behaviour simulation tool for an architectural designer (Vancouver; office, residential and mixed-use plans). From a plan it simulates speed, dwell, path choice, programme-driven behaviour and interactions between people, records them visually, and compares plan options. Full goal: `docs/00-goal.md`. Every piece of work is judged against the five goals listed there.

## Source of truth, in order of authority
1. `docs/03-review-log.md` — decisions made, rejected ideas with reasons, and the **spec appendix** (four contracts: plan.json, run config, worker protocol, run record; step order; tolerance defaults).
2. `docs/01-architecture.mermaid` — what the system is (Layers A–G, research agents on top).
3. `docs/02-build-process.mermaid` — how it is built (Phase 0 research → spec → Phases 1–6 with gates → Phase 7 validation → Phase 8 product).
4. `docs/spec.md` — written by the Architect agent after Phase 0; once it exists it supersedes the appendix.
5. `docs/research/papers/` — read only when acting as Researcher A or when a question needs them.

If a request conflicts with these, say so before acting. Never silently redesign.

## Fixed decisions (do not reopen unless the owner asks)
- Stack: browser, TypeScript end-to-end. `packages/sim-core` is a pure TS package: no DOM, no React, no `Math.random`, no `Date.now`; tested in Node with vitest. `packages/ui` is Vite + React + PixiJS/Canvas and talks to the core only through the worker protocol.
- Default paradigm is a hybrid (event backbone + crowd-dynamics movement). Phase 0's decision maker confirms or rejects it.
- Walk grid v1 (0.25–0.5 m), navmesh later. Elevator = simple wait model (0.5–0.6 × interval, default 0.55, + car capacity). Calibration compares only observables (door counts, occupancy snapshots, queue lengths).
- Deterministic by seed: same plan + config + seed + build hash ⇒ byte-identical log, within one engine (V8); cross-engine identity is not promised (spec §5).

## Phase discipline
- The current phase is stated in `docs/04-decisions.md`. Work only on that phase.
- Every phase ends with the gate written in `docs/02-build-process.mermaid`, implemented as runnable tests. A gate is never prose.
- Do not start the next phase until the current gate passes and the owner has recorded it in `docs/04-decisions.md`.
- Builder and tester are separate sessions. A test agent changes nothing.
- Human gates belong to the owner: brief OK, spec OK, visualisation legible, face-validation. Stop and ask at those.

## Roles
State which role you are taking at the start of a reply. Role prompts are in `.claude/agents/`: researcher-a, researcher-b, decision-maker, critic, architect-agent, coding-agent, test-agent. Follow them exactly.

## How to answer
- Start every reply with the owner's name (Yeony).
- Be concrete: name files, nodes, gates and contracts rather than describing them.
- End every reply with a section **To record in decisions.md** listing anything ambiguous you resolved by assumption, or "nothing".
- Flag assumptions as assumptions. Known ones: the massing tool is the same stack and exports the ground floor; reference-building data is a clipboard count sheet; VGA grid spacing matches the depthmapX fixture.

## Commands
- Node 24 required: the ui worker gate runs `worker_threads` with native type stripping and fails on older Node.
- typecheck core: `npm run typecheck -w packages/sim-core` (covers `src` and `test`)
- test UI (worker gate): `npm test -w packages/ui`
- test core: `npm test -w packages/sim-core`
- dev UI: `npm run dev -w packages/ui`
