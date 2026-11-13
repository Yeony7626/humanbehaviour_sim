# Prototype acceptance test plan — v1

Owner requested this plan before the stricter architectural/UX rescoring. Date: 2026-11-11. Applies from round 2 onward. Keep this plan and the review-loop.md rubric fixed while resolving failures; do not delete or weaken a case to reach a score.

## Test target and boundaries

Local artifact: docs/design/mockups/navigation-walkthrough. Start at http://127.0.0.1:8772/docs/design/mockups/navigation-walkthrough/index.html in a fresh browser context. Direct recorded entry: same URL with ?study=recorded#results.

Scope: clickable entry/setup, fixed recorded results, suggested table-removal previews, comparisons, retained decisions and local review/download. Maps and unrestricted manual editing are explicitly bounded previews, not live features. No production import, new simulation, calibration or freeform editing is required or may be claimed. The five behavioral goals remain the product goals; unavailable evidence must be distinguished from zero results.

Environment: desktop 1440×1000; narrow 390×844; Chrome with keyboard. Use actual browser interactions and output files. Screenshots supplement behavior checks, not replace them. Use source/fixture inspection for geometry/statistical assertions. Archive truth is ../seagram-circulation/results.json; geometry metadata is repository file docs/design/studies/seagram-circulation/baseline.plan.json.

## Roles and evidence

- UX reviewer owns cases T01–T04 and T10–T12; independently also runs retained-decision case T09.
- Architectural reviewer owns T05–T09 and T13; independently also checks T03's scenario claim and T12's drawing presentation.
- Both may add adversarial observations. New reproducible defects are assessed under the same rubric; stylistic preference alone is not a failure.
- Each records PASS / FAIL / BLOCKED / NOT RUN for every owned case. BLOCKED and NOT RUN are not passes. Record steps, observed result and an evidence path or exact output. No silent exception or inferred pass from the builder's report.
- Builder regression scripts verify.mjs, verify-study.mjs and verify-review.mjs are supporting evidence. Reviewers must independently execute assigned acceptance cases; they may use their own read-only Playwright scripts. Reviewers change no product/prototype implementation or test expectations.
- Store reviewer-owned evidence and case results with the reviewer’s round report. Fresh contexts avoid stale local state. Any changed implementation requires rerunning affected cases before rescoring.

## Acceptance cases

### T01 — First entry and source choice (UX)
1. Open the entry URL in a fresh context, without the recorded query.
2. Identify the primary next action and choose it; select PDF, then separately inspect Rhino/Revit and JSON routes.
3. Try the included-example route.

Expected: one clear starting action; source choices lead to an explicitly labelled example review. No upload or connection is falsely reported. Four task destinations and the route back to start are discoverable. The next setup action is visible without guessing which navigation system to use.

### T02 — Review prerequisite and understandable setup (UX)
1. Open the setup example and attempt to proceed before confirming review.
2. Inspect a pantry and another room, then confirm and advance by keyboard.

Expected: the confirmation prerequisite is enforced at the run boundary; source counts are not presented as new validation. Room programme and floor names are understandable, not unexplained internal codes. Selection and focus remain legible; the selected geometry is not obscured by a browser focus ring.

### T03 — Draft differs from recorded scenario (both)
1. Set Friday, 50% attendance and one day in the draft; open results through the preview flow.
2. Visit Results, Try a change, Review sheet, Maps and setup again.
3. Inspect a downloaded review summary if a recorded decision exists.

Expected: recorded evidence remains Wednesday, 100% attendance, 07:00–19:00 and seeds 1–5. Nothing claims a new run applied the Friday draft. Shell, report and download distinguish the two contexts. Draft settings remain available on return. Original evidence values do not change with the draft.

### T04 — Maps and manual boundaries (UX)
1. Select a recorded work area, then open Maps.
2. Inspect the different map choices and return to recorded results.
3. Open the manual-editing route from Try a change.

Expected: Maps immediately identifies its separate setup-example context and absence of recorded overlays. It does not promise transferred selection it lacks. Returning preserves the recorded selection. Suggestions are the primary route; manual editing is findable and explicitly bounded as outside this prototype. No dummy control claims to have edited or simulated geometry.

### T05 — Architectural bearings (architect)
1. Inspect each recorded work area focused and in whole-floor view.
2. Inspect Original/Proposed for each suggested adjustment.
3. Check scale length against source geometry and drawing transform, floor metadata against the archived baseline.

Expected: selected area can be located on the floor; metric scale matches actual geometry. The single L02 typical-floor model is not described as three independently simulated floors. Source orientation is disclosed without invented geographic north. Original/proposed share framing and scale. Left-aisle wording matches the visible changed tables. Selection remains distinct from a data heatmap.

