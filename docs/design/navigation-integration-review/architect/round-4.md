# Independent practicing architect review — combined final round

Yeony, role: independent skeptical architect reviewer. Phase 6 acceptance against TEST-PLAN.md v3 and the unchanged five-dimension rubric. This is expert-agent judgment, not the owner's human legibility gate.

**Final verdict: 9.2/10 raw and final. No cap applies.** All assigned cases pass within the explicitly stated fresh/carryforward coverage below. No unresolved material defect, misleading design conclusion, lost decision or blocked core task was found in the final evidence. The score is not rounded up to meet the target.

| Fixed dimension | /2 | Remaining deduction |
|---|---:|---|
| Architectural relevance | 1.8 | Useful room/floor findings and actual design alternatives. Confidence explanations are still lengthy and repetitive for a design conversation. |
| Spatial legibility | 1.9 | Verified metric scale, same A/B framing, honest source orientation and whole-floor locator. The small locator is a supporting thumbnail rather than a richly labeled floor key. |
| Evidence interpretation | 1.8 | Actual records, paired arithmetic, missing estimates, applied assumptions and planned/observed persona distinctions now agree. Dense provenance and repeated caveats still require careful reading. |
| Actionability / trade-offs | 1.8 | Exact changed objects, dimensions, modeled destinations and physical furnishing costs are traceable. Long coordinate receipts and generic option titles could be edited more tightly. |
| Review journey / takeaway | 1.9 | Choice, note, applied context and matching tested evidence survive navigation, unrelated previews and reload. Export remains information-dense, especially on a phone. |

## Independence, source and execution scope

I operated my own persistent Chrome profile (`architect/profile2`) and actual production UI at localhost:5175. No completed application state, records or simulated outcomes were injected. Read-only app/React inspection linked visible results to source geometry, records and model outputs. I changed only reviewer-owned evidence/scripts/reports. I did not read the peer review report or final score; unsolicited interim peer status was received during coordination and was not used to score this review.

Final actual run identity: **9e70ce2+dirty-8d10214a5d5c**. `round4/verdict-source-hashes.json` records SHA-256 hashes of production UI/core source. The final audit rehashed every listed source file and matched the frozen manifest. Actual run-record build identities are used, not a potentially stale browser global.

Fresh combined architectural evidence includes complete ARCH540 runs on builds `296e9d888464`, `17a36a075608` and `b1007b0bd30e`: Wednesday, 100% attendance, assigned desks, explicit 20% step-free profile share, seed 1, 43,200 s observation (07:00–19:00), 0.25 m walk grid. This is **one modeled typical level L02**, not separately simulated building floors. `actual-day.json`, `corrected-arch-data.json`, and `release-arch-data.json` contain actual data. Both replay and seed-set completion and rendered controls were awaited.

The final scripted stress case is `corridor-pinch`: 100 explicit actors, 150 s, seeds 1 and 2, actual baseline plus widened-door comparison on final build `8d10214a5d5c`. It exercises matched evidence and the complete retained-output lifecycle; it is not architectural validation of a real office. A genuine two-level `office-morning` example supplies the additional 10,800 s observation/censored-person, replay, filter and detail-edit checks.

Source-scoped carryforward is explicit:

- `296e9d888464` → `0b4b8ea0d14b`: PersonaDay, persona CSS and DetailWorkspace only. Fresh retests cover corrected focus and default room selection.
- → `17a36a075608`: simWorker replay-history restoration and PersonaEye resource cleanup only. Fresh actual End→rewind→End retest and new complete ARCH forward run cover those changes.
- → `b1007b0bd30e`: applied-confidence wording only. A fresh complete ARCH run verifies its actual café context. Its model runs and all event arrays are byte-equivalent to the earlier combined forward run.
- → final `8d10214a5d5c`: confidence and diagnosis wording only. Fresh scripted Results, comparison, report and reload verify that affected branch. The bounded-office confidence branch, core/configuration, persona traits, geometry and comparison/retention machinery are unchanged.

