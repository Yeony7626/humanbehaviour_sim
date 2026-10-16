# spec.md — not yet written

Written by the Architect agent after the owner approves the Phase 0 brief. Until then the **spec appendix at the end of `03-review-log.md`** is the authority for the four contracts, step order and tolerance defaults.

Required sections (from `02-build-process.mermaid` SPEC node):

1. Contract 1 — plan.json schema (every entity carries a level; doors as segments with rooms; entrances with kind and arrival share; zones; targets; service points; vertical links located on both levels; wall-passability rules)
2. Contract 2 — run config format
3. Contract 3 — worker protocol
4. Contract 4 — run record
5. Sim clock and step order (fixed dt, substeps, deterministic actor order, events fire at step + 1)
6. Sim core package rules (pure TS, no DOM, tested in Node) and the worker adapter
7. Walk grid v1 parameters; VGA grid spacing matched to depthmapX fixture
8. Metric definitions (static, simulated, residential)
9. Tolerances — the "tol" in every gate
10. Test gates per phase, as test names
11. Phase plan and ownership
12. Items deferred from the diagrams: PRNG algorithm, `seek` semantics, Rhino coordinate convention
13. Confirmation of the massing-tool stack and plan data model
