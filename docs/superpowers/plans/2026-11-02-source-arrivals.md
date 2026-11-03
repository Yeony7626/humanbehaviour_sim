# Source-backed arrivals Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement these tasks in place. Preserve the existing dirty workspace and human Phase 6 gates.

**Goal:** Prefill entrance locations from source geometry so an architect reviews arrivals instead of tracing them.

**Scope:** Revit bridge conversion and native review presentation/edits. Existing one-stop vertical-link and street-entrance contracts; no core or normative changes. The owner explicitly requests automatic source-based arrivals.

- [x] Add failing detached tests for stair-door arrivals, native elevator-door fixtures, floor/structure clearance, ambiguous or unsupported evidence, and verified exterior doors on an explicitly grade level. A null Room relation is never proof of outdoors.
- [x] Implement `tools/revit/bridge/arrivals.py`: use supported floor geometry, verified doors and native lift equipment; retain stable source IDs, provenance and parameter assumptions. Prove a shaft with native lift-door evidence plus absent floor support, then represent it with the existing review-role/blocking-footprint convention. Preserve reference levels before local selection. Unverified evidence yields a diagnostic, not a guessed entrance.
- [x] Integrate conversion. Current Snowdon target is three stairs and two lifts, if actual geometry supports them. Exterior entry is automatic only with explicit grade and exterior evidence; the current L3 capture is not a ground/site validation.
- [x] Update Arrival tab to list and select detected source arrivals, explain assumptions, allow correction/addition, and require manual placement only when no supported arrival exists. Add UI/draft regressions.
- [x] Separate tester and independent geometry reviewer check actual capture, source clearance and routing. Verify browser without applying occupancy guesses. Record exact automatic and withheld counts and remaining limits.

**Builder choices:** Locations are source-backed proposals. Stair width 1.2 m and lift capacity 8 remain explicit editable defaults unless measured source values exist. Rise comes from the nearest lower native level, labelled as a level-based assumption. Upper-floor population shares/timing stay under the existing run config. No Revit reload is required for the current stair/lift evidence.


## Execution record

- Ruling: stair arrivals belong inside supported core landings, preserving physical door crossing. The initial floor-side draft was rejected by independent review because it bypassed stair-door counts/capacity.
- Ruling: include blocking segments and the full 0.4 m-wide anchor-to-arrival sweep. Unknown floor support is permitted only within the already verified doorway portal strip, with its threshold-finish assumption retained. No other void can be crossed.
- Ruling: preserve all native reference levels before local floor selection, so rise is not silently reset to 3.3 m.
- Ruling: ground entry remains conditional on explicit grade plus native exterior-host Function. Current V5 L3 capture suffices for its five arrivals; actual Snowdon ground/site verification is deferred and not claimed. The updated metadata-export add-in builds but was not loaded for this L3 test.
- Separate verification: 55 Python, 43 UI, typecheck/build and actual-source routing pass. All five arrivals reach the test office; removing each stair door breaks its route. Local large-model route test uses a 30-second timeout because four grid builds take about 10 seconds; no normative gate timeout changed.
- Actual snapshot: 18 spaces, 12 doors, three automatic stair arrivals, two automatic lift arrivals, two source-backed shaft blockers. Human Phase 6 gates remain open.
