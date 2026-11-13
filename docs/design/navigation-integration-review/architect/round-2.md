# Independent practicing architect review — production round 2

Yeony, role: independent skeptical architect reviewer. Phase 6 UI acceptance, not owner human-gate approval.

**Result: 8.9/10 raw and final. Target not met.** Same fixed dimensions and strict anchors. No lost decision, blocked core task or demonstrated false numerical conclusion occurred in this round, so the explicit maximum-8 cap is not invoked. One residual material interpretation issue prevents >9: café per-person time still conceals its whole-building denominator.

| Dimension | /2 | Remaining deduction |
|---|---:|---|
| Architectural relevance | 1.8 | Strong actionable room/floor findings; explanations and physical-cost receipts are long for an initial design discussion. |
| Spatial legibility | 1.9 | Actual metric bearings now verified on desktop/mobile and equal A/B framing. Small locator remains a supporting thumbnail, not a richly labeled floor key. |
| Evidence interpretation | 1.5 | All audited arithmetic/provenance/one-day and two-day uncertainty agrees with real data. Café denominator scope remains materially ambiguous despite the corrected held-room template. |
| Actionability / trade-offs | 1.8 | Real edits and source IDs, geometry dimensions, modeled destinations versus physical furniture now explicit. Long repeated technical receipts need editorial refinement. |
| Review journey / takeaway | 1.9 | Kept choices, notes, scenario and matching tested evidence survive actual reload; preview and room browsing do not replace a kept choice. Minor repeated wording and summary density remain. |

## Independence and scope

I did not read the UX report. The parent later sent an unsolicited peer score/status while this review was open; this judgment uses only my recorded executions and the fixed rubric. No product, test, fixture, spec or decision edits were made.

Own evidence is in `round2/`; script `review.mjs`, actual command transcript `commands.log`, source manifest `source-hashes.json`. Source hashes in that manifest were rechecked after the acceptance chain and unchanged. The persistent `profile2` was reopened because the previous tool session no longer existed. No completed stores or simulation evidence were injected. All run/apply/import/test/keep/undo/download actions used the real UI; read-only app/React/model inspection established identities and arithmetic. Read-only canvas pixel inspection measured actual painted scale bars.

Authoritative actual run records identify build **9e70ce2+dirty-a4152566da9c**. The server's older global `__BUILD_HASH__` string differed; the current virtual recording-build identity and actual baseline/option records matched each other. These records, not the older global, are the evidence identities in this report.

ARCH540 actual source and scope: one typical level L02, Wednesday100%, seed1,12h07:00–19:00,0.25m grid. Fresh complete baseline and fresh complete screen/walkway comparisons on this build. Screen comparison was deliberately stopped and retried through UI, verifying truthful cancellation and disabled Keep. Both baseline session and seed-set completion plus rendered controls were awaited.

Additional actual scenarios:

- Office-morning example: applied Friday50%,2days/seeds1,2, actual10800s07:00–10:00. Completed and reloaded with settings intact.
- Imported repository `fixtures/whatif/office-floor-furnished.json` through file picker and Confirm & analyse;2days completed. Neither ranked finding had valid ready-to-test geometry, and the UI truthfully offered none. No fabricated fallback.
- Built-in `corridor-pinch` stress example:100 scripted people,150s,2 actual seeds1,2. Real suggested screen comparison, keep, report/download at390×844. This synthetic stress source is used only for paired-interval execution; architectural spatial judgment rests on ARCH540. Both differences equal−1.5s, so the measured sampling interval is zero. This does not demonstrate model certainty.

## Acceptance results

