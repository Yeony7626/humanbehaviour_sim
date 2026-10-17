# behavior-sim — standing rules for any agent working in this folder

## What this is
A floor-plan human-behaviour simulation tool for an architectural designer (Vancouver; office, residential and mixed-use plans). From a plan it simulates speed, dwell, path choice, programme-driven behaviour and interactions between people, records them visually, and compares plan options. Full goal: `docs/00-goal.md`. Every piece of work is judged against the five goals listed there.

## Source of truth, in order of authority
1. `docs/spec.md` — approved 2026-10-16: contracts, step order, tolerances, and **§13, the only source of gate lines**. Supersedes the review-log appendix.
2. `docs/04-decisions.md` — current phase, decisions since the spec, gate-author commits.
3. `docs/01-architecture.mermaid` — what the system is (Layers A–G, research agents on top).
4. `docs/02-build-process.mermaid` — how it is built (Phase 0 research → spec → Phases 1–6 with gates → Phase 7 validation → Phase 8 product). Gate text on its nodes is a summary of spec §13.
5. `docs/03-review-log.md` — history: decisions made and rejected ideas with reasons. Its spec appendix is superseded.
6. `docs/research/papers/` — read only when acting as Researcher A or when a question needs them.

If a request conflicts with these, say so before acting. Never silently redesign.

## Fixed decisions (do not reopen unless the owner asks)
- Stack: browser, TypeScript end-to-end. `packages/sim-core` is a pure TS package: no DOM, no React, no `Math.random`, no `Date.now`; tested in Node with vitest. `packages/ui` is Vite + React + PixiJS/Canvas and talks to the core only through the worker protocol.
- Default paradigm is a hybrid (event backbone + crowd-dynamics movement). Phase 0's decision maker confirms or rejects it.
- Walk grid v1 (0.25–0.5 m), navmesh later. Elevator = simple wait model (0.5–0.6 × interval, default 0.55, + car capacity). Calibration compares only observables (door counts, occupancy snapshots, queue lengths).
- Deterministic by seed: same plan + config + seed + build hash ⇒ byte-identical log, within one engine (V8); cross-engine identity is not promised (spec §5).

## Phase discipline
- The current phase is stated in `docs/04-decisions.md`. Work only on that phase.
- Every phase ends with the gate written in spec §13, implemented as runnable tests. A gate is never prose; a gate line not in §13 is not a gate.
- Per phase (from Phase 5): test agent **gate-author** writes and commits the gate tests + fixtures from §13 → owner records the commit → coding agent builds without editing those files → test agent **gate-run** in a fresh session checks they are unchanged and passing. Phase 4's gate tests predate this and are audited at gate-run.
- Do not start the next phase until the current gate passes and the owner has recorded it in `docs/04-decisions.md`.
- Builder and tester are separate sessions. In gate-run mode the test agent changes nothing; in gate-author mode it writes only test files and fixtures.
- Human gates belong to the owner: brief OK, spec OK, visualisation legible, face-validation. Stop and ask at those.
- Owner proxy (owner decision 2026-10-17): for Phases 4–6 the `owner-proxy` agent may give spec OK for changes that trace to an owner decision and record passed gates in `docs/04-decisions.md`, marked "(proxy for Yeony)". Anything new, any data from outside the repo, and visualisation legible / face-validation still stop for the owner.

## Roles
State which role you are taking at the start of a reply. Role prompts are in `.claude/agents/`: researcher-a, researcher-b, decision-maker, critic, architect-agent, coding-agent, test-agent, owner-proxy. Follow them exactly.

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
