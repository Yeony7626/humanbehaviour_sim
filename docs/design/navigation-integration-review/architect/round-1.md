# Independent practicing architect review — production round 1

Yeony, role: independent skeptical architect reviewer. 2026-11-11. This is Phase 6 UI acceptance evidence, not the owner's human gate.

## Result

**7.9/10 raw; 7.9/10 final. Target not met.** The misleading physical-capacity implication invokes the maximum-8 rule; the raw result is already below that cap. Unresolved material spatial and takeaway issues independently prevent >9.

| Fixed dimension | /2 | Deduction |
|---|---:|---|
| Architectural relevance | 1.8 | Useful ranked circulation findings and genuine alternatives; concrete built-space consequences are harder to assess than the modeled numbers. |
| Spatial legibility | 1.5 | Clear changed-geometry marks and matching views, but no metric scale, honest orientation cue or persistent focused-area locator. |
| Evidence interpretation | 1.5 | Numeric checks pass and one-day uncertainty is honest; actual weekday/attendance are absent from the takeaway, and a building-wide denominator reads as room-specific. |
| Actionability / trade-offs | 1.4 | Real validated options and reversible retention work; removing six furniture objects still promises “91 desks retained,” without explaining model destinations versus physical workstations. |
| Review journey / takeaway | 1.7 | Kept decision and notes survive ordinary navigation, alternate previews and room browsing. Download cannot independently identify the exact edit/scenario; choice lifetime is unstated. |

I did not read the other reviewer's scores or report. Product code, tests, fixtures, spec and decisions were not edited. Files in this reviewer directory are the only changes made.

## Execution and scope

Installed Chrome, Playwright, persistent reviewer profile `profile2`; actual app at `http://127.0.0.1:5175`. Desktop 1440×1000, narrow 390×844. Commands and own helper are `commands.log`, `review.mjs`; browser remains alive for retesting. Initial attempt without interactive stdin created a redundant session; it was identified and terminated before comparisons. The separate server helper was unused. No completed state, store, model or evidence was injected. Read-only inspection used the app's console objects and React props; UI controls launched every run/choice/download. Pure derivation imports only read the actual model to trace preview edits.

Architectural source: repository ARCH540 private-office plan, corresponding to source `Floors-2-4-Test-Fits.pdf`; one modeled level `L02`, named Floors 2–4 typical, 89 rooms, 91 desk destinations, 218 seat destinations, 71 baseline obstacles. This is one typical-floor simulation, not three separately simulated floors.

Actual baseline: Wednesday, 100% attendance, seed 1, 07:00–19:00, 0.25 m grid. Plan hash `d1178df31fbecd34049f0b9ddc6f4e30179013eb04dd25e64cc1dcbc184ca738`. Run build `9e70ce2+dirty-cd5c77acd8f1`. Read-only source manifest: `round1-source-hashes.json`; exact run identities/config and base geometry: `baseline-data.json`.

Two actual full-day comparisons completed sequentially on ARCH540, including rendered completion and enabled Keep controls. Baseline plus both option models/records are preserved in `comparisons-data.json`. Scenario application was also exercised on the legitimate shorter `office-morning` example, Friday/50%/2 days, seeds 1 and 2, actual duration 10800 s. Exact applied records are `applied-friday-data.json`. This smaller scenario had no ready-to-test first-finding geometry; it truthfully offered no fallback. No multi-day paired comparison was executed; interval arithmetic is therefore not claimed as live-verified in this round. Both available ARCH comparisons were deliberately one day and displayed no invented interval.

## Assigned acceptance cases

