# Independent architectural review — round 1

Yeony, role: independent architectural designer reviewing the prototype, not the repository's spec-author Architect agent.

**Score: 8.4/10. The fixed >9.0 threshold is not met.** The strongest element is the honest design conclusion: the archived tests do not justify losing informal seats. The weakest is the handoff from that conclusion to a usable design-review take-away.

## Scope and evidence

Reviewed the fixed rubric in `review-loop.md`, `docs/00-goal.md`, the prototype README, `study.js`, relevant `walkthrough.js` rendering/state/download code, and `entry.png`, `setup.png`, `results-study.png`, `change-preview.png`, `change-tested.png`, `change-mobile.png`, and `results-study-mobile.png`. Source review confirms the curated data contains build/configuration provenance and seeds. Archive equality and fresh browser verification were supplied by the coordinating agent; I did not independently rerun the browser or archive comparison. No UX review or detector output was consulted.

This is an expert-agent assessment of a standalone navigation proposal. It is not user-study evidence or approval of the Phase 6 human gate. No deduction is made for absent production imports, new simulations, or unrestricted manual editing; those are outside the fixed scope.

Before completing this review I also inspected the newly supplied `review-setup-source.png`, `review-setup-people.png`, `review-setup-run.png`, `review-maps.png`, and `review-report.png`. They confirm the source-based findings: setup boundaries are explicit; Maps promises selected-space continuity without the recorded selection; and the review destination shows the setup draft but no retained design conclusion. The score is unchanged.

## Fixed rubric

| Architectural dimension | Score /2 | Evidence and material deduction |
|---|---:|---|
| Relevance to architectural decisions and the five behavioral goals | 1.9 | Results connects a named work area, stop burden, passing visits and a concrete furniture decision. `study.js` explicitly says speed, dwell, programme activity and encounters are unavailable rather than inventing them. Small deduction: the scope explanation is collapsed while the entry promises movement, staying and meeting; a compact always-visible evidence-coverage line would make the relationship to the five goals clearer. Missing measurements themselves are not penalized. |
| Spatial legibility: location, scale/context, original/proposed and selection | 1.5 | Selected-room outline, actual furniture geometry, removal ghosts and same-frame Original/Proposed switching work well on desktop and mobile. However, `diagram()` has no metric scale or orientation cue. The default crop loses the selected area's relationship to the whole floor and core. The study is L02 by room identifiers but the shared header says Floors 2–4 typical. A reviewer cannot confidently establish physical distance or the precise floor of the finding from the drawing. |
| Evidence interpretation: units, provenance, uncertainty, assumptions and scope | 1.8 | Units, person-minute explanation, five-run ranges, paired interval spanning zero, independent setup draft and congestion-escape caution are unusually clear. Deduction: the interface's `provenance()` shows scenario but not the archived source/build/configuration identity available in `study.json`. The interval's exclusion of model error is explained on Results but not beside the comparison where the conclusion is made. |
| Actionability and trade-offs: exact change, capacity cost, honest comparison, retain original | 1.9 | Two or four tables are visibly removed, the cost is eight or sixteen informal seats, 91 desk places are retained, and Keep original is the recommended action. Changing options invalidates the tested result in source. Suggested choices precede the secondary manual-editing explanation. Small deduction: “Clear one aisle” does not identify which aisle in words or on the drawing, so it takes visual inference to connect the option to the exact spatial strip. |
| Coherence of the review journey and its take-away for a design discussion | 1.3 | Entry and setup form a coherent path; results-to-preview-to-comparison is easy to explain. Material deduction: `report()` and the download contain the setup draft and setup-selected space, but omit the recorded selected work area, tested/kept alternative, seat cost, measured difference, interval and caution. Keeping an option therefore does not produce a corresponding take-away. Also, `maps()` promises selected-space continuity while actually showing the separate setup fixture selection; the page does not clearly explain that break. |
| **Total** | **8.4** | **Below the fixed threshold.** |

## Prioritized fixes

1. **Complete the prototype's design-review take-away.** Let the review page and text download read the study's actual selected, tested and retained state. Include the recorded scenario, work area, exact furniture change, seats lost/desks retained, comparison and paired interval when tested, recommendation and model caution. Distinguish untested preview from recorded comparison and kept option; retain the explicit prototype/local-state wording. This needs no production export system.
2. **Give the study drawing architectural bearings.** Add a geometry-based metric scale, the recorded level, and a small whole-floor locator highlighting the selected area. Indicate the drawing orientation only to the extent supported by the source; do not invent geographic north. Label the changed strip (for example, left aisle in this drawing) so “one aisle” has an unambiguous spatial referent. Keep identical framing between original and proposed.
3. **Make the transition to Maps honest at the destination.** State visibly that Maps currently previews the setup source plan and is not the selected recorded study's evidence. Remove the unsupported selection-continuity promise for that transition, or carry the actual study context if feasible within this prototype. Do not invent overlays. Add a short visible coverage statement on Results so missing behavioral evidence is apparent without opening details.
4. **Make the recorded evidence traceable where it is used.** Add a compact source-details disclosure containing archive identity, build/configuration identifiers and seeds from the existing data. Beside the comparison interval, say it reflects variation across matched runs and does not cover model error. Carry those details into the review take-away.

These are bounded prototype refinements. A later score should depend on their actual implementation and refreshed evidence, not on agreeing to this list.

## To record in decisions.md

- Assumption: room identifiers prefixed `L02` indicate the recorded level; verify against the archived geometry metadata before labeling it in the interface.
- Assumption: an explicitly labelled prototype review summary can include the archived evidence and local option state without implying production export capability.
- This review leaves the Phase 6 human gate open.
