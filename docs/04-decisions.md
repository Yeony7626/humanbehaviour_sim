# Decisions

**Current phase: 3 — Population & events** (spec §13 P3, §14). Phase 2 gate passed 2026-10-17 (test agent, commit `eaf8dda` on `phase-1`). Next human gate: none until Phase 6 (visualisation legible); the P3 gate is the test agent's.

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
| 2026-10-16 | No validated event-based occupant simulation exists in the Kalay/Schaumann line (brief §2 Q3); the validation plan stands on our own observation | Researcher B | Researcher B |
| 2026-10-16 | Pending decision maker: count-sheet cadence → hourly rounds over ≥ 3 days (published minimum); VGA integration demoted to movement-plausibility check; headline interaction metric → co-presence per space per snapshot; add LOS class per cell and 5-min peak lift demand; encounter r = 1.5 m facing, T = 20 s | brief §2 recommendations, with sources | Researcher B → Decision maker |
| 2026-10-16 | Gate numbers revised to sourced values: door 2.0–2.25 p/s per m (S8 reported values; §2's "×0.8 / 1.8–2.5" withdrawn), stair 0.48 ± 0.16 m/s along slope (S7), density → speed Kladek = **0.61 m/s at 2 P/m²** (§2's 0.71 was an arithmetic error; old 0.6–0.7 band kept), elevator wait 0.5–0.6 × interval. Applied to both diagrams. | brief §3, §5; Critic | Decision maker, Critic |
| 2026-10-16 | Owner accepted Researcher A's three criteria revisions and encounter thresholds r = 1.5 m facing, T = 20 s ("brief ok") | — | Yeony |
| 2026-10-16 | **Paradigm: hybrid confirmed with the event manager deferrable.** v1 = schedule + nearest-feasible location + crowd movement (Tabak S19 S20, S34, S16 — the only validated office line) built as the planned-event subset of the Event-manager node; v2 = greedy priority scheduler, interruptions, admitted chance, alternative plans, behind a run-config toggle, verified by same-seed toggle A/B + tier-3 face-validation. Scores: event-only 8, crowd-only 9, hybrid 9, schedule+movement 9. | brief §3 | Decision maker; Critic HOLDS |
| 2026-10-16 | Chance encounter = both stationary (sitting or standing, posture recorded), not queued/riding, within 1.5 m, facing ≤ 60° (A), 20 s; recruitment rule (sightline + moving past stationary) adopted as candidate trigger; sim emits S37/S38 observer codes | brief §5 | Decision maker |
| 2026-10-16 | Headline interaction metric = co-presence per space per snapshot; chance count secondary; VGA integration plausibility-only; circulation ratio descriptive; added LOS class per cell, 5-min lift demand (benchmarks only), time-of-use per space, dwell per programme, route share per segment | brief §5 | Decision maker |
| 2026-10-16 | Validation tier 2 = one observer, one office building, hourly rounds ≥ 3 days, ≈ 36 person-hours incl. prep and entry; residential tier 3 only in v1 | brief §5; Critic | Decision maker |
| 2026-10-16 | Stairs use S6 LOS lookup (not Kladek), ρ cap 3.4 (field); stair-vs-lift shares above ±1 floor are assumptions | brief §5 | Decision maker |

| 2026-10-16 | **Input = scaled 2D Rhino drawing with room labels**; a *Plan analyzer* (Rhino MCP / loader) extracts label → tag, area and dimensions, occupant load from preset m²/person, corridor widths, doors, and infers entrances. Wall extrusion in Rhino is a 3D viewer / replay export only; the simulation stays 2D per level | Owner's Layer A notes | Yeony |
| 2026-10-16 | **Typical-floor plans are valid input**: if no street entrance exists, the elevator(s) and exit stairs are the entrances; loader rule changed from "≥ 1 entrance" to "≥ 1 entrance or vertical link". Elevator arrivals come in car-capacity batches at the interval. Lobby scenes need the ground floor and are skipped when absent | Owner's Layer A notes | Yeony |