`verdict-audit.json` lists the exact changed files between manifests. No sim-core source changed throughout these combined captures. Historical round-2 screen/walkway comparison/stop/retry and distinct-nonoriginal-preview lifecycle evidence is carried forward only for unchanged machinery. **Its old-model performance values are not presented as current bounded-office outcomes.** Current ARCH screens/walkway previews were inspected afresh; final measured paired performance is the actual door study described below.

## Assigned acceptance cases

Evidence filenames below are in `round4/` unless another directory is named. `review.mjs` and `commands.log` preserve the actual independent browser steps.

| Case | Result | Execution and evidence |
|---|---|---|
| T03 Draft / recording | PASS | On a completed new ARCH run, set unapplied Friday/50%/2 days/100% step-free. Results, Maps, changes and report/download continue to identify applied Wednesday/100%/1 day/20%. Returning retains the draft. Actual earlier UI Apply produced the new 20% run; actual shorter applied Friday run/reload is also covered in round2. `corrected-arch-draft.txt`, `corrected-draft-maps.txt`, `corrected-arch-summary.txt`, `corrected-return-draft.json`, `applied-settings.json`. |
| T05 Bearings | PASS | Fresh actual ARCH Original/Proposed drawings at 1440×1000 and 390×844: same framing/origin, selected room in whole-floor inset, north explicitly not supplied. Desktop 12.3177663 px/m and 5 m bar 61.5888315 px; mobile 8.673456744 px/m and 10 m bar 86.7345674 px. Independent source bounds reproduce all four transforms. Earlier actual raster measurements were within 1 px; final positive/narrow cases showed no error. `corrected-scale.json`, `corrected-canvas-*.png`, `audit-corrected-arch.mjs`; raster audit in round2. |
| T06 Results | PASS | Fresh complete ARCH café: 1237.5 person-seconds / 101 distinct whole-building arrivals = 12.252475 s, with 21 person-minutes rounded and peak 25 versus 26 seats. Why/ranking basis now explicitly says whole-building arrivals, not café entrants. Applied bounded schedule replaces incompatible legacy lunch assumptions. Final fresh explicit-actor Results says 100 supplied schedules, 0–9.9 s arrivals, 0 supplied events and 150 s window; generator assumptions are bypassed, and no seated benefit is invented for zero-seat geometry. `release-cafe.txt/png`, `release-arch-data.json`, `final-scripted-results.txt`. |
| T07 Suggestions / undo | PASS | Two fresh ARCH validated previews: screen adds one physical object; walkway removes six actual pod objects. Modeled 91 desk/218 seat destinations remain unchanged, and copy expressly does not infer remaining usable physical workstations. Exact source IDs and geometry inspected; Undo returns original. Final zero-seat hold case does not fabricate a ready screen; valid door widening is separately tested. `corrected-screen-preview.txt`, `corrected-walkway-preview.txt`, final door receipt; source-ID audit carried from round2. |
| T08 Matched live comparison | PASS | Final actual two-seed baseline/door variant completed through UI; same seeds/config/build, exact changed plan hash. Independently recomputed held-room mean/CI, and checked the disappeared queue finding is not treated as zero. One-day direction-only behavior, stop/retry and test/select a second nonoriginal ARCH option are unaffected round2 executions, not rerun performance claims for the new model. `verdict-paired-data.json`, `verdict-audit.json`, `final-queue-measured.txt/png`; round2 `comparisons-data.json`, `cancel-retry.json`. |
| T09 Retain / report / download | PASS | Final UI test→keep widened door→report/download→browse unrelated unkept hold preview→report/download is byte-identical. Return to measured door→keep original→report/download→actual reload restores original decision, note, tested alternative, geometry and provenance byte-identically. Lifetime/clearing-browser-data limits are disclosed. The exact option-A→distinct-unkept-nonoriginal-option-B chain is additionally carried from round2 screen/walkway execution. `verdict-kept-door.txt`, `verdict-after-unkept-room.txt`, `verdict-original*.txt`, `verdict-reload.json`. |
| T12 Narrow output | PASS | Final complete comparison/keep/report/reload at 390×844. Document width 375 ≤ viewport 390; names, actions, outcomes and drawing sequence remain usable. Actual report screenshots and text/download are complete. ARCH scale/pair checked at both sizes. `final-queue-measured-mobile.png`, `verdict-kept-door-mobile.png`, `verdict-reloaded-mobile.png`, `verdict-reload.json`. |
| T13 Takeaway | PASS | Download alone identifies hold area, retained original versus tested door alternative, d-pinch endpoints 1→1.3 m, unchanged modeled capacity, measured held-time difference, unquantified queue status, actual observation/seeds/config/build, note and model/compliance limits. Preview cannot relabel retained area. `verdict-original-reloaded.txt` and independent `audit-verdict.mjs`. |
| T14 Actual characters / replay | PASS | Expanded chooser shows eight distinct actual people including staff and route contrasts; exact ID search and role/route/activity filters include empty and one-person results. Selected-person narrative/route/replay match actual IDs; shared deterministic appearance functions reuse identity across portrait/plan/eye, explicitly illustrative. Ordinary navigation preserves same-study person/filter. Actual short-office End10800→rewind5581→End10800 now completes at 10:00→08:33→10:00, retains INPUT focus and renders eye view without error. `persona-chooser.*`, `person-*.txt/png`, `final-filter-*.txt`, `final-person-navigation.json`, `final-person-1440.png`, `final-person-390.png`, `corrected-worker-seeks.json`. Full keyboard matrix belongs to UX, not claimed here. |
| T15 Step-free interpretation | PASS | Applied 20% via real controls and completed ARCH generated run. Full profiles retained except requested mobility share; effective no-stair setting true. Actual 25/101 flags are metadata-derived, not a promised exact 20% count or appearance inference. A smaller actual run has 0 flagged people among 5, truthfully represented. Applied/draft context, report, exclusions, scripted source preservation and ≥5% door-flow consequence are explicit. Final scripted run retains supplied flags despite share query. `source-settings.json`, `applied-settings.json`, `audit-day.mjs`, `final-small-day.json`, `final-small-summary.txt`, final scripted report. Single-floor ARCH does not independently demonstrate multi-level accessible routing; unchanged core routing/source supports that rule. No wheelchair-clearance claim. |
| T16 Actual office day | PASS | Fresh architectural records inspected for early person7, rush person0 and reception staff99/100, including real lunch and final observed frames. All 93 eligible employees satisfy planned 7.5–8 work +30–60 min lunch, unlike prior full-window shifts. UI distinguishes planned departure from last observed position, and short recording end from departure. Details below. `employee-timing.json`, `day-audit.json`, `actual-day.json`, `person-7-replay.json`, person0/7/99/100 captures, `final-small-day.json`. Mid-lunch-start edge cases are source/core-regression support, not a separate fresh UI run claimed here. |
| T17 Local plan detail | PASS | Plan & setup→Check plan→Review plan detail. High: actual table move0.25 m; Low: office programme→meeting; Mid: shared edge move0.1 m. Each changes intended geometry and Undo exactly restores source; same actual run ID across all stages. Low default-visible L00-corr→meeting stays on L00-corr after correction, then Undo. Local approved placement remains; no simulation-fidelity claim or new run on stage switch. `detail-*.json/txt`, `detail-audit.json`, `final-detail-default*.json/txt`, `final-detail-default-selection.json`. |

