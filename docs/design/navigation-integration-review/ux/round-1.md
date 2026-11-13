# Independent picky UX review — integrated main tool, round 1

Yeony — role: independent senior UX reviewer. 2026-11-11. Target: http://127.0.0.1:5175. This is an expert-agent judgment of the actual integrated application, not the previous prototype, a human study, a phase gate, or human legibility approval. No architect score or detector report was read.

## Result

**8.0/10 capped; raw 8.2/10. Target not met.** Lost retained decision on reload activates the fixed 8-point ceiling. Three material issues remain. Product files were not edited.

| Fixed dimension | /2 | Basis |
|---|---:|---|
| Entry/navigation | 1.9 | Clear own-plan start, distinct sources, explicit import review and coherent four-part navigation. Source recovery works. Minor repeated contextual framing. |
| Language/data hierarchy | 1.6 | Good person-minute and modeled-stop explanations, truthful one-day direction limits. Report omits readable applied weekday/attendance; opaque config hashes are not enough. Results and manual editor remain dense. |
| Change ease/reversibility/manual route | 1.8 | Real geometry edits, export and undo work. Two validated suggestions were actually tested and retained. Unkept preview did not alter the saved choice. Manual route carries substantial explanatory load. |
| State/history/recovery | 1.3 | Draft settings, maps, selections and notes survive normal navigation. Reload silently loses decision, note and applied scenario and starts different evidence. This is substantially below strong recovery. |
| Keyboard/responsive/semantics | 1.6 | Tab/Enter executes real comparisons and retention; focus transfers to a meaningful section and status is announced; reduced motion disables animations. Oversized SVG makes the primary comparison action a 300px block on desktop and mobile. |

## Independent execution scope

Chrome channel via @playwright/test, separate persistent profile in ux/profile. Desktop 1440×1000; narrow 390×844. Normal mobile and reduced-motion desktop keyboard paths. A repository prepared JSON was imported through the actual file input: fixtures/whatif/office-floor-furnished.json. Its real default five-day office study finished. Friday / 50% / one-day values were changed as a draft and checked against the unchanged five-day evidence, then applied to ARCH540 A through the actual setup controls. Both session and seed-set phases finished before suggestions were used.

ARCH540 exact completed scope: 07:00–19:00, one seed (1), Friday, 50% attendance; no confidence interval claimed. Actual applied config and baseline record are in arch540-friday-half-run.json. Both 1.5m screen and clear-walkway suggestions completed actual comparison runs. No fake completed state or store injection was used. The screen comparison changed the selected finding from 13.0 to 14.0 person-min/day, +1.0, explicitly one-day direction only.

The browser had one host OutOfMemoryException while starting PowerShell; review recovered through its still-live Chrome driver. This host event is not scored as a product defect. Locator timeouts caused by exact case/accessible names were corrected and are not product defects.

## Cases

| Case | Status | Actual steps and evidence |
|---|---|---|
| T01 Entry/source | PASS | Fresh landing → Open your plan → distinct PDF / Rhino-Revit / prepared JSON choices. Connector explicitly requires starting its connector in external software and pasting a link. Prepared JSON imported into explicit source-geometry/detail review. 01-entry.png, 03-import-review.png; ready.txt; steps 28–31 for independent intake recovery. |
| T02 Review/setup | PASS | Confirm & analyse required before replacing the study. Review showed 15 spaces,14 doors,11 desk places; source outlines, programme schedule and floors visible. Draft/apply distinction explicit. Malformed JSON rejected with11 reasons and unchanged-open-plan message; PDF intake canceled back to source chooser. Steps23–31. |
| T03 Draft/recording | FAIL | Friday/50%/1-day draft survived navigation while existing evidence remained5 days, and applying changed the actual config correctly. However report/download does not state the applied weekday or attendance; reload drops both. 04-draft-results.png, arch540-friday-half-run.json, kept-screens-summary.txt, step51.json. |
| T04 Maps/manual | PASS | Movement/stops/replay actual recorded data rendered; Play/Pause worked. Selected Level1/Workstations/stops survived Results→browser Back. Added actual Ground wall segment[1,1]→[2,1], exported validated plan (8→9 obstacles), undo returned zero edits. Clear source/variant distinction and rerun-needed state. 06-manual-edit.png, manual-edited-plan.json, steps11–23. |
| T09 Retain/report/download | FAIL | Tested screens→kept→report/download; previewed unkept walkway→report/download stayed byte-identical. Chose original→download correctly changed decision. Then actually tested/kept walkway→download. Review note survived navigation. Reload silently lost choice and note; readable scenario missing. kept-screens-summary.txt, unkept-walkway-summary.txt, retained-original-summary.txt, kept-walkway-summary.txt, before-reload.txt, step51.json. |
| T10 Keyboard | BLOCKED (remaining undo repetition) | Tab/Enter mobile-normal screen selection→real test→keep→review/download→return→unkept alternative→original succeeded. Desktop reduced-motion walkway selection→real test→keep→review/download succeeded. Disappearing Test transfers focus to comparison SECTION; statuses exposed. 172+ focus transitions captured; no active animations under reduce. Final keyboard-only preview-undo repetition and full cross-product of both motion modes on both widths remain NOT RUN after reload invalidated context; do not infer a pass for those. keyboard-trace.json; steps36–51. |
| T11 Recovery | FAIL | Results/maps and report Back/Forward match route and preserve active selections. Source cancel works. Actual reload on report route loses retained result/note and resets applied scenario; automatically starts default baseline. This is not disclosed. before-reload.txt,15-after-reload-loss.png,step51.json. |
| T12 Narrow output | FAIL | Complete actual preview/test/keep/report/download performed390×844. No page overflow; names and actions wrap. Giant comparison play SVG destroys action hierarchy and adds approximately a viewport before the decision controls. 11-mobile-preview.png,12-mobile-kept-report.png; desktop SVG measurement step47.json. |