| Case | Result | Independent evidence / checks |
|---|---|---|
| T03 Draft / recording | PASS | Friday50%2 draft left ARCH Wednesday100%seed1 evidence unchanged through Results,Maps,changes,report/download. Readable applied scenario is now visible. Genuine shorter-scenario Apply updated resolved config and completed records; reload retained Friday50%2 and07:00–10:00, not the preset19:00 end. `draft-*.txt`, `applied-friday.json`, `applied-friday-reload.txt`. |
| T05 Bearings | PASS | Original/proposed at1440×1000 and390×844; selected NE open plan correctly located in full-floor inset, source orientation explicitly says north not supplied. Independent source bounds give12.3177663px/m desktop and8.673456744px/m mobile.5m bar61.5888315px desktop;10m bar86.7345674px mobile. Actual raster bar lengths differ <1px; identical A/B transform and origin at each size. Visible scale/locator text readable. Typical-floor scope retained. `scale-audit.json`, `canvas-*.png`, `audit-bearings.mjs`. |
| T06 Results | FAIL | Rankings, person-time conversions, unknown-versus-zero, actual day counts and provenance match real records. Held-room denominator now explicitly says distinct arrivals in whole modeled building. **Café remains ambiguous:** Coffee Bar says13s per person,92people, and merely “÷ people who arrived,” all directly under room-specific text. Actual1206.5s/92 uses all building arrivals, not café entrants. `cafe-denominator.txt`; source `derive.ts` café branch near510–514. |
| T07 Suggest / undo | PASS | Two ARCH validated options inspected against exact source edit IDs. Screen adds3.2m segment1.5m high. Walkway removes six actual pod objects while retaining model destinations; now explicitly says this does not prove usable desks remain. Original source unchanged, Undo returns original. No unsupported fallback on furnished smaller source. `screen-preview.txt`, `walkway-preview.txt`, `baseline-data.json`, `walkway-preview-mobile.png`. |
| T08 Matched live comparison | PASS | Fresh actual screen and walkway comparisons; switched unkept preview after result; matching seed/config/build/exact plan identities verified. Stop/retry truthful; stopped option could not be kept. ARCH one-day no invented interval. Additional actual two-day stress comparison computed from real per-seed results:580→578.5s each seed; mean−1.5s,CI0. Display−0.0±0.0person-min is correctly rounded but deserves finer tiny-change presentation. `comparisons-data.json`, `two-day-data.json`, `two-day-audit.json`, `cancel-retry.json`, `walkway-measured.txt`. |
| T09 Retain / report / download | PASS | Keep screen→report/download→unkept walkway→report/download remains byte-identical; café browsing cannot relabel original retained area. Then actual walkway test/keep/report/download→keep original/report/download. Actual reload restores original decision, exact tested alternative, note, scenario and evidence. Browser lifetime/clearing-data limits visible. Exact geometry and physical cost appear in outputs. `*-summary.txt`, `room-switch.txt`, `reload-original.json`, `reloaded-original-mobile.png`. |
| T12 Narrow output | PASS | Complete preview/test/keep/report at390×844 for fresh ARCH walkway and two-day stress run. Document375px within390px viewport, choices→drawing→outcome order intact. Scale and locator readable; compact test icon fixes prior oversized control. Report/summary retain whole area names and output. `walkway-testing-mobile.png`, `walkway-kept-report-mobile.png`, `two-day-report-mobile.png`. |
| T13 Takeaway | PASS | Download alone now identifies area, retained choice, exact changed objects/dimensions/source XY, physical-cost caveat, actual outcome and uncertainty, applied weekday/attendance/preset/desk policy, observation duration/grid/day count/seeds,plan/config/build/run identity and model/compliance limits. Original decision explicitly preserves alternative as evidence rather than chosen design. `screen-kept-summary.txt`, `walkway-kept-summary.txt`, `original-kept-summary.txt`. |

Unassigned T01,T02,T04,T10,T11: NOT RUN as complete acceptance cases. Particular import, navigation and reload actions above support assigned cases; they are not a claim to full UX coverage.

## Evidence verification

All three reviewer-owned checks exited0:

- `audit-bearings.mjs`: source-coordinate transform, actual raster bar, original/proposed equivalence, byte-identical retained download after unkept preview.
- `audit-records.mjs`: actual record identity, independently computed ARCH difference, six exact removed IDs in takeaway, actual applied scenario.
- `audit-two-day.mjs`: actual paired records by seed; independent two-sample mean, sample variance and Student-t interval. Using t(df1,.975)=tan(.475π), observed zero sample variance givesCI0, matching actual UI. This special deterministic stress case is disclosed; no unobserved nonzero-variance interval is claimed.

ARCH measured values:1380.5→1380.5s for screen;1380.5→420s for walkway; delta−16.008333person-min/day. Baseline desk destinations91 and seats218 unchanged in both edits, physical obstacles71→72/65. Source-ID receipts accurately describe those actual edits.

## Residuals / follow-up

1. **Material:** apply the same explicit whole-building arrival denominator to both café summary branches and their basis text. Do not alter the metric. Current13s-per-person wording in a room-specific finding can be mistaken for a café visitor's wait. Reproduce by Results→Coffee Bar on ARCH540; see `cafe-denominator.txt`.
2. **Minor presentation:** stress comparison prints “−0.0±0.0” with “smaller” for a true−1.5s total difference. The result is arithmetically correct and no robust benefit is claimed, but show smaller-than0.1 or extra precision for tiny differences.
3. **Observed, not isolated:** two page-error messages `Cannot read properties of undefined (reading 'toPrecision')` occurred during source/viewport changes. Final visible drawings and workflows stayed usable. Source `studyScaleBar` has no guard for zero/negative available width; investigate transient zero-width canvases. This is reported as a robustness concern, not an invented blocked-core failure.
4. The owner subsequently requested an office-workday model correction. No judgment here validates that forthcoming change. Fresh records and relevant acceptance retests are required after it lands; old record identities must remain distinguishable.

## To record in decisions.md

- Nothing. No human gate or new model assumption is approved. Synthetic stress-source scope and limited nonzero-variance coverage are disclosed above.