T01,T02,T04,T10,T11: **NOT RUN as complete assigned acceptance cases** by this reviewer. Supporting navigation/import/replay actions do not substitute for the UX owner's full cases. No assigned case remains FAIL, BLOCKED or NOT RUN within the scope above.

## Office-day evidence and limits

93 employees comprise 91 occupants and two generated reception staff; eight visitors are separately scoped. 66/93 arrivals fall in the configured 08:00–08:30 rush. The 70% value is a sampling assumption, not an exact quota. All planned work durations are 27,000–28,800 s and reserved lunches 1,800–3,600 s; arrival→planned departure is exactly work+lunch. Planned elapsed spans are 8.0346–8.9360 h. Actual first→last-observed spans are 8.0431–8.9506 h; latest employee last-observed time is 17:51:22, not 19:00.

| Actual person | Planned arrival → departure | Recorded first → last observed | Recorded lunch |
|---|---|---|---|
| 7, early occupant | 07:00:44 → 15:39:17 | 07:00:56 → 15:39:44 | ~42 min, 10:59:03–11:40:58 |
| 0, rush occupant, step-free | 08:10:16 → 16:40:03 | 08:10:36 → 16:40:43 | ~39 min |
| 99, reception staff | 08:00:41 → 16:32:23 | 08:00:44 → 16:32:57 | ~48 min |
| 100, reception staff, step-free | 08:04:08 → 16:41:22 | 08:04:13 → 16:41:39 | ~38 min; physical walk to café delays start |