## Material defects to correct

### UX-1 — oversized comparison icon (P1, hierarchy/responsive)
At390×844 choose a validated suggestion: Test original vs option becomes a large play-icon card. Also reproduced desktop1440×1000: button292.5×308.7px, innerSVG266.5×266.5px. This is a primary action, not a media player. It pushes decision controls down and competes with the plan drawing. Explicitly constrain the icon and integrate the button styling. Screenshot11-mobile-preview.png and step47.json.

### UX-2 — exported scenario is not readable (P1, evidence interpretation)
Actual config records occupancy_fraction0.5 and weekday fri. Report and downloaded summary say only one simulated day/same people and config hashes. My manually authored Friday note is separate from measured findings and cannot substitute automatically labeled scenario. Include actual applied weekday, attendance and day/seed context in report/download, retaining it independently of unapplied drafts. Compare arch540-friday-half-run.json with kept-screens-summary.txt.

### UX-3 — retained decision, note and scenario disappear on reload (P1, fixed cap8)
Reproduction: apply ARCH540 A Friday50%1day; await both actual completions; select clear walkway; run actual comparison; Keep tested option; Review sheet; add/reuse note; download; browser reload at ?panel=change&scene=arch540-a&detail=mid&seeds=1&change=move&workspace=report. Before: retained walkway and note. After: No decision kept yet, No review note added, new default-scenario run starts. window.__session.config no longer has scenario. The prior UI says the choice remains attached to this plan and scenario, without lifetime disclosure. Evidence step51.json (contains before/after/config),before-reload.txt,kept-walkway-summary.txt,15-after-reload-loss.png. Preserve applied scenario on restoration. Preserve review state where safe or clearly disclose its bounded lifetime before work is lost, consistently with acceptance plan; an opaque hash and silent default rerun are not recovery.

## Design judgment before detector output

Specificity is strong: the plan is the subject, architectural room names and evidence units are concrete, and warm restrained colors avoid generic dashboard decoration. Entry has clear hierarchy. The results surface becomes a long technical reading task; measured fact, interpretation and action remain distinguishable but demand more reading than the entry suggests. The manual editor exposes many controls and research notation together; it is discoverable and functional, but not exceptional clarity. Mobile preserves semantic order (choices, drawing, outcome), yet the oversized action SVG is a material composition failure. This assessment is independent of any detector finding.

## Evidence and limits

round1-manifest.json records source hashes. driver.cjs and numbered step JSON preserve independently issued commands/results; screenshots and downloads are local artifacts. Profile remains available for the next round. Initial steps1–10 predate per-step archival; their retained screenshots and ready.txt are listed above. Existing builder scripts and previous prototype scores were not used as acceptance evidence. Missing execution is not a pass. Resolve defects and rerun affected paths, including the explicitly incomplete keyboard repetitions, before rescoring.

## To record in decisions.md

- nothing. This review records no phase completion, source-of-truth change or human approval.
