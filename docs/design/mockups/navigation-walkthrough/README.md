# Navigation walkthrough

Owner request, 2026-11-11: a clickable walkthrough of entry, setup and results before changing the tool. This is a standalone Phase 6 design proposal, not production implementation or human-gate approval.

Open http://127.0.0.1:8772/docs/design/mockups/navigation-walkthrough/index.html after starting `node docs/design/mockups/navigation-walkthrough/preview.mjs` from the repository. The server binds only to localhost and serves this prototype, its source fixture and existing fonts. Stop it with Ctrl+C.

## Direction and boundaries

- Desktop architectural review; operate mode. Preserve the existing white architectural workspace, Manrope headings, DM Sans controls, green-black navigation and plan-first composition from `packages/ui/DESIGN.md`.
- One entry action with unified source choices; guided Source → Check plan → People & day → Run preparation.
- Four persistent destinations: Plan & setup, Results, Maps & replay, Try a change. One Review sheet & export action.
- Entry and setup use `fixtures/plans/arch540-a-private-offices.json` as an example; Maps & replay remains a destination preview with no computed overlays or recorded playback.
- Results and Try a change use archived geometry and measured simulation output through `study.js`, `study.css` and `study.json`. Their recorded scenario is independent of the setup draft. No live simulation, import or freeform geometry editing occurs.
- Adjustment choices preview archived alternatives immediately: original, two tables/eight informal seats removed, or four tables/sixteen informal seats removed. Original/proposed views share framing; See recorded test opens the matching archived comparison. Undo and Keep original restore the original option. Keep option for review retains only local page state; reload resets it and never changes the source plan.

## Try it

Open your plan → choose PDF (loads the example, uploads nothing) → confirm the model review → edit people/day → preview run → inspect the recorded work-area ranking → Preview a change → choose an adjustment → compare Original/Proposed → See recorded test → Keep original or Keep option for review. Also try changing options after comparison, Undo change, Browser Back and restarting.

For direct results review, open the same URL with `?study=recorded#results`. Maps and setup retain their separate example selection; the recorded study has its own selected work area.

The source menu and next-action guidance are new proposals, not approved product decisions. Simulation contracts and production files remain unchanged.

Owner preference: “Suggested adjustments first, with manual editing available.” The walkthrough implements suggested choices first and describes the manual-editing path; freeform editing remains outside this prototype. This preference does not approve production implementation or the Phase 6 human gate.

On mobile, adjustment choices appear before the drawing. Pointer selection reveals the changed drawing; keyboard selection retains visible focus on the option. Comparison and keep actions move focus to their revealed outcome, including under reduced motion. Keep option for review lasts only until page reload.

Kept decisions are separate from subsequent previews. Keep original retains the tested alternative as evidence; Keep option retains that choice. Review sheet and the downloaded summary report the retained decision, exact seating change, comparison status, paired interval, source identity and limitations. Without a kept decision, both clearly describe the current unkept preview; a table-removal preview is bound to the North work area. Returning to the retained comparison restores its context. Cancellation returns to setup without claiming a run completed.

## Recorded evidence

`study.json` is a curated subset of `../seagram-circulation/results.json`, retaining the archive's build provenance, configuration hash, geometry, room measures and paired outcomes. It uses five matching seeds (1–5), Wednesday, 100% attendance and 07:00–19:00. The north work area accounts for 53% of the baseline floor's modeled crowd-related stop time.

Architectural bearings include a floor locator and metric scale tied to the archived geometry. Labels identify a single L02 typical-floor model, not three independently simulated floors; source orientation does not assert geographic north. `afterRender` sizes scale text to 12 CSS pixels across drawing zoom and layout changes. Setup/example geometry and archived-study contexts remain explicitly separate in the shell, maps, report and download.

Combined stop time is the sum of people's pauses, reported as average person-minutes per day, not an individual's wait. Passing visits are sampled through-trips, not unique people. Daily ranges describe the five runs. Both table-removal options have paired 95% stop-time intervals spanning zero: neither establishes a reliable reduction, while each loses informal seating. All options retain 91 desk places. Frequent congestion-escape events limit interpretation; the interface preserves this warning. Speed, dwell, programme activity and encounter measures are unavailable here and are not inferred.

## Verification

`node docs/design/mockups/navigation-walkthrough/verify-study.mjs` uses locally installed Chrome and checks archived table/seat/desk geometry, the 53% result, work-area selection, metric/option keyboard focus, immediate preview, Original/Proposed views, matching comparisons, comparison invalidation on option changes, keep/undo, browser history, mobile overflow and page errors. Its captures are `results-study.png`, `change-preview.png`, `change-tested.png`, `change-mobile.png` and `results-study-mobile.png`.

Final runs passed both `verify-study.mjs`, including the mobile layout correction, and the updated `verify.mjs`, which checks entry/setup integration with the archived results screen. The review-sheet summary now identifies the recorded example. The earlier detector run on `index.html` returned no findings, but covered the HTML shell rather than dynamically rendered study markup.

The builder's latest `verify-strict.mjs` run passed desktop/mobile keyboard checks under normal and reduced motion, plus source-context checks; the other regression suites passed. These checks support prototype behavior and source fidelity, not calibration or the human gate.

At the owner's request, `REVIEW-TEST-PLAN.md` v1 fixes 13 acceptance cases and `review-loop.md` fixes stricter scoring anchors. Reviewers executed their assigned cases independently; builder checks did not substitute for acceptance results. Architectural/UX scores: round 1 8.4/8.3; round 2 8.0 (capped from raw 8.5)/8.7; round 3 9.2/9.0; round 4 **9.3/9.3**, with no caps. All 13 distinct acceptance cases pass across the final independent reviews. Each reviewer reran all eight assigned cases; UX additionally checked 36 Tab/Enter actions across desktop/mobile and normal/reduced motion, and the architectural reviewer rechecked room-switch export variants, source data and scales. Reports and evidence are in `architect-round-4.md`, `ux-round-4.md` and `review-evidence/`. These scores apply only to this prototype, not to production readiness, calibration or the owner's Phase 6 visual gate.

Final outcome-navigation refinements reveal the kept receipt and its next actions together, focus the retained comparison after route rendering, and explain repeat passing visits beside the figures and in output. The entry description no longer implies that the placeholder Maps route contains this archive's recorded evidence.

Existing DESIGN.md and its sidecar were preserved. The prototype reuses existing font assets and palette; it does not claim to refresh the previously reported design metadata drift.

Final source check confirmed Manrope weights 400–800 and DM Sans weights 400–700 with `font-display: swap`, removal of rendered eyebrow labels, a two-column mobile navigation grid showing all four destinations, and focus restoration after local state updates. The verification script includes keyboard-focus assertions for the review checkbox and attendance selector; the final verification run passed these checks.

Prototype-specific departures from the incumbent system: entry/setup drawings and the sidebar use faint tinted backgrounds, while study drawing fields are white; active destinations use a filled sidebar row rather than a rust underline; selected rooms use rust outlines and selected ranking/adjustment rows use a pale green fill rather than the incumbent pink selection linkage. The entry heading uses 40–61 px (43 px on mobile), with 34/23/17 px page headings and 14 px body text. These are local walkthrough choices, not approved changes to the shared design system.