Every eligible employee has a real recorded lunch event, but **not every full scheduled lunch duration was observed**. Person62 has a marked interrupted 1,984 s (~33 min) lunch versus planned 3,372.6 s (~56 min). Outside intervals can include physically simulated travel. Neither is silently converted into completed planned dwell.

The typical-floor lift recording does not confirm final exit via an ordinary outward doorway event. The UI correctly says “Last observed on the floor. A final exit is not confirmed by the recorded events.” In the short office run, person4's planned departure is after recording ends; the actual final frame remains seated at10:00 and the narrative says recording ends/departure not observed. These are honest evidence limits, not proof of a physical building exit.

## Independent numerical and integrity audit

Final queue source and variant records share config `6dbbab1438a6fd20305206d091bf2fe9ce2b96f1d820689963c9849b20f0278d`, seeds1/2 and final build. Baseline plan is `90760f79e8e8cc23eb4b36a35dbd69be7ce2567603a8434a72aaa15fcd0ec89b`; variant is `7ff6d9eb814fbf6ec9f3abe4dc2cef8fcdb62e4a062faf1e8ffc28426d877376`.

Actual hold time is 580→213.5 s in each paired seed, mean−366.5 s =−6.108333 person-minutes. Sample variance is zero, so the independently computed Student-t 95% half-width is zero, agreeing with displayed−6.1±0.0. This deterministic stress case does **not** establish model certainty, calibration or coverage of nonzero-variance outcomes.

Door queue still has **62.2 actual person-seconds** after widening. Its ranked finding disappears, and the UI says “Finding no longer flagged,” “No paired estimate,” and that this does not establish zero time lost. The export says Not quantified/No paired estimate. This distinction is essential and verified, rather than interpreting “gone” as zero.

Final audit commands all exited0: `audit-day.mjs`, `audit-detail.mjs`, `audit-corrected-arch.mjs`, `audit-release-arch.mjs`, `audit-verdict.mjs`. The corrected-ARCH audit's historical log line says confidence was pending at that capture; the later release/final audits independently close that issue. These are reviewer-owned evidence audits, not a claim to have rerun all project gates.

## Defects closed during the loop

Material failures were reported before scoring and preserved in evidence: legacy reception staff full-window schedule; café denominator/legacy applied-confidence mismatch; persona End→rewind→End history crash; default Low-detail room-selection jump; inappropriate generated-population confidence for explicit actors; unsupported seated-benefit wording. Fresh affected executions above and scoped unchanged-source evidence close them. `final-seek-error*` preserves the real failed replay, and `corrected-worker-seeks.json` its actual corrected sequence. No current browser page error occurred in the final paired/report/reload chain.

Remaining deductions are editorial/legibility refinements in the rubric table, not unreported material failures. Architectural validation remains limited to the modeled sources and assumptions inspected. This review does not certify real-world performance, accessible physical clearance or code compliance.

## To record in decisions.md

Nothing. No model assumption or human gate was approved by this review. The owner retains the Phase 6 human legibility decision.
