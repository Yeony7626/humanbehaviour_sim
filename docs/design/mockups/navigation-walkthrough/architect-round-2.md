# Independent architectural review — round 2

Yeony, role: independent architectural designer, using **REVIEW-TEST-PLAN.md v1** and the stricter round-2 anchors.

**Raw score: 8.5/10. Applied cap: 8.0/10. Final score: 8.0/10.** The report can attribute a north-area furniture change to the south work area. I treat that exported design-change attribution as a misleading design conclusion under the 8-point cap. Independently, the unresolved narrow-screen scale-legibility issue prevents any score above 9. The target is not met.

## Execution and artifact identity

Executed my own Chrome/Playwright checks against the local artifact, not the builder's scripts: [check.mjs](review-evidence/architect-round-2/check.mjs) and [awkward.mjs](review-evidence/architect-round-2/awkward.mjs). Desktop was 1440×1000; narrow viewport 390×844. Data checks independently loaded the original archive, curated study and baseline plan. Date: 2026-11-11. Exact runtime timestamp and SHA-256 hashes of the reviewed source/data are in [results.json](review-evidence/architect-round-2/results.json).

The automated assertions in that file passed after correcting a reviewer-only evidence filename collision. The initial apparent missing-provenance failure was caused by my screenshot text capture overwriting a downloaded evidence file; it was not a product defect. Download files and `.dom.txt` captures are now separate. Final case judgments below include direct visual inspection and the additional adversarial route; script PASS alone is not acceptance.

No implementation or builder tests were changed. I did not read the UX review. These results do not close the Phase 6 human gate.

## Executed case record

| Case | Final status | Steps, observed result and evidence |
|---|---|---|
| T03 — different draft | PASS | Set Friday, 50%, one day through the actual setup controls, previewed results, kept an alternative, inspected report/download, visited Maps and returned to setup. The fixed evidence remained Wednesday, 100%, 07:00–19:00 and seeds 1–5; 26.0 baseline remained unchanged. The draft controls retained Friday/50%/1. See `T03-friday-draft.txt`, `T03-maps.png`, `T03-draft-retained.png`. |
| T05 — architectural bearings | PASS | Selected all four areas; inspected focus and whole-floor views. Verified SVG scale path lengths 5/10 coordinate metres and uniform screen transforms, baseline level/frame/unit equality, locator highlight, declared unknown geographic north, same Original/Proposed viewBox for both alternatives. Source coordinates confirm the two-table alternative is the left strip. See `results.json` T05 and `T05-bearings.png`. Narrow-scale reading is separately failed under T12. |
| T06 — statistics | PASS | Independently compared all four room means/ranges and both metric rankings against the original archive. Recomputed 26.001666… / 48.828333… → 53%. Opened metric definitions and provenance; inspected coverage and warning. No fabricated missing measures. See T06 observations and `T06-statistics.dom.txt`. Minor friction remains: the passing-visits definition is hidden in a disclosure while combined-stop meaning is adjacent to the values. |
| T07 — exact change/reversal | PASS | Independently compared all three complete archived geometries. Only the specified 2/4 obstacles and 8/16 informal seats change; 91 desk targets and all rooms/walls remain. Executed both previews, Original/Proposed and Undo, checking marked counts and restored state. See `T07-option-1.png`, `T07-option-2.png` and T07 log. |
| T08 — comparison/uncertainty | PASS | Tested both alternatives and switched after comparison. Old comparison disappeared. Independently recomputed paired means and t-based 95% intervals from per-seed values; displayed 27.2/26.1 and intervals −2.7 to +5.1 / −2.9 to +3.1 match rounding. Both span zero. Matching-run/model-error and escape-rule limitations remain. See T08 observations and `T08-both.dom.txt`. |
| T09 — retained state | PASS | Kept one aisle, downloaded; previewed both without keeping and downloaded again. Downloads were byte-identical. Then tested both, kept original and verified zero retained seat loss with the 16-seat alternative preserved as tested evidence. Return restored the corresponding comparison. See `T09-kept-one.txt`, `T09-after-unkept-two.txt`, `T09-kept-original.txt`. |
| T12 — narrow composition/drawing | **FAIL** | Completed selection → preview → comparison → keep → review at 390×844. No page overflow, choices precede drawing/outcome in DOM and visual order, report/table readable. However, direct screen-transform measurement puts the scale numeral font at **6.036 CSS px**; the visual evidence confirms tiny 0/5 m labels. The scale exists and is geometrically correct but is not comfortably interpretable at normal narrow-screen size. Locator remains recognizable at 70 px. See `T12-preview.png`, `T12-review.png`, T12 measurements. |
| T13 — standalone take-away | **FAIL** | The retained-original path passes: report/download provide the decision, exact cost, outcome, interval, source and limitations. An additional fresh-context unkept path fails: north change preview → choose left aisle → Back to results → South work area → Review sheet. The resulting report says **South work area / Clear the left aisle / 2 tables removed · 8 informal seats lost**, with no North attribution. Download likewise says Selected area: South and pairs it with the north-only edit. See `unkept-room-switch.png`, `unkept-room-switch.dom.txt`, `unkept-room-switch-download.txt`; reproduce with `awkward.mjs`. |

