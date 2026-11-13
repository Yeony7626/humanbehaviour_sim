# UX review — round 4

Yeony, role: independent senior UX reviewer.

**Raw score: 9.3/10. Final score: 9.3/10. No cap applies. The UX >9 threshold is met.** All eight assigned acceptance cases pass independently, with no unresolved material UX issue found within this prototype's fixed scope. This is expert-agent judgment, not an observed user-study result or the owner's Phase 6 human gate.

The rubric, strict round-2 anchors, and `REVIEW-TEST-PLAN.md` v1 are unchanged. Evidence date: 2026-11-11. I did not read the architectural round-4 report and changed no implementation files.

Frozen artifact SHA-256:

- `walkthrough.js`: `C6ADE3D4C55E4F7DEA2B5D5042878F505D8A09C66E71D6D8E0ED77776CF92BD0`
- `study.js`: `74918B251783A7170C66F6404CEEA2309DDBE916B291AAA5079548D887B47EE1`
- `study.css`: `78A152EE6C439CA2FEA95B07EFBBEB784157DB88979D96C58AFC2BD439F01D17`

## Fixed scoring rubric

| Dimension | /2 | Evidence, change from round 3, and residual deduction |
| --- | ---: | --- |
| First-entry clarity, discoverability and navigation | 1.9 | The primary start, source choices and four task destinations are coherent. Entry now promises recorded work-area findings and a suggested comparison, matching what the walkthrough delivers. The prior promise mismatch is gone, supporting +0.1. Slight redundancy between the second and third introductory journey descriptions keeps this below 2.0; it does not impede the task. |
| Plain language, visual hierarchy and data comprehension | 1.8 | Both prominent measures now have immediately available meaning. I verified the repeated-trip definition in Results, comparison, report and downloaded text. Units, scenario, uncertainty and unavailable evidence remain explicit. The long mobile report and repeated context/limitation paragraphs still make evidence scanning somewhat laborious, so this stays at the strong 1.8 anchor despite the useful wording fix. |
| Ease of suggested changes, feedback, reversibility and manual-route clarity | 1.9 | Suggested choices remain primary and expose exact costs; Original/Proposed, matching tests, Undo and keep behavior pass. The complete retained receipt and both next actions now fit visibly together on desktop and mobile, resolving the prior feedback deduction and supporting +0.1. Reviewing an original decision still requires distinguishing the retained original from the displayed tested alternative; the explicit labels make this a small reading cost, not an ambiguity. |
| Consistent state, orientation, history and recoverability | 1.9 | Retained versus preview state, draft separation, report/download, history/restart and correct edited-area identity all pass. Returning to the retained comparison now ends with visible `#comparison-title` focus and the matching comparison, rather than resetting to the generic page heading; +0.1 is justified by that observed behavior. Repeated setup-versus-recorded notices remain a little cumbersome, keeping this below 2.0. |
| Keyboard usability, responsive composition and accessible control semantics | 1.8 | All tested keyboard chains and motion preferences pass. Retain reveals the whole receipt, return reveals the comparison, mobile keyboard selection preserves visible focus and cancellation restores the surviving action. Other nearest-scroll actions, especially Undo, can still place the focus outline against the viewport edge. The control and label remain visible; this is a minor spacing refinement, not a material failure. |
| **Total** | **9.3** | **No score cap; no rounding needed.** |

The three 0.1 gains are tied to directly observed corrections in entry expectations, complete retain feedback, and exact return orientation. Passing tests alone did not increase every dimension: language/hierarchy and keyboard composition remain 1.8 because their minor deductions remain. No score was awarded for excluded live importing, simulation, overlay generation or freeform editing.

## Independent acceptance execution

Fresh evidence is in `review-evidence/ux-round-4/`. I reran my full `check.mjs` suite for all eight owned cases, plus `adversarial.mjs` with 36 actual Tab/Enter actions across desktop 1440×1000 and narrow 390×844, each with normal and reduced motion. The additional runner now requires the complete retained receipt to fit in view and retained-return focus to end at `#comparison-title`. This is independent of the builder's passing suites.

