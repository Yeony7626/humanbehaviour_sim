# Decisions

**Current phase: 0 — Research & design brief.** Researcher A done · next: Researcher B. Next human gate: "you: brief OK?"

One line per decision: date · decision · why · who.

| Date | Decision | Why | Who |
|---|---|---|---|
| 2026-10-16 | Browser app, TypeScript end-to-end; sim core as pure TS package in one Web Worker; UI Vite + React + PixiJS/Canvas | Fastest iteration for a designer's tool; folds into the existing massing tool | Yeony + Claude |
| 2026-10-16 | Add a research phase (Phase 0) before the spec is frozen | The Kalay/Schaumann papers represent an event-based paradigm that changes the architecture | Yeony |
| 2026-10-16 | Default paradigm = hybrid (event backbone + crowd-dynamics movement), to be confirmed or rejected by Phase 0's decision maker | Stated goals need both programme-driven events and crowd movement | Claude, pending Phase 0 |
| 2026-10-16 | Walk grid v1 (0.25–0.5 m) with grid A* + string pulling; navmesh later | Simpler data structure; density and congestion need a grid anyway | Coder review, loop 1 |
| 2026-10-16 | Elevator = simple wait model (interval/2 + car capacity); full dispatch simulation deferred | Dispatch model is its own project | Programme review, loop 1 |
| 2026-10-16 | Calibration compares only observables: door counts per window, occupancy snapshots, queue-length snapshots | A designer with a count sheet cannot measure travel time, dwell or encounters | Programme review, loop 2 |
| 2026-10-16 | Encounters classified planned / chance / co-presence; chance is the headline metric; co-presence is the residential corridor metric | Proximity-for-T alone mis-measures queues and corridors | Programme review, loop 2 |
| 2026-10-16 | Keep one holistic architecture diagram rather than splitting governance / runtime | Owner preference | Yeony |
| 2026-10-16 | Deferred to spec.md: PRNG algorithm, `seek` semantics, Rhino coordinate convention | Not diagram-level | Coder review, loop 3 |
| 2026-10-16 | Researcher A: the three papers specify the event layer but no movement model and no validation; default hybrid stands pending Researcher B Q1 and Q3 | See brief §1 | Researcher A |
| 2026-10-16 | Proposed criteria revisions (brief §1) await owner's accept / reject: exact designer input surface; three iteration modes incl. population sweep; replay as required output | From the observational study | Researcher A → Yeony |

## Assumptions to confirm
- 2D dot representation suffices where the observational study used 3D anthropomorphic figures.
- "Chance encounter" = an admitted unplanned-encounter event in the papers' sense; "co-presence" = proximity not admitted as an event.
- The massing tool is the same stack (Vite/React) and exports the ground floor, not only a typical floor.
- Reference-building data is a clipboard count sheet (3 windows × 2 days), not badge / Wi-Fi data.
- VGA grid spacing will be matched exactly to the depthmapX fixture.

## Phase log
| Phase | Gate passed on | Notes |
|---|---|---|
| 0 | — | in progress |