| Case | Result | Independent execution and evidence |
|---|---|---|
| T03 Draft / recording | FAIL | Changed ARCH settings to Friday/50%/2 without applying; navigated Results→Maps→changes→report/download, returned and confirmed draft still Friday/50%/2 while actual model remained Wednesday/100%/seed1. Separate real shorter-scenario Apply completed Friday/50%/seeds1,2. State separation passes. However outputs do not identify readable applied weekday/attendance; a recipient only gets a config hash. `draft-*.txt`, `applied-friday-data.json`, `applied-friday-results.png`, `screen-kept-summary.txt`. |
| T05 Bearings | FAIL | Viewed selected north-east open plan and whole floor, original/proposed, desktop/mobile. Same source bounds and transform frame both drawings; selection/edit marks distinguish proposed geometry. No metric scale on any StudyCanvas, no orientation disclosure, no persistent locator. Typical-floor label is honest. `screen-original-desktop.png`, `screen-preview-desktop.png`, `walkway-mobile-detail.png`, `walkway-mobile-fullplan.png`; `StudyCanvas.tsx:12` turns scaleBar off with no replacement. |
| T06 Results | FAIL | Independently recomputed held time1380.5/60=23.0083 person-min and1380.5/92=15.0054s. Rankings23.0,20.1,5.6,2.9 then unquantified agree with records. Combined person-time definition and “Not quantified” behavior pass. Building-wide arrived_distinct92 is described as “each person who comes in” directly under a room finding, liable to be read as room arrivals. Readable applied scenario missing. `completed-results.txt`, `results-provenance.txt`, `baseline-data.json`, `numerical-audit.json`. |
| T07 Suggest / undo | FAIL | Screen and walkway are two genuinely distinct validated options. Inspected both exact edit lists and source objects. Undo returned selected original; original source remains unchanged. Screen adds a3.2m-long,1.5m-high segment. Walkway removes six pod furniture obstacles; model desk/seat destinations and capacity remain unchanged. Text says “91 desks retained” without identifying the physical furniture removal or need to revalidate usable workstations. Misleading space-cost conclusion. No synthetic fallback on smaller source. `baseline-data.json`, `walkway-preview-desktop.png`, `walkway-mobile-detail.png`, command log. |
| T08 Matched live comparison | PASS in one-day scope | Actually tested screen, switched preview, then tested walkway. Both full real runs complete with matching seed, actual hashed config, build and exact option plan. Read-only independent arithmetic agrees with rendered and exported23.0→23.0 (+0.0) and23.0→7.0 (−16.0) person-min/day. Unknown room-capacity time remains unquantified. Walkway exposes added west-WC finding. Different preview did not inherit screen outcome; second Test correctly waited for first active run. Multi-day paired UI/CI remains NOT RUN, not a pass. `audit.mjs`, `numerical-audit.json`, `screen-measured.txt`, `walkway-measured.txt`, `comparisons-data.json`. |
| T09 Retain / report / download | FAIL | Full chain passes state correctness: keep screen→report/download→preview unkept walkway→report/download→browse café→report→test/keep walkway→report/download→keep original→report/download. Original preserves tested alternative as evidence and explicitly says it is not chosen. Unkept-preview summary is byte-identical to screen-kept summary. Review note survives. Failure is takeaway completeness and absent scope/lifetime disclosure: precise edit and readable scenario missing; no explicit browser-session lifetime statement. All `*-summary.txt`, `room-switch-decision.txt`, report screenshots. Reload behavior was not independently exercised here and is not claimed. |
| T12 Narrow output | FAIL |390×844 full preview→live second comparison→keep→report/download→original sequence executed. No page horizontal overflow (document375px within390px viewport). DOM/visual sequence choices→drawing→outcome works. Missing metric scale/locator persists. Large play SVG overwhelms test button before running; spatial marks and report text otherwise remain readable. `screen-mobile.png`, `screen-kept-mobile.png`, `walkway-kept-report-mobile.png`, `original-kept-report-mobile.png`. |
| T13 Takeaway | FAIL | Download alone identifies project/area, chosen design, direction-only measured outcome, source/plan/config/build/seed/run IDs and model limitations. It does not state Wednesday/100%/07:00–19:00/grid or exact screen length/location/object identity; walkway summary does not say six furniture objects removed. Report has obstacle total but no precise edit receipt. No calibration/compliance claim made. `screen-kept-summary.txt`, `walkway-kept-summary.txt`, `original-kept-summary.txt`. |

Unassigned T01,T02,T04,T10,T11: NOT RUN as full acceptance cases by this reviewer. Ordinary navigation and maps were used only to support assigned checks. No claim to keyboard-only, reduced-motion or reload acceptance.

## Reproducible correction requests

1. **Metric bearings:** open ARCH540→Try a change→first finding→screen; inspect focused and whole-floor drawings at1440 and390. Add readable metric scale derived from the actual transform, source-orientation disclosure without inventing north, and a full-floor locator for the selected area. Verify scale numerically at both sizes and equal original/proposed framing; include report drawings.
2. **Physical versus modeled cost:** choose clear walkway. Six rust dashed desk-pod footprints disappear while receipt says91 desks retained. Distinguish retained simulation destinations/capacity from drawn furniture removal; explicitly require review of physical workstations after the edit. Display the actual changed objects and dimensions, preserve core/template semantics.
3. **Applied scenario / exact receipt:** with Friday50%2 draft over Wednesday100%1 evidence, keep and download. The file should plainly identify actual applied settings and coverage, exact edit/area, drawing-versus-evidence distinction and one-day/model limits. Config hashes are useful traceability but not a readable scenario. For shorter runs use actual duration, not the preset scenario end time.
4. **Room denominator:** first finding says15s for each person who comes in. The92 denominator is distinct people arriving in the whole modeled building that day, not room visits or unique room entrants. Make that scope explicit without changing the approved metric.
5. **Shared comparison styling:** the unscoped play SVG creates a huge button in SuggestedChanges; reuse the controlled button/icon dimensions used in Results. `screen-preview-desktop.png`.
6. **Decision lifetime:** explicitly say how long a kept choice and note last, and what happens on reload/settings/source change. This review confirms ordinary navigation persistence only.

## Numerical checks

`node docs/design/navigation-integration-review/architect/audit.mjs` exited0. It reads the saved actual models, verifies config/seed/build/plan matching, independently computes the displayed person-minutes and difference, and verifies byte-identical kept summary after an unkept preview. This is evidence arithmetic, not a substitute for the live UI chain.

Screen:1380.5→1380.5 seconds; no measured change. Walkway:1380.5→420 seconds;−960.5s=−16.00833 person-min/day. Both n=1; neither supports a95% interval or a robust performance claim. Walkway obstacle count71→65; desk destinations91→91; screen71→72. These last counts explain why the physical-capacity wording matters.

## To record in decisions.md

- Nothing. Scope assumptions are disclosed above; no project decision or human gate is approved by this expert review.
