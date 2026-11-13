# Building import fixes — approved navigation preserved

Owner request: fix the three reading-report failures discovered during usability polish, without breaking the approved navigation and usability changes.

## Changes

- `sourceUse.openToBelow: true | false` now takes precedence over the older floor-group inference. Explicit false no longer becomes a void. The flag survives conversion to residential drawing context, and re-registering a plan refreshes the drawing cache. Captures without the flag keep the legacy rule.
- The import review now shows the capture mode and a collapsed **What was read** disclosure directly under its heading. Each kind has the source counts and expandable used/dropped rows, floor, reason, and source identity. Dropped rows are red and labelled in text. The report introduces no extra review blockers.
- Older captures receive a level-based report from draft elements and reported omissions. The UI states that this is not a complete 3D inventory. Capture version comes from connector status and is not inserted into the snapshot or plan hash.
- A dropped element receives a red plan marker only when the source supplies a real XY point on the matching floor and phase. The final live review caught a separate-native-level/phase versus assembled-level mismatch; the correction and actual planter fixture regression also reject a different phase. Floor-only evidence remains a floor-labelled report row; no position is invented.
- Wider building-import testing found a fourth, pre-existing failure: linked flights of a 3D stair could be classified separately and remove an office's access route. W14 now classifies the connected flights using the union of their served anchors. The existing stair components are reused. Older level captures retain their previous result, and 3D slab evidence remains effective if the optional report is absent.

## Scope and compatibility

No global destinations, workspace routes, Low/Mid/High placement, playback controls, results disclosures, simulation schedules, or character/accessibility settings were edited in this fix. The new disclosure stays inside the existing import review; its Rooms / Doors / Arrival tabs remain intact.

No gate-author tests, fixtures, pins, spec, or decisions were edited for this task. Earlier unrelated workspace edits are retained.

## Evidence

- Original reproduction: all three cases in `p6-reading-report.test.ts` failed before the fix; all three passed afterward.
- Additional stair failure reproduced with the original HEAD versions of `review.ts` and `residentialContext.ts`, overlaid in memory by `output/import-baseline.config.mjs`. No working source was reverted. The same gate case passes with the fix.
- Builder checks: 38/38 across the two building gate files and import regressions before the final report-absence regression was added; 24/24 across reading, intake, and added regression tests afterward.
- Independent automated verification on the final coordinate correction: **140/140 tests across 17 files**, UI typecheck and production build passed. This includes all six requested usability files (48 tests in the current collection). Initial host-memory failures were followed by successful serialized runs; see the [test report](test-report.md).
- Independent browser verification: import disclosures and old-capture warning passed; the final L3 marker retest shows the planter at its actual source point with a red circle and label on desktop and mobile. Other omissions remain list-only. Playback focus/seek, results evidence, four global destinations and local Low/Mid/High run identity passed the bounded live regression. See the [UX test report](ux-test-report.md), including its source-audit limitation and explicit carryforward of the broader checks before the final coordinate-only correction.

This is a bounded import and usability regression pass, not a full Phase 6 gate approval or a fresh whole-product score. Browser connector evidence uses captured fixtures, not a live Revit session.

## To record in decisions.md

Nothing. Existing W14 rules and the approved navigation are preserved.