All assigned cases were executed. None are BLOCKED or NOT RUN. Evidence filenames in the table are under `review-evidence/architect-round-2/`.

## Material findings and bounded fixes

1. **Bind a proposed change to its actual work area in report/download.** `study.js` `reviewState()` combines the mutable Results selection `s.room` with the north-only `s.option` when no decision has been retained. Separate browsed-room context from the proposed-change location, or explicitly present both contexts. The untested left-aisle report must identify North and must not silently acquire South's baseline. Repeat the unkept room-switch path with both alternatives and after viewing a recorded comparison; also rerun the retained path so the correction does not break its currently correct behavior.
2. **Keep scale numerals readable at narrow widths.** Preserve the 5/10 m path lengths, but prevent SVG scaling from reducing labels to 6 px. Use screen-readable text or a responsive geometry-aware label size, with space to avoid hiding furniture or opening lines. Reinspect focus and whole-floor drawings at 390×844; verify the metric length still matches the geometry.
3. **Minor refinement: explain passing visits beside the metric.** “Sampled through-trips, not unique people” would prevent unnecessary interpretation work when comparing areas. Existing detailed explanation is correct; this is not the cause of a failed case.

## Fixed rubric under stricter anchors

| Dimension | /2 | Basis |
|---|---:|---|
| Architectural relevance and five goals | 1.9 | The visible evidence coverage now distinguishes available stop/through-trip evidence from unavailable behavior measures. The design question and sacrifice of informal seating are pertinent. Minor limitation: the next investigation is only broadly described as other obstructions; this is an appropriate bounded prototype, not a demand for new simulations. |
| Spatial legibility | 1.5 | Geometry, locator, verified level and unknown-north disclosure are strong. T12 leaves a material normal-size scale-reading gap. |
| Evidence interpretation | 1.8 | Archive identity and paired uncertainty verified directly; observed limitation is properly disclosed. Passing-visit meaning is less immediate than stop meaning. The wrong-area report is principally deducted in the journey dimension rather than counted twice here. |
| Actionability and trade-offs | 1.9 | Exact alternatives, correct cost, cautious comparison, working undo and retained decisions survived adversarial preview changes. The suggested next action after rejecting these options is still general. |
| Review journey and take-away | 1.4 | The kept-decision path is substantially improved and independently verified. The unkept report combines the selected south room with a north-only edit, making a normal design-discussion take-away misleading. |
| **Raw total** | **8.5** | **8.0 cap applied for misleading exported change attribution. Final 8.0/10.** |

What separates this from 10 is demonstrated, not hypothetical: a wrong-room proposal report, a geometrically accurate but unreadably small mobile scale, and some remaining explanatory friction. Fixing them should be judged by rerunning the same cases, not by awarding points for adding controls or text.

## To record in decisions.md

- No product assumption resolved by this review. Archived metadata independently confirms L02, metres and the source frame.
- Reviewer judgment: wrong-room proposal attribution triggers the stricter misleading-conclusion cap; scale legibility is a material T12 failure despite passing width/order assertions.
- Phase 6 human gate remains open.
