# UX review — round 1

Yeony, role: independent UX designer.

**Score: 8.3/10. Does not exceed 9.0.** This is an expert inspection of the fixed clickable-prototype scope, not observed usability research or a Phase 6 human-gate approval. Actual importing, live simulation, overlays and freeform editing are not expected to work.

| Fixed dimension | /2 | Evidence and deduction |
| --- | ---: | --- |
| First-entry clarity, discoverability and navigation | 1.8 | Entry has one primary start action, three unified source choices, four persistent destinations and explicit prototype wording. Entry/setup captures make the next step clear. Maps is presented as “Explore the evidence” despite being a separate setup-plan demonstration; the label does not prepare the user for the context switch. |
| Plain language, visual hierarchy and data comprehension | 1.8 | Results lead with an actionable location, show units, distinguish sampled visits, expose uncertainty and avoid promising a benefit. However, the crucial explanation of person-minutes is initially collapsed while the value is prominent; setup still exposes internal programme “print-aux” and floor code “L02.” |
| Ease of suggested changes, feedback, reversibility and manual-route clarity | 1.8 | Two suggested choices disclose exact seating costs, highlight affected tables, provide consistent Original/Proposed views, invalidate stale comparisons and support Undo/Keep original. Manual editing is honestly bounded. “Keep option for review” gives local feedback but no visible connection to the review-sheet destination, leaving the purpose of keeping unclear. |
| Consistent state, orientation, history and recoverability | 1.4 | Hash navigation, reset and per-view selections are explicit. But the shell says “One plan, one workspace,” Maps claims selection continuity, and results/setup actually use independent geometry and selections. The review sheet prominently shows the Tuesday/75% setup draft while the recorded study is Wednesday/100%; it omits the retained option and recorded finding. |
| Keyboard usability, responsive composition and accessible control semantics | 1.5 | Native buttons, labels, focus rings, pressed states and mobile navigation are good. A fresh Chrome check confirmed that keyboard activation of “See recorded test” leaves `document.activeElement` at BODY when its initiating control disappears. Mobile CSS puts choices visually before the drawing while DOM/tab order visits drawing controls first, weakening sequence predictability. |
| **Total** | **8.3** | Fixed rubric preserved. |

## Evidence examined

Read `review-loop.md`, `README.md`, all of `walkthrough.js`, `study.js`, `walkthrough.css`, `study.css`, `verify.mjs` and `verify-study.mjs`. Inspected `entry.png`, `mobile-entry.png`, `setup.png`, `results-study.png`, `results-study-mobile.png`, `change-preview.png`, `change-tested.png`, `change-mobile.png`, plus refreshed `review-setup-source.png`, `review-setup-people.png`, `review-setup-run.png`, `review-maps.png` and `review-report.png`.

The parent reports both existing scripts passed freshly. Their assertions cover selection, value consistency, option invalidation, keyboard focus on surviving controls and width overflow; they do not cover the disappearing comparison trigger or kept-option transfer to output. I independently used local Chrome to activate a comparison with Enter and inspect focus, then keep that option and inspect the report. Focus was BODY. The report contained only draft scenario, readiness state and “Source plan + recorded study example”; no retained option or comparison appeared.

## Prioritized fixes

1. **Make the two example contexts explicit at every crossing.** In `walkthrough.js` `top()`, `sidebar()`, `maps()` and the run-preparation copy, identify setup draft versus recorded study. Remove promises that a selected result room carries into Maps or arbitrary changes when that does not happen. Maps can remain a navigation preview, but say immediately that it shows the setup example and has no recorded map for the selected study. Use a direct return to the recorded study. No live overlays or shared-state redesign is required.
2. **Complete the keep → review → output journey within the prototype.** Expose the local retained option, tested/uncompared status, exact seat loss, matching recorded scenario, cautious outcome and original-retained status in the review sheet and downloadable summary. Label the setup draft separately and secondarily. Include a route back to the retained comparison. This need not be a production report or persistent storage; it uses already available study state.
3. **Repair focus and mobile reading order.** When “See recorded test,” Undo or Keep original removes the focused control, move focus to the relevant new heading or surviving option. Arrange the mobile source/tab order to match choices → drawing → outcome, or adopt a visual arrangement consistent with the DOM. Add a regression check for keyboard completion of preview → compare → retain/revert, including an assertion that focus does not fall to BODY.
4. **Put the minimum interpretation beside the number.** Add one short persistent explanation near Combined stop time, e.g. “Everyone’s crowd-related pauses added together; not one person’s wait.” Keep the fuller example and interval explanation expandable. Translate visible setup programme and floor codes into human names. The existing warning, units, uncertainty and recommendation should remain.

These are bounded clarity and interaction corrections to the current prototype. They do not require actual imports, simulation or freeform editing. No deductions are assigned simply because those excluded capabilities are unavailable.

## To record in decisions.md

- Assumption: a local retained option can be summarized in the walkthrough output without implementing a production review report; this follows the fixed scope’s explicit inclusion of keep/undo and output.
- No human visual-gate approval inferred from this score.