| 2026-10-16 | NBC/VBBL occupant-load tables are egress maxima; not used for population | Owner | Yeony |
| 2026-10-16 | **Occupant load per room per hour** = area × NECB 2020 density (Vancouver EMG reference) × NECB/DOE hourly schedule × one measured-vs-design factor (default BCO utilisation 0.41/0.68; Duarte 0.55/0.8 alternative) × designer override; 62.1 Table 6-1 as capacity ceiling; transient rooms driven by trips + Little's law, not density × schedule; residential suites by CoV EMG bedroom rule; schedules importable in EnergyPlus convention (ClimateStudio pattern adopted, its data not needed) | brief §2b | Researcher B pass 2 → pending owner |
| 2026-10-16 | Brief §5 approved | — | Yeony |
| 2026-10-16 | spec.md written (16 sections). Settled: PRNG = xoshiro128** seeded by splitmix32, six named streams; `seek` = UI scrub over 600 s ring buffer + worker re-sim from nearest 60 s keyframe; coordinates = metres, Rhino world XY, Z-up, string level ids. Brief-over-diagram conflicts resolved: four access classes (public · occupant · invited · staff); elevator wait 0.55 × interval default; corridor-pinch fixture gate 2.0–2.25 p/s; chance count secondary in P5. New Phase 3-v2 (scheduler) inserted after Phase 7. Determinism promised within one engine and build only. Architect assumptions listed in spec "To record" (record_every_steps 5, density grid 1 m, snapshot tick 07:30, elevator interval 25 s office / 60 s residential, p_recruit 0 v1 / 0.10 v2, etc.) | spec.md | Architect agent → pending owner |
| 2026-10-16 | Kladek gate band 0.61 ± 10 % (0.55–0.67) confirmed; spec.md approved as written; spec supersedes the review-log appendix | spec §13 | Yeony |
| 2026-10-16 | **RiMEA 4.1.1 verification tests adopted as additional Phase 4 gates** (the applicable subset of the 16 standard pedestrian-sim checks; selection in spec §13 at Phase 4 start) | External benchmark for the movement layer; CrowdSim Web passes 13/16 | Yeony |
| 2026-10-16 | **CrowdSim Web** (github.com/lige-garin/crowdsim, Apache-2.0: TS, social force fitted to Weidmann, multi-floor incl. elevator dispatch, queues, ~1,200 vitest tests) recorded as the reference implementation for Phase 4; code may be lifted under its licence; it is not a dependency | Closest existing match to our stack | Yeony |
| 2026-10-16 | Keep the current Rhino MCP; hov172/rhino_mcp (MIT, 358 tools) only if label reading is missing. planbeeGH (Grasshopper space syntax) as an in-Rhino VGA cross-check beside depthmapX | Skill / tool research | Yeony |
| 2026-10-16 | **Phase 1 gate PASS** on `b4feaad` (`phase-1`): 15/15 vitest in Node, `tsc --noEmit` clean, no `Math.random` / `Date.now` / timers / DOM in `packages/sim-core/src`. Fixture `meta` hand-calcs re-derived independently (office 440/960, residential 252/780, unit-door→lift √730 √290 √50, stair 3.5 / 5.6 / 11.667 s) — all match. Assumptions accepted: `two-rooms-one-door` gate counts room–room edges only (rule 3 forces a street door); `typical-floor-no-entrance` has two identical levels (a link needs ≥ 2 located stops) | Test agent report | Test agent → Yeony |
| 2026-10-16 | Spec rule 4 deviation accepted for now: promoted typical-floor entrances get **equal** arrival shares (`loader.ts` rule 4), not the preset stair-vs-lift share — the run preset (§2.3) does not exist until Phase 2/3; coding agent wires the preset share when it lands. Carry-over for the Phase 2 coding agent: add `test` to `packages/sim-core/tsconfig.json` `include` (tests are not type-checked today); add a graph-level assert that the A–B edge vanishes when `d1` is removed | Test agent gaps 1, 3, 4 | Yeony |
| 2026-10-17 | **Phase 2 gate PASS** on `eaf8dda` (`phase-1`): sim-core 25/25 vitest in Node (p1 15 incl. the no-door ⇒ no-edge assert, p2 10), ui worker gate 2/2 over `worker_threads`, `tsc --noEmit` clean in both packages. Independently verified: no `Math.random` / `Date.now` / `performance.now` / timers / DOM / `postMessage` in `packages/sim-core/src`; hand-calcs 9 / 1.34 = 6.716 s and 19 / 1.34 + 5.6 / 0.48 = 25.846 s match `meta.p2` with ± dt = 0.1 s; frames + events compared as bytes (`Buffer.compare = 0`), different seeds differ; `rng.ts` = xoshiro128** seeded by splitmix32, six streams in spec order, reproduces the published test vector (11520, 0, 5927040, 70819200, …). Accepted assumptions: gate run on `phase-1` (no `phase-2` branch); browser `Worker` path untested — the gate is satisfied by `worker_threads` binding the same `attachSim` adapter; eslint half of the lint gate treated as a spec gap, not a failure. Full report: side-session note `p2-test-agent-report.md` | Test agent report | Test agent → Yeony |
| 2026-10-17 | Carry-over for the Phase 3 coding agent (test-agent gaps): (1) hard-code the published xoshiro128** vector and literal `splitmix32(0)` outputs (1684164658, 3653269916, 2939563536) in the rng test — today it compares `rng.ts` with itself; (2) `path.never_crosses_wall` must also test `obstacles` once a fixture has any; (3) `single_actor.two_level_time` must set `stair.free_sd_mps = 0` before per-actor stair speed lands (P4); (4) either add eslint `no-restricted-properties` or amend spec §13 P2 lint line to "grep test only"; (5) `transitSteps` counts the routing step (spec §11 transit), leaving 0.016 s headroom on the corridor gate — keep, but note it when a new corridor fixture fails by < 1 dt | Test agent gaps 1–5 | Yeony |

