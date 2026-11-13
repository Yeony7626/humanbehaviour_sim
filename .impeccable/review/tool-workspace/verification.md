# Tool workspace mockup verification

Scope: eight interactive mockups under `docs/design/mockups/tool-workspace/`. These checks do not certify a phase gate or a production migration. Phase 6 owner visual approval remains open.

## Independent evidence verification

The separate read-only `results_verification` session reported PASS on 30 Node checks against the actual renderers and `seagram-circulation/results.json`:

- Six heat combinations use the recorded cells and bins.
- All 89 rooms aggregate to 2734.42 m²; four low-detail washroom budgets conserve programme area and proportional bubble area.
- Mid-detail corridor dimensions and three area deltas match the geometry.
- Paired populations match, 91 desks remain, and options B/C remove 2/4 tables and 8/16 informal seats.
- Option C uses matching removal outlines and drawing extents across comparison, high-detail and report views.
- Recorded replay coordinates at 0/60/180 seconds and the 10:03:20–10:06:20 clock range match the archive.
- Prototype states, pending values and unapplied setup boundaries are explicit.
- Review notes are escaped; model limitations remain visible when optional provenance is omitted and in print.
- The archive is unchanged.

The tester changed no files and did not claim a phase gate result.

## Browser interaction checks

Passed: heat-layer selection; replay play/pause and scrub; B/C selection; illustrative progress and stop states; keeping the existing arrangement; draft setup persistence across navigation; setup review dialog and Escape; low-detail area-budget updates; mid-detail width updates; import confirmation gating and stage routing; test-brief and review-summary downloads; literal review-note rendering; provenance toggle retaining model limitations.

Examples checked: replay advances 10:04:20 to 10:04:21 and scrub to 120 seconds shows 10:05:20; C shows 26.1 person-min/day and paired +0.1 ± 3.0; a 159.7 m² washroom budget changes work area to 1294.4 m² while conserving total; a 3.2 m corridor requires 16.4 m² additional area.

## Visual and print inspection

Two bounded desktop/mobile screenshot rounds completed. Final captures cover all eight routes at 1440×1100 and 390×844, plus the catalogue and report print media. No page-level horizontal overflow occurred. Final files are in this directory as `<screen>-desktop.png` and `<screen>-mobile.png`.

Print media hides controls and retains the numerical-limit statement. After the finish review's print-type correction, the report measured 1512×791.7 pixels within the tested A3 landscape page height of 1047 pixels. Evidence and model-limit text computes to 11 px in print. The same `report-print.png` was recaptured and visually confirmed. This checks print layout; it is not a saved PDF or printer test.

The detector ran once (`detector.json`). Its small new UI text findings were addressed in one batch by raising new 9/10 px CSS text to 11 px. Remaining 11 px supporting metadata follows the incumbent density and is submitted to the finish reviewer with the actual screenshots.

## Evidence boundary

High-detail measurements belong to the archived table-removal study, not the later live partition study. Low/mid alternatives show calculated geometric trade-offs only; their movement consequences remain untested. Mockup run-state transitions do not execute simulations, and setup edits do not change the live tool or relabel archived results.