### T06 — Results and statistical meaning (architect)
1. Compare shown stop time, passing visits, ranking and daily ranges against the archive for all four work areas.
2. Recompute north/floor share (26.001666… / 48.828333… ≈ 53%).
3. Inspect visible explanations and available-measures coverage.

Expected: values and ordering match the selected metric/area; stops are combined person-minutes, not one person's wait; passing visits are not unique people. Minimum meaning appears beside the numbers. The four-area ranking is not misrepresented as all floor rooms. Unavailable speed/dwell/programme/encounter evidence is not fabricated or called zero. Scenario, archive identity and model limitations are accessible.

### T07 — Exact suggested change and reversal (architect)
1. Choose the one-aisle option; toggle Original/Proposed; undo.
2. Choose both aisles; toggle; return to original.
3. Verify geometry against all three archive cases.

Expected: one click previews exactly two tables/eight informal seats or four tables/sixteen informal seats removed. All 91 desks remain; rooms/walls are unchanged. Removal marks correspond to source IDs and locations. Original geometry remains intact. No performance improvement is claimed before examining a matching test.

### T08 — Matching comparison and uncertainty (architect)
1. Open the recorded comparison for each option.
2. Switch options after viewing a result, then inspect the next comparison.
3. Verify paired differences/intervals against archive values.

Expected: baseline north stops 26.0; one-aisle 27.2; both-aisle 26.1 person-min/day. Paired change intervals span zero in both cases. The conclusion is no reliable reduction within these runs, not proof of equivalence or calibrated real-world performance. Changing the preview does not display the previous option's results as current. Day-to-day uncertainty excludes model error; the escape-rule caveat remains.

### T09 — Retain, change preview, report and download (both)
1. Test and keep the one-aisle option. Open Review sheet and download its summary.
2. Return, preview both aisles WITHOUT keeping it, then open the report again.
3. Test both aisles and keep the original. Reopen and download the report.
4. Return through the retained-comparison route.

Expected: the retained decision survives navigation and is separate from an unkept preview. Report and download describe the actual retained decision, correct recorded scenario, exact seats/desks, matching measured values/interval, cautious conclusion, source build/configuration/seeds and limitations. A later unkept preview cannot overwrite it. Keeping the original reports that decision while preserving relevant tested evidence. Retained return opens the correct comparison. Local-page lifetime is disclosed; no production file is changed.

### T10 — Keyboard-only action chain (UX)
1. Use keyboard to select a suggested option, open its test, keep it, open review, return, keep original, select again and undo.
2. Check focus after each rerender, especially when the initiating control disappears.
3. Repeat relevant actions with reduced motion enabled.

Expected: controls are named, reachable and operable; visible focus follows the outcome logically, never falls to BODY or disappears. No keyboard trap. Native Tab order follows the visual task sequence. Results/status changes are perceivable; reduced motion avoids unnecessary animated navigation.

### T11 — History, restart and state recovery (UX)
1. Navigate results → change → report → back, using browser Back/Forward as well as UI routes.
2. Restart from a direct recorded-study URL, then reload.
3. If the preview transition has a cancel control, cancel and return to setup.

Expected: history labels/routes match the displayed destination; navigation does not silently apply edits. Restart clears local decisions and does not secretly reactivate recorded access via a stale query parameter. Reload loss is honestly disclosed. Cancellation preserves the draft and does not present completed new evidence.

### T12 — Narrow viewport and readable output (both)
1. At 390×844, repeat selection → preview → comparison → keep → review.
2. Inspect names, units, warning, original/proposed, seat cost and final action.
3. Compare DOM/keyboard order with visual order.

Expected: all four destination names remain discoverable. No page-level horizontal overflow, clipped critical text or hidden action. Choices precede drawing and outcome in both DOM and visual sequence; selection brings the changed drawing within reach. Table, retained decision and report remain readable. Architect verifies the room/scale/locator can still be interpreted.

### T13 — Design-review take-away (architect)
1. Starting from the report and its download alone, identify the plan area, decision, exact edit, cost, tested outcome and evidential limit.
2. Trace the data to its archive/build/configuration identity.

Expected: an architectural colleague could understand what was considered, why the original or alternative was retained, and what remains uncertain without reconstructing the chat. The report does not imply compliance, calibration or a live production edit. Any untested proposal is explicitly untested.

## Completion and scoring gate

All owned cases must be executed. Any FAIL, BLOCKED or NOT RUN must be explained; unresolved material cases prevent >9. Apply the stricter caps in review-loop.md. Passing is necessary but not sufficient: score each fixed rubric dimension based on observed quality, identify remaining minor deductions and what separates it from 10. Both independent totals must exceed 9.0; do not average or round up 9.0. Record the plan version and artifact revision/evidence date with each score.