## Revisit (owner asked to be reminded)
- **After Phase 6 (visualisation legible gate): 3D view with human figures?** v1 = 2D dots in the browser + Rhino 3D context as viewer only. Options then: three.js view in the UI, or animated figures on exported paths in Rhino. The observational study found figures aid designer reflection ([OBS] §6). Raise this at the Phase 6 gate before moving to Phase 7.

## Open gaps (research)
- NECB 2020 densities verified only via openstudio-standards JSON; check NECB 2011 vs 2020 dwelling-unit density (60 vs 25 m²/p) against the printed table.
- Dwell per visit for café / print / reception / lobby / parcel / amenity — still assumptions (WC 155 s and meeting 60 min are sourced).
- Tabak, de Vries & Dijkstra 2010 numeric validation and office intermediate-activity frequencies — needs journal access (EPB 37(4) pp. 592–609).
- Residential dwell for lobby, parcel room, corridor; residential corridor encounter rates.
- Office intermediate-activity durations (coffee, printer, toilet).

## Assumptions to confirm
- 2D dot representation suffices where the observational study used 3D anthropomorphic figures.
- S16's roles and presence fractions (DOE research office) transfer to Vancouver offices.
- Residential tier-2 observation, if done, is in the owner's own building.
- Facing angle ≤ 60°; recruitment admission probability; stair-vs-lift shares beyond ±1 floor; tag lists, zone tags, four access classes, residential metrics (all labelled A in brief §5).
- "Chance encounter" = an admitted unplanned-encounter event in the papers' sense; "co-presence" = proximity not admitted as an event.
- The massing tool is the same stack (Vite/React) and exports the ground floor, not only a typical floor.
- Reference-building data is a clipboard count sheet (3 windows × 2 days), not badge / Wi-Fi data.
- VGA grid spacing will be matched exactly to the depthmapX fixture.

## Phase log
| Phase | Gate passed on | Notes |
|---|---|---|
| 0 | 2026-10-16 | brief + spec approved |
| 1 | 2026-10-16 | `b4feaad` · 15/15 · tsc clean · hand-calcs match · equal-share deviation accepted until run preset |
| 2 | 2026-10-17 | `eaf8dda` · 25/25 + 2/2 worker · tsc clean · PRNG + hand-calcs verified independently |
| 3 | — | in progress |
