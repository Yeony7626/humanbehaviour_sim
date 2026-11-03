# Whole Ground Floor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Preserve the current workspace; no blanket staging, reset or deployment.

**Goal:** A whole-ground-floor review and source-supported customer/staff study at native elevations, with defensible planning evidence.

**Architecture:** Compose the three native grade snapshots into a bounded assembly. Import verified native openings and connectors; extend cross-level traversal for real ramps. The browser reviews the assembly, runs explicit role-aware journeys and displays their recorded evidence in the same world coordinates.

**Tech Stack:** Existing TypeScript core/Vite React Canvas/Three UI; read-only C# Revit capture and Python/Shapely converter.

**Spec:** `docs/superpowers/specs/2026-11-02-whole-ground-floor-design.md`, approved by Yeony on2026-11-02 including ramp extension.

## Global constraints

- Phase6 only; owner visual/face gate remains open. No writes to the source RVT, no deployment.
- Preserve native XY/Z, stable IDs and seed determinism; no invented baseline links or inferred accessibility compliance.
- Keep customer/staff demand, staffing, dwell and target assumptions visible and editable.
- Normative ramp tests are authored and committed in a separate session before core implementation. Existing normative test files remain read-only.
- Work in place because the existing dirty UI/connector state is the authorized substrate and the running application uses it. Do not create a clean checkout that omits those edits.

## Review focus

1. Missing site/connector geometry must not become a shortcut or fabricated outside arrival.
2. Adjacent ground footprints at different elevations must be seen together without flattening physics.
3. Customers cannot take staff/service shortcuts; source use corrections override suggestions.
4. Ramp behavior and records must not masquerade as stairs or inherit lift waits/stair preferences.
5. Scenario settings must survive both import entry points, persistence, replay, exports and repeated seeds.

### Task1 — normative ramp contract and tests

Ownership: contract author `docs/spec.md` additions only, test agent new `packages/sim-core/test/p6-ground-ramps.test.ts` and its fixture only; owner-proxy records source approval and new gate baseline in `docs/04-decisions.md`. Existing gate files unchanged.

- [ ] Enumerate schema, validation, routing, traversal/state, protocol/log/record and visualization implications. Make compatibility explicit; additive enum/state changes require correct record version handling.
- [ ] Propose exact ramp fields (two stops; positive native rise/length/width; explicit speed factor) and measurable traversal/determinism/access/no-wait tests tracing approved design.
- [ ] Separate gate-author creates/commits only new normative tests and fixture; owner-proxy records baseline and scope approval. Builder does not amend them.

### Task2 — read-only native capture and assembly

Ownership: `tools/revit/addin/App.cs`, `tools/revit/bridge/{assembly.py,convert.py,provider.py,serve.py}`, new Python tests and reader docs.

Interfaces: combined status selection ID `ground:<phaseId>`; snapshot.levelId equals this selection ID; plan keeps all three native `<levelId>:<phaseId>` IDs. `native_source.groundAssembly={id,levelIds,phaseId}` identifies bounded ground assembly. Individual snapshots remain available. Preserve source level IDs on every room/door/target/obstacle. Cross-level links must use core ramp/stair schema fromTask1.

- [ ] Extend capture with boundary-element native IDs/categories, native floor top surfaces, real stair/ramp paths/landings and supported native furniture/counter locations. Include provenance; bound output and keep captures read-only/phase-specific.
- [ ] Compose snapshots without duplicate source objects, outside-to-excluded-space mistakes, cross-level room overlap rejection or fictitious links.
- [ ] Verify same-level open boundaries against native separators AND physical clear/support geometry; recover dining/park opening only on evidence.
- [ ] Derive connector proposals only when actual path, rise, width, supported landings and collision bounds establish them. Missing geometry becomes structured diagnostic/review item.
- [ ] Build a separate native reader; request only necessary saved-test-copy reload and unsigned-reader action. Use desktop process inventory for real Revit processes; copy fresh captures to unique artifact names for tests to avoid stale restricted-environment views.
- [ ] Run Python negative/identity/phase/geometry tests plus actual assembly source audit.

### Task3 — core ramp implementation

Ownership: `packages/sim-core/src/{plan,spatial,actor,movement,record}` relevant modules and any approved protocol extension, new non-gate unit tests. Gate-author tests read-only.

- [ ] Implement validated cross-level ramp links, route costs and movement using sampled free speed×speed_factor, no stair exclusion or lift wait.
- [ ] Preserve explicit ramp identity in events/metrics and recorded playback, including source connector path; no mislabeled staircase or teleport representation.
- [ ] Run new normative tests, legacy stairs/lifts, keyframe/resume, worker/replay and determinism checks. Old plans preserve previous behavior and logs where contracts promise it.

### Task4 — whole-ground review, drawing and role scenarios

Ownership: `packages/ui/src/import/native/*`, related app/import registration, `view`, `view3d`, replay and tests. Coordinate new files/renderer responsibilities before editing; do not overwrite others' changes.

- [ ] Read bounded ground assemblies with membership validated against native_source.groundAssembly. Retain strict single-floor imports elsewhere. Existing manual same-level edits cannot silently join different elevations.
- [ ] Default to all ground patches in common XY, elevations named clearly; 3D uses actualZ. Focus/filter affects display only, never physics/hashes.
- [ ] Add visible customer/staff settings and accessible role-correct journey generation using actual Router reachability. Cafe dining is onward travel, not a second independent population; staff service points must exist. Keep estimated targets/unknown routes clear.
- [ ] Preserve settings through registerPlan/db/scene restore. Show role-specific trip completions, travel/dwell and conflict locations. Do not present unsupported office recommendations as a clean public-floor assessment.
- [ ] Test source corrections, privacy, disconnected surfaces, imported settings, multi-level replay and readable source labels.

### Task5 — actual study, comparison and verification

- [ ] Baseline test all verified customer/staff journeys; failed/unverified trips are explicit findings, not silently skipped successes.
- [ ] Door/connector-removal controls block affected routes. Repeat runs compare byte-identical logs/events/records by seed.
- [ ] Choose one concrete improvement only after source/baseline audit. Keep proposed connector geometry as a distinct reviewed variant if it is absent from baseline.
- [ ] Separate tester runs scoped plus relevant normative/regression suites; no changes. Finish reviewer audits source provenance, role movement and evidence claims.
- [ ] Show live whole-floor review and 2D/3D replay, capture proof and report measured findings/limitations. Owner human gate remains open; do not claim calibrated prediction or a connected study where model evidence is missing.

## Ledger

- 2026-11-03 checkpoint requested by Yeony: application source, connectors, design assets and tests saved together. Both package typechecks and production UI build pass. This is not a Phase 6 gate pass or a completed whole-ground study.
- Remaining actual-model issue: Café Kitchen 102 lacks an explicit staff-access prefill, blocking the requested staff journey. Dining 103, Park 104 and Shop 108 have unresolved walking-surface elevations; cross-grade connections remain unverified. The full study stays blocked rather than inventing routes. Local model files, captures, pairing credentials and generated build/cache files are excluded from the commit.

- Approval: Yeony explicitly approved full design and ramp extension in this chat.
- Ruling: preserve current dirty working tree instead of creating an isolated clean checkout; existing running UI and native connector are part of the task substrate.
- No deployment, original model writes or blanket commits authorized. Only the project-required narrow normative gate-author commit is part of the implementation workflow.
