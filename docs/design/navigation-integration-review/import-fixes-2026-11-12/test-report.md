# Independent import-fix verification — 2026-11-12

Role: test agent, bounded gate-run and regression verification. Source, tests, fixtures, spec and decisions were not edited by this tester. This report is the only authored file. No browser was opened.

## Result

Final frozen-source run: **17 files, 140/140 tests passed**, exit 0, 38.86 seconds (started 20:08:37). UI type checking and production build passed afterward, serially. The final source includes both the NativeReview dropped-marker text inline `style.fill` correction and canonical floor-plus-phase matching for captured marker coordinates.

The six requested usability suites currently collect **48 cases**, not the 54 stated in the task and prior polish report. All six named files were included and passed; no requested file was omitted. The parent confirmed those six files were not edited for this import task; this historical count mismatch is not evidence of deleted tests. Counts are from the final run only, not accumulated across retries.

| Check | Result |
| --- | --- |
| Final focused test batch below | 17 files; 140 passed; 0 failed; exit 0 |
| `npm run typecheck -w packages/ui` | Passed; exit 0; 4.32 seconds |
| `npm run build -w packages/ui` | Passed; exit 0; 563 modules; Vite build 1.53 seconds |
| Existing p1–p6 gate files and root fixtures versus HEAD | No changed paths found |

Exact final test command:

```powershell
npm test -w packages/ui -- --maxWorkers=1 test/p6-reading-report.test.ts test/p6-native-building.test.ts test/native-reading-regression.test.ts test/native-client.test.ts test/native-intake.test.ts test/native-review.test.ts test/native-model-review.test.ts test/native-ground-assembly.test.ts test/p6-import.test.ts test/import-review.test.ts test/import-json.test.ts test/persona-ui.test.tsx test/persona-replay-order.test.ts test/results-study.test.tsx test/navigation-setup.test.tsx test/workspace-detail.test.tsx test/workspace-report.test.tsx
```

Collection-only count check, not an additional test run:

```powershell
$importUsabilityList = npm exec -w packages/ui -- vitest list test/persona-ui.test.tsx test/persona-replay-order.test.ts test/results-study.test.tsx test/navigation-setup.test.tsx test/workspace-detail.test.tsx test/workspace-report.test.tsx --json
($importUsabilityList | ConvertFrom-Json).Count
# 48
```

## Earlier environmental failures

The initial batch completed 16 files / 126 passing tests but exited 1 with an unhandled Vitest worker startup error: worker process exited unexpectedly with code 3221226505. This was not a failed product assertion and the incomplete batch is not counted as passing.

The initial concurrent production build failed with memory allocation errors for 94191 and 109876 bytes, exit 1 / npm code 3221226505. Its typecheck had passed. Tests, typecheck and build were then rerun serially without source changes other than the already-noted marker-style correction. That intermediate run passed 139/139 tests in 17 files (35.97 seconds), typecheck and build, but preceded the coordinate correction. It is retained as previous-source evidence, not the final result.

The subsequent live review found that native `levelId` plus `phaseId` had to match the assembled report level. After that correction and one additional regression case, the complete same 17-file batch passed 140/140, followed by typecheck and build. This final run had no worker-start or memory errors. Neither successful build required an extra thread-limit environment setting.

Remaining build advisories: a future native Vite config-loader import-extension warning for `./ocr-assets`, and chunks over 500 kB (App 689.63 kB, geometry 580.48 kB). These did not fail the build.

## Bounded compatibility review

No actionable compatibility defect found in the reviewed changes:

- Optional reading-report validation rejects malformed reports and provides a by-levels fallback using available draft and diagnostic records. It does not claim a complete source inventory when one is unavailable.
- Capture version remains optional through client, intake and review. Older captures do not require the new field.
- Explicit `openToBelow: false` survives context metadata handling; supplied true/false values take priority over legacy fallback. Context replacement invalidates cached void classification.
- Stair-flight chains in 3D use connected shared stops; legacy stair grouping remains separate. The new regression checks the 3D chain both with and without the optional reading report.
- Dropped-object markers receive positions only from actual matching source positions on that level; matching uses canonical `item.level`, otherwise native `levelId:phaseId` when a phase is present, otherwise `levelId`. The new real-fixture regression verifies planter coordinates `[8, 22]` and rejects the same object with a different phase. Missing positions remain textual. The reading report uses local collapsed disclosure, preserving the existing review route.

The existing reading-report/native-building suites, including `reading3d.voids_from_slabs`, `reading3d.report_every_element`, `reading3d.fallback_when_absent`, and `reading3d.stair_room_read_together`, passed in the final batch. The new native-reading-regression suite's nine cases also passed. This tester did not independently reproduce the parent-reported pre-fix HEAD stair failure.

## Source identity and audit limits

HEAD: `9e70ce2475a92483abc19adcd2f9de170de9670e`; working tree is dirty. SHA-256 of selected final source and regression files:

| Path under packages/ui | SHA-256 |
| --- | --- |
| src/import/native/readingReport.ts | `ED23C09DCCE16BC252D66F0E422C93B13EED54D98F252788AB6E8731519CFDED` |
| src/import/native/NativeReadingReport.tsx | `F8AB8F2171CECD2214A6353890F863CF870C72DD6F49154506630DF2EB006E44` |
| src/import/native/client.ts | `8D9E3413C27AD8D92C6D0EF8771FFD90ADA455F3B9C7256A398850DC9D7B3951` |
| src/import/native/NativeIntake.tsx | `9C0C47D0E2C1E7446E916440423358FBEC95E4ECAD432FFAAE993B5D8631A801` |
| src/import/native/NativeReview.tsx | `0C484BE7CB7C857F7F77C0120BF544A4CB1CA23E1D2D96B2FBEF9B4B1CF98E3C` |
| src/import/native/residentialContext.ts | `32E60AFF72855CFC2F59999A12A975D4BD91A29BBE4669196B82BE863E6F4A4D` |
| src/import/native/review.ts | `49B4B4C745F27AD793D7BF0075EE9E9EFFD717D40BF8D15BD22F3EC5E1D19A20` |
| src/view/contextRegistry.ts | `4A6BD644BA678B469AD3958F2810564BE679F46B1F1B821212E0F67DD8097FC0` |
| test/native-reading-regression.test.ts | `654A015E7C4FA9297C115E4D80E3C23BFE08FB18E923EBDC897FF9758CFEB3EE` |

The audit compared existing gate-file and root-fixture paths with HEAD, not every historical gate-author commit. Other pre-existing modified and untracked files exist, including docs/spec.md and non-gate tests; they are not attributed to this import correction. No comprehensive Phase 6 gate-line audit, full core suite, live Revit capture, or browser validation was performed in this test session. This is a bounded regression result, **not full Phase 6 acceptance**. The owner's human gate remains open.

## To record in decisions.md

Nothing.
