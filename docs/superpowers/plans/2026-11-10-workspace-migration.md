# Approved workspace migration implementation plan

> Execute using the subagent-driven-development skill, with independent file ownership and final read-only testing. No commits requested.

**Goal:** Apply the eight approved mockups to the main application and connect their controls to real plans, workers, replay and comparison results.

**Architecture:** React surfaces consume the existing RunSession, SeedSet and WhatIfCtl. Preserve worker contracts, deterministic simulation and all existing import validation. Render the approved white/Manrope/rust architectural system using actual geometry. No archived mockup dataset is used as live evidence.

**Spec:** docs/spec.md Phase 6; docs/design/tool-workspace-direction.md and approved eight mockups, owner approval 2026-11-10. This migration supersedes the mockup-only restriction for implementation, not the evidence limitations.

## Constraints and review focus

- Phase 6 only; no core, spec, decisions or gate edits. Existing working changes preserved.
- Low/mid/high describe plan detail; simulation-day settings stay separate.
- Results attach to exact plan/config/seed context. Draft edits never inherit baseline measurements.
- No invented travel benefits, simulated progress, heatmaps or replay. Missing inputs/errors remain actionable.
- Preserve multi-floor/public/residential support, import corrections, old deep links and accessible controls.
- Read-only independent functional review, bounded desktop/mobile visual review, then documentation.

## Tasks

- [x] Maps: create app/workspace/MapsWorkspace.tsx and maps-workspace.css, using real RunSession data, StudyCanvas and replay; existing detailed map views stay accessible. Test pending, room/floor changes and run identity.
- [x] Detail studies: create app/workspace/DetailWorkspace.tsx and detail-workspace.css. Draw programme bubbles from actual rooms, unfurnished and furnished plans; route valid geometry edits through WhatIfCtl validation and real paired simulation. No schematic-bubble movement claims. Test geometry edits and evidence invalidation.
- [x] Import and report: preserve actual PDF/native import actions while matching approved intake layout. Create app/workspace/ReviewSheet.tsx and review-sheet.css using current plan and real diagnosis/comparison evidence, printable drawings and always-visible limitations. Test notes, pending evidence and print structure.
- [x] Root integration: App.tsx shell/navigation and SetupWorkspace with real scenario/run controls and room schedule, real comparison screen with drawing-led editing. Preserve old map/detail/3D routes. Approved mockups remain references only.
- [x] Owner extension: automatically suggest low/mid/high from stated plan evidence after import; briefly explain the suggestion, allow correction, and confirm before starting the new analysis. Generated layout targets are not evidence of source furniture. Wire both PDF/native acceptance and direct JSON intake to the same review.
- [x] Verification: typecheck, 70 focused tests, real browser run/progress/replay/comparison, responsive and two-page A3 print captures, separate test session and finish reviewer. Final bounded finish verdict: ship. Scope and limitations recorded in `.impeccable/review/live-workspace/verification.md` and `documentation.md`; owner visual approval remains separate.

## Implementation rulings

- The current plan supplies geometry for all detail views. Changing presentation to programme/unfurnished does not silently delete model inputs. Structural changes must pass the existing plan editor's validation before simulation. This avoids presenting a new unvalidated bubble-to-route engine as existing capability.
- Extend the existing design system; no new concept seed or visual direction. Match approved screenshots at desktop and mobile.
