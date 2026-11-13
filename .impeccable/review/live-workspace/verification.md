# Main workspace migration verification

Scope: Phase 6 UI extension. Approved mockups applied to Maps, detail studies, setup, import confirmation and review export. No simulation-core changes by this task. Existing and concurrent changes preserved.

## Independent functional review

Read-only agent `live_verification`: 64/64 tests across eight workspace/intake/results/comparison files; UI typecheck passed at that review. Core lint/determinism 6/6 and Node scrub/continue replay 1/1 passed. After the finish-review fixes, all nine focused files (including canonical missing-estimate regressions) passed: 69/69 tests. This is not full Phase 6 gate certification.

Verified fixes include stopped-comparison retry with fresh workers; configuration and ordered-seed guards for partner evidence; import corrections retained on Back; exact headless execution configuration accepted without ignoring attendance, duration or grid changes. Evidence tests include an actual completed createSim record.

## Browser evidence

- Main tool at localhost:5173, actual Seagram A plan, seed 1. Existing saved five-screen proposal preserved. Not the archived table-removal mockup study.
- Imported the real arch540-a-private-offices.json fixture: suggested high detail; zero worker instances before confirmation; two after confirmation. Back retained the mounted intake DOM. Confirm routed into the selected detail view.
- Attendance draft changed 100% to 75% while resolved current-run attendance remained 100%; reverted afterward. Run config helper tests verify application to the next replay and seed set.
- All stage buttons retained the same RunSession object. Development hot refresh during concurrent source edits caused an apparent restart, not stage navigation.
- Real variant comparison ran through progress to done using the same seed. Report showed the measured room consequences: north open-plan 23.0 to 23.0 person-min/day, cafe 20.1 to 20.1, west 5.6 to 5.6 and copy/support 2.9 to 2.9. One day is labelled direction-only. This is no evidence of an improved design.
- Desktop 1440 x 1100 and mobile 390 x 844 full-page screenshots. Tables scroll locally; checked document horizontal overflow is false. Final replay, print and finish-review checks recorded below when complete.

## Detector

One scan only, workspace folder, saved detector.json. 125 advisory findings: 56 color, 65 font-size, 4 radius. No non-advisory findings. These compare against the older root system; approved scoped Manrope/white/rust design is the visual authority. No global token or design-file rewrite performed.

## Recorded replay and print

- High detail A rendered the actual movement field and actor positions; B retained geometry only. Play advanced 28440.5 to 28524.5 seconds; scrubbing to 12000 reached the recorded frame at 12000.5 seconds.
- Review sheet rendered the matching completed comparison, with the optional recorded heatmap on A only.
- Actual print-to-PDF produced two A3 landscape pages, inspected through Poppler at 1800px: report-print.png (page 1) and printed-page-2.png (continuation). Header, drawings, evidence columns and limits are complete. Use normal print events; double-triggering beforeprint during test emulation captures the hidden canvas and is invalid test evidence.
- Final UI typecheck passed. Production build after the finish-review fixes passed (543 modules); existing Vite extension and chunk-size advisories remain.

## Final corrections and independent verification

- Missing paired estimates now remain `Not quantified`; finite measured estimates retain the appropriate statistical status. Five canonical regressions cover missing/non-finite/unpaired evidence.
- Whole-floor drawings and room-stop overlays share a 1.5 m fit margin. A zero margin placed perimeter strokes on the canvas boundary on narrow screens; the revised fit keeps them visible. Results secondary pairs use the same shared renderer.
- The workspace reserves the browser scrollbar gutter. This also prevents full-page captures from removing the scrollbar, resizing a canvas to 390px and clipping it into a 375px capture before resize observation settles. The matching CSS was applied to the stable preview during the already-running final comparison, then included in the production rebuild.
- An empty diagnosis with no selected move previously compared two undefined IDs and dereferenced a null choice. The new rendering regression reproduced that failure and passes with the explicit choice guard.
- Independent read-only final run: nine focused files, **70/70 tests passed**, UI typecheck passed, production build passed (545 modules). No core or phase-gate changes. Existing Vite advisories remain.
- Extension documentation is recorded in [documentation.md](documentation.md); incumbent DESIGN files and sidecars are preserved.

## Final browser pass

- Stable production preview on port 5188 completed baseline, recorded replay and the saved five-screen proposal on seed 1. Both matched run sets reached `done`; the recorded day reached 43200 s. Measurements remain unchanged from the earlier verification, without claiming a design benefit.
- Final recorded high-detail captures include the actual baseline movement field and people. Final review-sheet.pdf has two A3 landscape pages with existing-plan movement, proposed geometry, measured consequences, provenance and limits; both rendered pages inspected.
- Finish review confirmed the repaired perimeters in Maps, Setup and both Results alternatives. Corrected the Results desktop capture to scroll zero after the element capture moved the viewport. Final bounded verdict: **ship**; all seven scored fixes and capture validity resolved. This verdict covers the scored fixes, not an unlimited surface audit.
- Owner visual approval and full Phase 6 gate certification remain separate.
