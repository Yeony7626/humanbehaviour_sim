# Vertical behaviour and live architectural drawing

> **For agentic workers:** Use superpowers:executing-plans task by task. The separate test-agent owns gate authoring and fresh verification.

**Goal:** Correct elevator-bank and stair choice behaviour and transfer the reviewed plan/axonometric drawing into the live analysis tool.

**Architecture:** Keep simulation and presentation separate. Use the existing seeded movement machinery for vertical journeys. Share drawing-only core traces between the 2D and 3D renderers, guarded against mismatching or edited geometry; all people and analysis overlays remain actual run data.

**Tech Stack:** TypeScript, React, Canvas, Three.js; Node 24 and Vitest.

**Spec:** docs/spec.md, current Phase 6; owner decisions 2026-10-24 and the current explicit request. Vertical amendment must pass the existing architect → proxy → gate-author process before simulation edits.

## Constraints
- No new phase; no changes to gate tests by the builder.
- Core randomness comes only from seeded streams; preserve snapshot/restore determinism.
- Preserve unrelated changes, especially AbView.tsx and the mockup work.
- Reference stair treads are schematic; no unsupported rise or direction.

## Tasks
- [x] Architect documents banks, per-journey mode choice, restore and numerical gates; proxy checks the owner decisions; test-agent writes and commits gates, proxy records baseline.
- [x] Add shared, guarded reference core geometry and regression tests in ui/src/drawing and ui/test/architectural-drawing.test.ts. Both ARCH540 plans use the same registered coordinate frame. Reject stale traces when core rooms or stops change.
- [x] Integrate core traces, wall/door detail and line hierarchy into layers/plan.ts and view3d/model.ts, geometry.ts, scene.ts. Use existing data colours and overlays; represent furniture legibly without adding simulated obstacles.
- [x] Add a Plan / Axonometric choice to live diagnosis, using its selected plan and result overlay; improve fitting/readability and preserve replay controls.
- [x] Implement approved vertical amendment in sim-core actor, movement and snapshot modules against independently authored tests.
- [x] Separate tester runs core/UI suites, typechecks, build and relevant render/gate checks; inspect live plan and axonometric views at desktop and narrow widths. Fix identified regressions in one bounded pass.

## Review focus
- A modified or unrelated plan must never inherit reference core positions.
- A/B views must display the selected plan, never another plan's people or heatmap.
- An inaccessible actor must not fall back to stairs; ordinary actors must still route when only one vertical mode exists.
- Bank boarding must respect destination, capacity, FIFO and actual car identity, including restoration.
- Dense furniture, small labels and transparent walls must remain legible with live overlays.

## Ledger
- Drawing-only traces do not modify walk grids, run hashes or fixture pins.
- No observational-validation or human-legibility gate is claimed by this implementation.
- Fresh tester evidence: core 202/202, UI 191/191, render 1/1, both typechecks and production build pass. Totals combine full suites with focused retries after independently audited fixture/pin amendments; they are not one simultaneous all-tests run.
- Live review: corrected plan at 800px has no horizontal overflow and an unobstructed drawing; desktop axonometric shows traced cores, furniture and cutaway walls. Browser reports no console errors. Human legibility approval remains open.
- Replay keyframes are version 7; older saved keyframes require a fresh run.