| Case | Result | Fresh evidence and observed result |
| --- | --- | --- |
| T01 — Entry/source | PASS | All three sources and included example lead to explicit example review; primary/next actions and four destinations remain clear. `results.json`, `T01-*.png`, `entry.png`, `copy-check.json`. Revised entry no longer promises a recorded Maps destination. |
| T02 — Prerequisite/setup | PASS | Unconfirmed next/run boundary enforced; pantry and second room inspected; human programme/floor wording and source-count limitation present; keyboard confirm/advance preserves focus. `results.json`, `T02-setup.png`. |
| T03 — Draft versus archive | PASS | Friday/50%/one-day draft survives navigation; fixed recorded Wednesday/100%/07:00–19:00/seeds 1–5 and baseline remain distinct. Download has the recorded scenario and draft boundary. `T03-draft-differs.txt`, `T03-draft-retained.png`. |
| T04 — Maps/manual boundaries | PASS | All six map modes identify their preview status; west-inner recorded selection survives returning from separate setup Maps; manual editing is findable and explicitly unavailable here. `results.json`, `T04-manual.png`. |
| T09 — Retain/preview/report/download | PASS | Left-aisle retained download remains byte-identical after an unkept both-aisle preview. Keeping original preserves both-aisle evidence, matching values/intervals, provenance and correct return. `T09-one-kept.txt`, `T09-after-unkept.txt`, `T09-original-kept.txt`, `T09-original-report.png`. |
| T10 — Keyboard/reduced motion | PASS | Desktop/mobile × normal/reduced full action chains finish without lost or substantially offscreen focus. Full receipt and next actions are visible; retained return ends at comparison title. No animated scroll sequence under reduced motion. `T10-focus.json`, `adversarial.json`, `visible-retain-1440-reduce.png`, `visible-retain-390-reduce.png`. |
| T11 — History/restart/cancel | PASS | Back/Forward retains decisions, restart removes recorded query access, reload starts fresh, cancellation preserves draft and restores visible Preview run & results focus. `results.json`, `T11-cancel.png`. |
| T12 — Narrow composition/output | PASS | Four destination names remain present, page width stays 390px, report/units/limits/actions readable, DOM/visual sequence remains choices→drawing→outcome. Pointer drawing reveal and keyboard focus preservation both work. `T12-report.png`, `T12-option.png`, `adversarial.json`. |

No assigned case is FAIL, BLOCKED or NOT RUN. The additional wrong-area regression also passes: an unkept north edit remains attributed to North work area after selecting South in Results (`unkept-area-mobile.png`).

Specific measured outcomes:

- Desktop keep: focused retained heading y493.58–516.38 in a 1000px viewport; the full receipt and its two actions are in view, not just the heading.
- Desktop retained return: final active element `#comparison-title`, y487.89–513.08, with the correct comparison restored. This is checked after the route render completes.
- Reduced-motion runs contain immediate scroll positions rather than the round-2 animated series. All 36 actual keyboard actions pass the visibility assertion.
- New inline passing-visit definition was visible without opening details in Results, comparison and kept report, and present in the downloaded text (`copy-check.json`).

The archived numerical claims and source identities remain the same as independently checked in round 2; fresh report/download regressions continue to match those values. New copies did not weaken the operational definition, uncertainty or model limitations.

## Remaining minor refinements

The remaining deductions do not block this prototype review: reduce repeated report/context prose without hiding limitations; give Undo and similar focus destinations a small screen margin; remove slight overlap in the introductory journey descriptions. These are refinements, not requirements to invent capabilities outside scope.

## To record in decisions.md

- Independent UX round 4 raw/final score: 9.3/10, no cap, all eight assigned cases pass. UX review threshold >9 is met for this frozen standalone prototype.
- No new scope assumption. This does not record owner visual-gate approval or production readiness.
