# UX review — round 2

Yeony, role: independent senior UX reviewer, applying the owner-requested stricter anchors.

**Raw score: 8.7/10. Final score: 8.7/10. Target not met.** T10 has a reproducible material keyboard/reduced-motion failure. The unresolved-material-issue ceiling of 9 applies; the stronger 8-point cap does not apply because the core task remains completable, retained decisions survive, and I found no misleading design conclusion. This is expert inspection, not user-study evidence or human-gate approval.

Test basis: `REVIEW-TEST-PLAN.md` v1, all eight assigned cases independently executed in Chrome on 2026-11-11. Desktop 1440×1000, narrow 390×844, both normal and reduced-motion preferences. I did not read the architectural round-2 review. Parent PASS reports were not used as my case results.

Frozen artifact SHA-256 identifiers:

- `walkthrough.js`: `41861426A94C2002D270561A2A4058A633F1663A914D08E999592214E26E9606`
- `study.js`: `A8CBB424A15BB5EF1583FBA383463ADC944058951C02EB4B3F571E244430BCC6`
- `study.css`: `78A152EE6C439CA2FEA95B07EFBBEB784157DB88979D96C58AFC2BD439F01D17`

## Fixed rubric

| Dimension | /2 | Judgment under stricter anchors |
| --- | ---: | --- |
| First-entry clarity, discoverability and navigation | 1.8 | Clear primary start, unified source choices, four destinations, explicit Maps boundary and accessible return. Minor remaining inconsistency: entry's “Open a map to explore the evidence” describes the eventual product, although this walkthrough's Maps is only a separate setup preview. The boundary is clear at the destination, so this is not a material failure. |
| Plain language, visual hierarchy and data comprehension | 1.8 | Persistent person-minutes meaning, translated setup programmes, recorded scenario and limits are substantially clearer. Review conclusion and units are understandable without opening provenance. Passing-visit meaning still requires a disclosure; the long mobile report repeats definitions/limitations and puts substantial distance between decision and provenance. Both are minor, bounded refinements. |
| Ease of suggested changes, feedback, reversibility and manual-route clarity | 1.8 | Exact seating costs, left-aisle label, Original/Proposed, matching comparisons, Undo and primary suggestions work. Manual preview is honestly secondary. Feedback itself is well worded; visibility of that feedback is deducted under keyboard usability rather than double-counted here. The distinction between the original retained and the tested alternative shown on return still demands reading two separate sections. |
| Consistent state, orientation, history and recoverability | 1.8 | Independently verified retained one-aisle decision survives an unkept both-aisle preview, original retention keeps the relevant tested evidence, draft remains separate, history works, and restart removes recorded-query access. Reload lifetime is disclosed. No persistent storage is required. Some repetitive context/status copy and the generic heading on return to comparison prevent an exceptional score. |
| Keyboard usability, responsive composition and accessible control semantics | 1.5 | Functional but material gaps remain: keyboard retain sends focus below the viewport, mobile option selection scrolls its focused control offscreen, cancellation drops focus to BODY, and reduced-motion still receives animated scrolling. Mobile source/visual order and report width now pass. |
| **Raw total** | **8.7** | **Unresolved material issue prevents >9.** |

## Independent acceptance results

Evidence folder: `review-evidence/ux-round-2/`. `check.mjs` is my read-only browser runner; `results.json` contains the final run. Two initially ambiguous test selectors were corrected and the entire assigned suite rerun; these were reviewer harness issues, not product failures. The keyboard chain uses actual Tab/Enter navigation rather than programmatic focus. The supplemental diagnostic uses targeted focus only to isolate the already reproduced defect.

