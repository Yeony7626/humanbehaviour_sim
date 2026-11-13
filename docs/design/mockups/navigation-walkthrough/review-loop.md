# Architect + UX review loop

Owner request (2026-11-11): review with an architect and UX designer, iterating until both exceed 9/10.

## Fixed scope and scoring

Review the standalone clickable prototype: entry, source/setup, recorded results, suggested changes, keep/undo and output. Production simulation, real importing and unrestricted geometry editing are not implemented or scored as completed capabilities. Their boundaries must be discoverable and honest. The owner's preference is suggested adjustments first, with manual editing available as a secondary route.

Each reviewer independently scores five dimensions from 0–2, total /10. Use the same dimensions and threshold on every round. Scores are expert-agent judgments, not observed user-study results or the Phase 6 human gate. Above 9 means >9.0 for each reviewer; do not average away a failed review or round up 9.0. Do not inflate scores to reach the target.

Architectural designer dimensions:
1. Relevance to architectural decisions and the project's five behavioral goals.
2. Spatial legibility: location, scale/context, original/proposed and selection.
3. Evidence interpretation: units, provenance, uncertainty, assumptions and scope.
4. Actionability and trade-offs: exact change, capacity cost, honest comparison, retain original.
5. Coherence of the review journey and its take-away for a design discussion.

UX designer dimensions:
1. First-entry clarity, discoverability and navigation.
2. Plain language, visual hierarchy and data comprehension.
3. Ease of suggested changes, feedback, reversibility and manual-route clarity.
4. Consistent state, orientation, history and recoverability.
5. Keyboard usability, responsive composition and accessible control semantics.

Reviewers cite source or screenshot evidence and identify material deductions. After fixes, rerun relevant browser checks and refresh captures. Reuse reviewers for re-scoring; independently report each round before synthesis. Stop only when both exceed 9, or report a concrete blocker without pretending the target was met.

## Owner-requested stricter anchors (round 2 onward)

Owner: “set the reviewer as more picker entity.” Keep the five dimensions, but apply these stricter anchors consistently from round 2 onward. Round 1 scores remain historical under the original anchors.

- Review as a skeptical practicing architect / senior UX reviewer, not an implementation advocate. A feature being present does not earn 2/2: demonstrate its clarity, usefulness and correct behavior on the actual artifact.
- 2.0: exceptional within the stated scope, with direct evidence and no material friction. 1.8: strong, only minor refinements remain. 1.5: functional but a material gap remains. 1.0: substantial ambiguity or friction. 0: absent or misleading. Intermediate tenths require an explanation.
- Any misleading design conclusion, lost retained decision or blocked core task caps the overall score at 8/10.
- Any unresolved material usability, spatial-interpretation or evidence-interpretation issue prevents a score above 9/10, regardless of the raw sum.
- Exercise awkward cases: changing a preview after keeping another option; return through report/history; keyboard-only compare/retain/revert; setup settings different from the fixed archive; narrow viewport. Verify data and exported claims against their actual source. Test those relevant to your role independently; do not rely solely on the builder's PASS report.
- Cite concrete source, browser or visual evidence; distinguish reproducible defects from personal aesthetic preference. Do not invent missing capabilities outside the fixed prototype scope, reward added complexity, relax the standard to meet the target, or raise a score merely because a requested edit was made.
- Score independently without reading the other reviewer’s report. Report the raw dimension total and any cap applied. Explain what still separates the result from 10.

## Evidence

Browser scripts: verify.mjs (entry/setup integration), verify-study.mjs (recorded result/change interactions and data consistency). Screenshot files are refreshed from those scripts. Archived data source: ../seagram-circulation/results.json; curated study.json must preserve its geometry and statistics.

## Round log

| Round | Architectural designer | UX designer | Outcome |
| --- | --- | --- | --- |
| 1 | 8.4/10 | 8.3/10 | Target not met; bounded corrections underway. |
| 2 | 8.0/10 (raw 8.5; misleading-output cap) | 8.7/10 | Stricter anchors + test plan v1. Wrong-area unkept report, tiny mobile scale and keyboard/reduced-motion failures. |
| 3 | 9.2/10 | 9.0/10 | All assigned acceptance cases pass independently. UX still below the strictly-greater-than-9 target; wording, inline visit definition and outcome-navigation refinements remain. |
| 4 | 9.3/10 | 9.3/10 | Both exceed 9 under the stricter anchors and unchanged acceptance plan. All 13 distinct acceptance cases pass across the two independent reviews. |

Round 1 reports: architect-round-1.md and ux-round-1.md. Shared issues: kept options were absent from review/download, setup/recorded contexts were mixed, drawing bearings and data interpretation needed clarification, and disappearing controls lost keyboard focus. The UX reviewer reproduced the focus loss in Chrome. Existing tests had not covered it.

Fix scope: retained-state report/download; explicit example-context boundaries; metric scale and source-floor locator; provenance and interpretation; keyboard completion and matching mobile DOM/visual order. No production files or simulation contracts change.

## Final result

Threshold met in round 4. Final independent reports: architect-round-4.md and ux-round-4.md. Each reviewer independently reran all eight assigned cases on the final artifact, with overlap covering scenario, retention and narrow-screen behavior. Their evidence directories include artifact hashes, timestamps, screenshots, downloaded reports and browser/data checks. The architectural review also repeats all four tested/untested room-switch variants and scale/resize measurements. The UX review includes 36 extra Tab/Enter interactions across desktop/mobile and normal/reduced motion.

Both final scores are 9.3/10 with no cap. Remaining deductions concern minor density, locator/context detail and text-summary presentation; no material acceptance failure remains in tested scope. These are expert-agent judgments of the standalone prototype, not observed user-study results, calibration, production readiness or the owner's Phase 6 visual gate. Production implementation remains unchanged.
