# Native plan correction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans in the current workspace; preserve existing edits and human Phase 6 gates.

**Goal:** Show the owner's real 308 doorway, make manual door correction practical, and interpret upper unit volumes and bedroom counts correctly.

Owner decisions: 308A's modeled +254 mm opening bottom is an error; treat it as an ordinary door. Unit 204 is entered on L2 and needs no independent L3 entrance/household. No separate bedroom identified means open plan / zero, without a mandatory bedroom question.

- [x] Reproduce each defect in detached Python/UI tests before fixes. Keep raw model evidence and explicit owner correction separate.
- [x] Add bounded local door-correction hints keyed by native UniqueId. Apply the approved floor-offset correction to 308A while preserving original cutout/provenance. Do not globally relax raised-aperture validation.
- [x] Default units to zero bedrooms unless source labels or contained bedroom records establish a count. Upper sections of units owned on a different level remain visible as context, without a second household or a missing-door demand.
- [x] Replace precision two-endpoint placement with selected rooms, editable width and a single wall click. Stage a narrow passage between opposing wall faces, reject wide/unrelated gaps, third-room overlap, blocked geometry or conflicting openings, and apply room/door geometry atomically. Preserve the strict shared-edge validator for committed geometry.
- [x] Update unit review copy/defaults and optional detail correction. Verify actual 308 routing, unit 204 population/access treatment, bedroom defaults, manual door creation and invalid-edit rollback. Separate test session and browser review; no normative/core changes.

**Implementation choices:** Door geometry correction modifies only the imported review, never Revit. A manual door is an explicit web-review assumption, with a maximum 0.6 m wall gap and 1 m pick distance; larger/ambiguous edits need source correction. Single-floor analysis keeps the upper portion of 204 as context; its internal inter-floor household movement is not independently simulated on L3.

Verification: independent test session passes 59/59 Python, 54/54 focused UI tests, typecheck and production build. Two actual-capture integration cases pass, including the original missing-308 door wall gap. Browser sync visibly stages 18 spaces, 13 openings and five arrivals. Final hands-on one-click placement remains unverified: the browser moved into a running review during inspection; no further edits were made there. Human visual/face-validation gates remain open.
