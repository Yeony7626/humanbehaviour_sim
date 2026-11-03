# PDF detection prototype implementation plan

> For agentic workers: execute the assigned independent modules without reverting other workers. Keep phase-gate files read-only. This plan implements the owner's approved detection experiment, not a new simulation phase.

**Goal:** Compare the current importer with a vector-aware recognition prototype on the owner's architectural PDF, showing walls, room enclosures and furniture separately.

**Architecture:** Preserve PDF paint paths, transforms, compound fills and layer evidence before classification. Reconstruct rooms from supported architectural boundaries. Run old and new paths on identical crops and scale, and evaluate against independently annotated original drawings. Keep outputs outside the simulation until reviewed.

**Tech stack:** Existing TypeScript, PDF.js, browser Canvas and React application. Standalone HTML comparison artifact. Local Python/PDF tools may inspect the source and author test fixtures; no cloud upload or new inference service is part of this experiment.

**Spec:** Owner messages approving the prototype; docs/00-goal.md, current Phase 6 and existing plan.json contract remain authoritative.

## Constraints

- Do not edit sim-core, simulation contracts, phase gates or normative decision/spec documents.
- Before = current complete importer, frozen before prototype changes; also retain its raw line evidence so hidden mistakes remain inspectable.
- Development case: page 4 first floor. Held-out case: page 6 fifth floor, same building and drawing conventions; not external validation.
- References are agent annotations, with uncertain geometry excluded from metrics and disclosed for owner review.
- No hand-coded source-file coordinates or reference polygons inside the detector.
- Recognition output and manually annotated reference remain separate data paths.
- No claim of trained semantic AI unless a trained model actually runs. This experiment tests vector/geometry evidence first.
- A/B navigation correction is separately authorized: remove main tab; retain comparison as an optional plan-review action.

## Tasks

- [x] Freeze baseline outputs, source SHA-256, crops, scale and timings.
- [x] Independently annotate clear room enclosures, walls and furniture on original development and held-out pages.
- [x] Extract compound vector paint paths and transforms with runnable tests.
- [x] Classify wall evidence from vector geometry and reconstruct room enclosures; keep uncertain features explicit.
- [x] Preserve separate furniture evidence and measure changes honestly, including unchanged results.
- [x] Run one frozen version on the held-out page; preserve its failure before using that page for development.
- [x] Produce an interactive before/after viewer with per-class overlays, reference visibility and measured misses/extras.
- [x] Independent tester verifies source separation, metrics, runnable tests and desktop/mobile comparison.
- [x] Remove persistent A/B tab, verify optional comparison and return navigation.

## Authorized extension — 2026-10-30

The owner requested enough functional detection iterations to make the provided plan usable, followed by two UX review/fix loops. These remain Phase 6 product refinements; simulation contracts and human gates are unchanged.

- [x] UX loop 1: separate simulated first-time-user and architect reviews, followed by implementation and desktop/mobile checks.
- [x] UX loop 2: independent first-time-user and architect reviews on a stable build, followed by the final correction batch and confirmation.
- [x] Final independent functional verification of PDF import through a simulation, retaining all reviewed furniture and disclosing withheld structural strokes.
- [x] Freeze the revised detector and evaluate untouched page 7 before reporting final recognition results.

The first frozen page-6 evaluation failed (only one named enclosure). Its output and original freeze manifest are retained. Page 6 became development data after that failure. Page 7 was independently annotated from the original drawing before its revised-detector evaluation; it is an unseen floor from the same drawing set, not external validation.

The v2 frozen room detector matches all 4/6/5 clear enclosures on pages 4/6/7. Subsequent full-import checks led to a separately documented furniture review step: two page-6 structural strokes withheld and one page-7 footprint aligned by 3.455 mm. Frozen outputs remain preserved, and page 7 is not described as an untuned final end-to-end import test. Furniture detection remains incomplete; exact results and limitations are in packages/ui/PDF-DETECTION-VALIDATION.md. Independent production-UI import on page 6 completed a full default office-day run with 6 rooms and 44 retained furniture objects.

## Review focus

- Compound floor-fill cutouts must not become furniture or wall islands.
- Functional labels do not necessarily imply separately enclosed rooms.
- Door connections and shared wall boundaries matter more to simulation than recovered object counts.
- Scanned drawings have no vector geometry; this PDF prototype cannot establish scan accuracy.
- Every view must use the same crop, scale and coordinate transform across baseline, candidate and reference.

## Success reporting

Report observed wall coverage, room/furniture matches and false detections with the declared tolerance. Show unsolved cases. Correction time cannot be claimed without a measured correction session. Full simulation validation and the human visualisation gate remain open.