| Case | Result | Steps and observed evidence |
| --- | --- | --- |
| T01 — First entry/source | PASS | Fresh page for each PDF, Rhino/Revit and JSON route; separately chose included example. All routes explicitly show example review, no upload/connection success claim, four destinations, Back to start and visible next action. `T01-PDF.png`, `T01-Rhino.png`, `T01-Prepared.png`; exact source-route results in `results.json`. |
| T02 — Prerequisite/setup | PASS | Attempted unconfirmed next and direct Run step: next disabled and no run action until confirmation. Inspected Copy/Pantry and a second room, then confirmed/advanced by keyboard. Human programme/floor text and explicit source-count limitation present; focus survived checkbox rerender. `T02-setup.png`, pantry text in `results.json`. |
| T03 — Divergent draft | PASS | Set Friday/50%/one day, opened fixed study, visited change/report/Maps/setup, downloaded retained decision. Recorded Wednesday/100%/07:00–19:00/seeds 1–5 and baseline 26.0 remained; Friday/50%/1 remained on return. `T03-draft-retained.png`, `T03-draft-differs.txt`. |
| T04 — Maps/manual limits | PASS | Selected west-inner work area, inspected all six map choices, returned to preserved west-inner results; opened manual disclosure. Maps immediately states separate setup example and no recorded overlay, no transferred-selection promise; manual editing explicitly unavailable. `T04-manual.png`, exact map results in `results.json`. |
| T09 — Retain/report/export | PASS | Kept left-aisle comparison and downloaded; previewed both aisles without retaining; second download was byte-identical. Then tested both aisles and kept original: report/download said zero retained removals while preserving the both-aisle test, 26.1 result and matching interval. Retained return selected option 2 and its comparison. `T09-one-kept.txt`, `T09-after-unkept.txt`, `T09-original-kept.txt`, `T09-original-report.png`. Checked displayed/exported values, seeds and build/config identity directly against `../seagram-circulation/results.json`: 26.0/27.2/26.1, 331/333/334 visits, eight/sixteen removed seats, intervals −2.7 to +5.1 and −2.9 to +3.1; caveats preserved. |
| T10 — Keyboard/reduced motion | **FAIL** | Full Tab/Enter option→test→keep→review→return→original→select→undo chain completed under both motion preferences, but retain focused a heading entirely below the viewport. Supplemental mobile selection likewise left active focus offscreen. Reduced-motion preference was true while comparison opening animated scroll through 46 intermediate positions over approximately 291 ms. Details below; `T10-focus.json`, `T10-additional.json`, viewport captures. |
| T11 — History/restart/cancel | PASS | Back/Forward change↔report preserved retained decision; restart from recorded query removed query; reload stayed at fresh entry. Cancellation restored draft/run preparation without claiming new evidence. `T11-cancel.png`, `results.json`. Cancellation's BODY focus is an additional T10-family defect, not a failure of the state-recovery expectations checked here. |
| T12 — Narrow composition/output | PASS | At 390×844 repeated preview→test→keep→report, opened source identifiers, inspected output. Four names present; page width exactly 390; controls/table/limits remain readable. DOM and visual sequence are choices→drawing→outcome. `T12-option.png`, `T12-report.png`, `results.json`. Mobile offscreen active focus is recorded as T10 failure; this composition pass does not imply keyboard acceptance. |

No owned case is BLOCKED or NOT RUN.

## Material defects and bounded fixes

1. **Reveal the actual focused outcome after retain, and preserve visible focus on mobile option selection.** At 1440×1000, Tab/Enter on Keep option for review leaves `#retained-title` at y=1040.58–1063.38, entirely below the viewport, even after 900 ms. The retained decision exists but the keyboard user cannot see where focus went or its confirmation. At 390×844, selecting both aisles leaves the active option button at y=−106.64 to −24.14 after the drawing is auto-scrolled into view. `focus(...preventScroll:true)` plus independent drawing scroll creates the mismatch. Choose a visible logical destination and reveal it; distinguish pointer preview scrolling from keyboard navigation when necessary. Evidence: `T10-offscreen-viewport.png`, `T10-mobile-focus-viewport.png`, `T10-additional.json`.
2. **Respect reduced motion in scripted scrolling.** CSS scroll-behavior does not override an explicit `scrollIntoView({behavior:'smooth'})`. With `prefers-reduced-motion: reduce` verified true, comparison activation produced recorded scroll positions 1→345 across roughly 291 ms. Use immediate scrolling for this preference and verify positions/focus after completion. Evidence: `T10-additional.json` includes the full timestamped browser events; `study.js` test action contains explicit smooth scrolling.
3. **Restore focus after cancelling the preview.** Cancel's control is removed, and `document.activeElement` becomes BODY. Return focus to the restored preview action or review heading. State itself is preserved. Evidence: `results.json` T11 `cancelFocus` and `T11-cancel.png`; `walkthrough.js` cancellation path rerenders without a focus target.

Retest T10, the cancellation branch of T11, and mobile selection in T12 after these corrections. Passing those cases would remove these particular objections; it would not automatically establish a >9 score. The remaining minor deductions above still require an independent assessment against the same stricter anchors.

## To record in decisions.md

- No new product-scope assumption. All required cases were executed within the prototype boundary.
- Raw/final UX score 8.7; material keyboard and reduced-motion defects remain. This is not human visual-gate approval.
