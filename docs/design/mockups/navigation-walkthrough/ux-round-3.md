# UX review — round 3

Yeony, role: independent senior UX reviewer.

**Raw score 9.0/10; final score 9.0/10. No cap applied. The >9 target is not met.** All assigned acceptance cases now pass. This removes the material-objection ceiling, but a passing acceptance suite does not automatically earn an exceptional score. I have preserved the stricter round-2 anchors and the prior minor deductions rather than awarding points simply because the builder addressed defects.

Basis: `REVIEW-TEST-PLAN.md` v1 and the unchanged strict anchors in `review-loop.md`. Evidence date 2026-11-11. No architectural round-3 review was read. No implementation files were changed by this reviewer.

Frozen SHA-256 identifiers:

- `walkthrough.js`: `DCC93A50A9AFBFB641D4F866D6D909DCF61EE7CA7F776A90B82E7A2FAE0B72E4`
- `study.js`: `C75FA18E0212F858740BAC70328781329F0C6421BCCF0611F12ACE7358C1C343`
- `study.css`: `78A152EE6C439CA2FEA95B07EFBBEB784157DB88979D96C58AFC2BD439F01D17`

## Fixed rubric and remaining deductions

| Dimension | /2 | Judgment |
| --- | ---: | --- |
| First-entry clarity, discoverability and navigation | 1.8 | Strong start/source/task navigation; Maps boundaries are clear upon arrival. The unchanged entry journey still says “Open a map to explore the evidence,” although this prototype's Maps is a separate source-example layout preview. This small promise mismatch remains. |
| Plain language, visual hierarchy and data comprehension | 1.8 | Persistent person-minutes meaning, units, scenario, cautious conclusion and source traceability work. Passing visits still lacks its essential “sampled trips, not unique people” explanation beside the number. The fuller disclosure is discoverable, so this is a minor refinement, not missing evidence. |
| Ease of suggested changes, feedback, reversibility and manual-route clarity | 1.8 | One-click suggestions, cost disclosure, Original/Proposed, test matching and retained decisions work. Desktop retain feedback now appears, but only its heading is revealed at the lower viewport edge; the receipt and View review sheet action remain below the fold. There is room to make the intended next step immediately evident. |
| Consistent state, orientation, history and recoverability | 1.8 | Draft separation, retained/unkept decisions, report/download, history/restart and edited-area binding pass. “Return to retained comparison” restores the right data but final focus/scroll is the generic change-page heading because hashchange overrides the comparison focus. The user still has to find the reopened comparison. This is minor navigation friction rather than data loss. |
| Keyboard usability, responsive composition and accessible control semantics | 1.8 | Material defects are resolved: tested focus remains visible, motion preference is honored, mobile keyboard selection does not scroll its focus away, and Cancel restores the surviving action. Minor polish remains: nearest scrolling parks some focus at the exact screen edge, clipping part of its outline, and reopening a retained comparison lands at the page heading. Strong, not exceptional under the 1.8 anchor. |
| **Total** | **9.0** | **No unresolved material acceptance failure. No cap. Do not round above 9.** |

The return destination is discussed in both orientation and accessibility to explain its effects; the total does not imply two separate material defects. The visible-feedback issue is now minor: the decision is confirmed, the next action is reachable, and one Tab brings it into view.

## Independent execution

Evidence folder: `review-evidence/ux-round-3/`. I reran all eight assigned cases with my own `check.mjs`, not only the builder's affected-case scripts. I strengthened its focus assertion from viewport intersection to full focused-element visibility with at most one CSS pixel rounding allowance. This tolerates native subpixel layout, not an offscreen label. `adversarial.mjs` adds 36 actual Tab/Enter actions across 1440×1000 and 390×844, each with normal and reduced motion. Scroll event samples verify actual motion, not only a CSS declaration or code inspection.

| Case | Result | Fresh evidence |
| --- | --- | --- |
| T01 — Entry/source | PASS | PDF, Rhino/Revit, prepared JSON and included-example routes checked in fresh pages; explicit examples, four destinations, next step and start route. `results.json`, `T01-PDF.png`, `T01-Rhino.png`, `T01-Prepared.png`. |
| T02 — Prerequisite/setup | PASS | Unconfirmed next/run gated; pantry and another room inspected; human programme text; keyboard confirmation and advance. `results.json`, `T02-setup.png`. |
| T03 — Different draft | PASS | Friday/50%/one day preserved through fixed recorded study, change/report/Maps/setup. Download remains Wednesday/100%/07:00–19:00/seeds 1–5 with separate draft disclosure. `T03-draft-differs.txt`, `T03-draft-retained.png`. |
| T04 — Maps/manual boundaries | PASS | All six map choices remain bounded previews; selected west-inner results preserved on return; manual route explicit. `results.json`, `T04-manual.png`. |
| T09 — Retain/change/report/download | PASS | Kept left-aisle summary remains byte-identical after unkept both-aisle preview; keeping original preserves the tested both-aisle evidence and correct return. `T09-one-kept.txt`, `T09-after-unkept.txt`, `T09-original-kept.txt`, `T09-original-report.png`. |
| T10 — Keyboard/reduced motion | PASS | Desktop and mobile full Tab/Enter option→test→retain→review→return→original→select→undo chains completed under both motion preferences. No BODY focus or substantially offscreen focused element. Reduced-motion actions show only immediate scroll positions, no round-2 animated sequence. `T10-focus.json`, `adversarial.json`, `visible-retain-1440-reduce.png`, `visible-retain-390-reduce.png`. |
| T11 — History/restart/cancel | PASS | History retains decisions, restart removes recorded access query, reload starts fresh; cancel restores draft and focuses Preview run & results at y676.80–719.80 within a 1000px viewport. `results.json`, `T11-cancel.png`. |
| T12 — Narrow viewport/output | PASS | 390px page width with all destinations, readable report/units/limits and choices→drawing→outcome DOM/visual order. Pointer preview scrolls to drawing; separate keyboard trials retain visible option focus. `T12-report.png`, `T12-option.png`, `adversarial.json`. |

Additional regression: create an unkept north-area edit, return to Results and select South, then open the report. It correctly identifies the edit as North work area at narrow width. `unkept-area-mobile.png`, `adversarial.json`.

No assigned case is FAIL, BLOCKED or NOT RUN. Archived quantities and provenance are unchanged from the independently checked round-2 source; new exported summaries match the same values and identities.

## Bounded remaining refinements

1. Make the entry journey describe the actual evidence destination and identify Maps as a layout preview. Keep the existing concise start path.
2. Put the short passing-visits meaning beside its figure and in the standalone review/download, using the already available definition. Leave the longer explanation expandable.
3. Complete the outcome-navigation behavior: after retain, reveal the confirmation plus its next action with useful screen margin; after Return to retained comparison, preserve comparison focus/scroll after the hash-route render rather than resetting it to the generic page title. Retain immediate scrolling for reduced motion and preserve the independent retained/preview state.

These address observed minor friction; they do not imply automatic points or approval on the next round. Reassess the affected dimensions after fresh checks using the same anchors.

## To record in decisions.md

- Round 3 independently passes all assigned acceptance cases; raw/final UX score is 9.0, below the explicit >9 target.
- No new scope assumptions and no human visual-gate approval.
