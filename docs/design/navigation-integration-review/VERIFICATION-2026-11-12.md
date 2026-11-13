# Independent bounded verification — combined build

Yeony, role: test agent (`/root/integration_retest`). Read-only implementation verification after the combined source freeze, 2026-11-12. References: acceptance plan v3 and `docs/superpowers/plans/2026-11-12-persona-accessibility.md`. This record is the only authored file; no source, test, fixture or gate edits. No browser was launched.

## Results

| Check | Actual result |
|---|---|
| Combined UI regressions | 22 files, **137/137 passed**, 63.05 s, exit 0 |
| Detail workspace and cancellation regressions | 2 files, **13/13 passed**, 8.45 s, exit 0 |
| UI total | **150/150 passed in 24 files**, two non-overlapping runs |
| UI typecheck | Passed, exit 0 |
| Production UI build | Passed, exit 0; Vite reported 4.33 s |
| Independently verified core, unchanged since that check | 5 files, **40/40 passed**, 61.23 s; no timeout/retry |
| Core typecheck at that freeze | Passed, exit 0 |

Core coverage includes 12 office-day cases plus legacy population, events, desk policy and determinism. It exercises real full-day office/reception-staff records, indoor/outside clipped lunch, already-present initialization, scoped public/residential/scripted exclusions, and the absent-option legacy fixture pin. UI coverage includes applied configuration and URL scope, real-person data/chooser semantics, appearance identity, reduced-motion cleanup, replay ordering, honest lunch/exit interpretation, saved choice/notes, report receipts, map bearings and navigation/detail controls.

## Exact commands

From repository root:

```powershell
npm test -w packages/ui -- --maxWorkers=1 test/office-day-ui.test.ts test/workspace-settings.test.ts test/workspace-receipts.test.ts test/persona.test.ts test/persona-ui.test.tsx test/persona-replay-order.test.ts test/persona-motion.test.tsx test/persona-appearance.test.ts test/quiet-front-door.test.ts test/navigation-setup.test.tsx test/navigation-entry.test.tsx test/workspace-report.test.tsx test/study-retention.test.ts test/study-comparison.test.tsx test/retained-decision.test.ts test/comparison-focus.test.tsx test/study-bearings.test.ts test/workspace-maps.test.tsx test/suggested-changes.test.tsx test/results-study.test.tsx test/plan-detail.test.tsx test/floor-composite-render.test.ts
npm test -w packages/ui -- --maxWorkers=1 test/workspace-detail.test.tsx test/workspace-cancel.test.ts
npm run typecheck -w packages/ui
npm run build -w packages/ui
```

Prior independent core check, same core source:

```powershell
npm test -w packages/sim-core -- --maxWorkers=1 test/office-day.test.ts test/p3-population.test.ts test/p3-events.test.ts test/desk-policy.test.ts test/p4-determinism.test.ts
npm run typecheck -w packages/sim-core
```

## Scope and limitations

- These are bounded regressions, not a full UI suite, full core suite or §13/all-gate audit. The earlier full core attempt was interrupted on the orchestrator's instruction when staff scope changed; it emitted no final test counts and is **not a pass**.
- Existing tracked `p1-` through `p6-` tests and fixtures have no working-tree differences relative to HEAD at this check. This does not replace comparing every gate against its historical gate-author commit. No `Math.random` or `Date.now` matches were found in core source during the core check.
- Browser interaction, visual legibility, actual architectural replay, real GPU rendering, viewport/motion keyboard acceptance and the two expert scores remain the independent architect/UX reviewers' responsibility. Mocked rendering tests do not establish visual quality.
- The UI treats planned departure and observed final exit separately. These checks do not claim a correction to the pre-existing outside-first-door direction issue or a new definitive lift-exit event.
- Build advisories: existing chunks above 500 kB (App 683.54 kB, geometry 580.48 kB), future native Vite configuration-loader import-extension compatibility, and plugin timing. Build completed successfully.
- No actionable defect was found in the bounded source review of applied-setting restoration, exact saved-choice evidence, note scope, and generated office/reception eligibility. This is not an exhaustive code audit.

## Selected source identity

HEAD is `9e70ce2475a92483abc19adcd2f9de170de9670e` with the pre-existing dirty working tree. These SHA-256 hashes identify selected files at the initial combined freeze, not a complete repository manifest. The final correction identities below supersede affected entries:

| File | SHA-256 |
|---|---|
| `packages/ui/src/app/persona/PersonaDay.tsx` | `9C970718F627160FA82D7E5891F00201B238255E152175FE2511552DBE7708FF` |
| `packages/ui/src/app/persona/data.ts` | `113D6DA893ADB1766D1925E9D1FF1FB32409CF28ECD32F25ADB263D73810B5EC` |
| `packages/ui/src/app/quiet/stories.ts` | `42AE8B58D436A738DEDB1C38C548F9294AA9C709F3EE0F533F3F8EBCAC08C0B6` |
| `packages/ui/src/app/workspace/settings.ts` | `9FF9E883004EB3BF155B857E868ED2399CCFE2F8F6E1796CB62234BCC455D0E9` |
| `packages/ui/src/app/landing/pixelPeople.ts` | `C0ED7ADBF91C8E70559D75710A85E55E529980CF579349429C2C8025F4804496` |
| `packages/sim-core/src/population/officeDay.ts` | `91C10BC55CE184E056304577B301CB9FBB164539F6F60035EE0943761CE02DA7` |
| `packages/sim-core/src/population/generator.ts` | `25C84C8C6F58B911810A1213373151CB04665A848235E36ACEF88A0BE472F0CC` |

## Replay focus and room selection correction verification

Independent affected-case retest after the replay-focus and implicit-room-selection corrections, 2026-11-12. Core and scenario configuration were unchanged. This follow-up **does not add 30 unique tests** to the earlier total: it reruns five affected suites, with their new regressions.

- **30/30 tests passed in 5 files**, 13.83 s, exit 0; no timeout or retry.
- UI typecheck passed, exit 0.
- Production build passed, exit 0; Vite reported 1.30 s. The native-config import-extension and >500 kB chunk advisories remain (App 683.94 kB; geometry 580.48 kB).
- Bounded source inspection found no actionable defect in the immediate seek/play locks, focusable unavailable replay controls, immediate Pause handling, or pinning the currently shown room before a programme edit can reorder the room list. Browser keyboard/visual acceptance remains with the independent UX reviewer.
- No source, tests, gates or fixtures edited by this tester; this verification record alone was updated.

```powershell
npm test -w packages/ui -- --maxWorkers=1 test/persona-ui.test.tsx test/persona-replay-order.test.ts test/persona-motion.test.tsx test/workspace-detail.test.tsx test/workspace-cancel.test.ts
npm run typecheck -w packages/ui
npm run build -w packages/ui
```

Final selected affected-file SHA-256 identities:

| File | SHA-256 |
|---|---|
| `packages/ui/src/app/persona/PersonaDay.tsx` | `6FADF2679ED713C6CC4D4B91A80917C09D0A52BCA004DBA80494EA50947F95D7` |
| `packages/ui/src/app/persona/persona.css` | `054BC7BA973AC2FED4902AA6678C6EE1CDA00E10208AB3FD14D2A68BD3C82BF5` |
| `packages/ui/src/app/workspace/DetailWorkspace.tsx` | `B20C41661CE292D262AE57FED897D601C6D22DBC12F1206F361D50CD71366D0D` |
| `packages/ui/test/persona-ui.test.tsx` | `BFD36FD48389EAAED1EBFABD349581B726937E70A2A179ACCE3F150BE7EE7213` |
| `packages/ui/test/workspace-detail.test.tsx` | `0AB9FD20D3C018C4B767C97CB8EAAAA93761B4AE22B0920928761DA5569BC0F5` |

## Replay history and eye-level lifecycle correction verification

Independent affected-case verification after the subsequent worker forward-seek and reused eye-view canvas corrections, 2026-11-12:

- **30/30 tests passed in 11 files**, 22.17 s, exit 0; no timeout or retry. These overlap earlier suites and are not 30 additional unique tests.
- New regression repeats the reviewed three-hour office run through 5581 → End → 5400 → 10620 → 5581 → End, comparing exact replay frames and the completed run record against a continuous simulation. It also checks the final checkpoint frame on a later pull. The existing worker, snapshot, replay and ground-ramp/artifact checks passed in the same run.
- Eye-view lifecycle regressions cover repeated floors, outside/return, changed studies, StrictMode effect recreation, resource disposal and unavailable rendering fallback. Their WebGL renderer is mocked; real GPU/browser acceptance remains the live reviewers' responsibility.
- UI typecheck passed, exit 0. Production build passed, exit 0; Vite reported 1.62 s. The native-config import-extension and >500 kB chunk advisories remain (App 683.94 kB; geometry 580.48 kB).
- Bounded source inspection found no actionable defect in restoring a checkpoint whose history prefix remains available, rebuilding forward history, serving the checkpoint frame, or disposing eye-view resources without forcibly losing the reused canvas context.
- No source, tests, gates or fixtures edited by this tester. Core source was unchanged and its earlier independent result was not rerun. This record alone was updated. No browser or full Phase 6 gate claim.

```powershell
npm test -w packages/ui -- --maxWorkers=1 test/replay-forward-seek.test.ts test/persona-eye-lifecycle.test.tsx test/p2-worker.test.ts test/p4-worker-snapshot.test.ts test/p6-replay.test.ts test/ground-ramp-replay.test.ts test/ground-replay-artifact.test.ts test/persona-appearance.test.ts test/persona-motion.test.tsx test/persona-replay-order.test.ts test/persona-ui.test.tsx
npm run typecheck -w packages/ui
npm run build -w packages/ui
```

Latest selected affected-file SHA-256 identities:

| File | SHA-256 |
|---|---|
| `packages/ui/src/worker/simWorker.ts` | `C57E501C85A4C7EBBA83E68B71D138D4A5B1726C6F7A20C41761DD4D4A7A8F02` |
| `packages/ui/src/app/persona/PersonaEye.tsx` | `A2ADB77B76F109B27EDEBE65A21886EDA5FDDE857F3A9C7B1CEDBEA12C6CEBC7` |
| `packages/ui/test/replay-forward-seek.test.ts` | `3F5D43B82011A44B242AC2E19D3DCB985BCF7AFFF3D5D04B10FFD960E2DF01A0` |
| `packages/ui/test/persona-eye-lifecycle.test.tsx` | `D2457548FADCECD8DFACE538A92CB1726128E008B72B4FC7E94E259648207B74` |

## Applied-confidence correction verification

Independent bounded verification after the final confidence-provenance correction, 2026-11-12:

- **49/49 tests passed in 6 files**, 14.42 s, exit 0; no timeout or retry. This affected-case run overlaps earlier suites and must not be summed as unique additional coverage.
- UI typecheck passed, exit 0. Production build passed, exit 0; Vite reported 1.47 s. Existing native-config import-extension and >500 kB chunk advisories remain (App 685.98 kB; geometry 580.48 kB).
- The unchanged confidence suite and new applied-confidence regressions passed alongside results, diagnosis-comparison evidence, report and receipt suites. Coverage includes custom work/lunch/rush values through metric/finding/row/answer recomposition, legacy and scripted paths, geometry and artefact classifications, and configured door rates.
- Read-only source inspection confirms the reported door-rate precedence matches `movement/doors.ts`: leaf rate first, otherwise any profile at or above 5% selects the impaired rate, with the configured ceiling applied. Applied bounded-office assumptions replace the legacy lunch-timing description without relabelling geometry-only measurements as behavioural evidence.
- Core and renderer source were unchanged and were not rerun. No source, test, gate or fixture changes by this tester; this record alone was updated. No browser or full Phase 6 gate claim.

```powershell
npm test -w packages/ui -- --maxWorkers=1 test/confidence.test.ts test/confidence-applied.test.ts test/results-study.test.tsx test/diagnosis-comparison-evidence.test.ts test/workspace-report.test.tsx test/workspace-receipts.test.ts
npm run typecheck -w packages/ui
npm run build -w packages/ui
```

Latest selected affected-file SHA-256 identities:

| File | SHA-256 |
|---|---|
| `packages/ui/src/app/design/confidence.ts` | `61D5935203183BAC78A4BBE0E6FDAFF8FF3DE7A1D0624B8EB39F19FF36DC84FB` |
| `packages/ui/test/confidence-applied.test.ts` | `48A0E5F35DF0B800305869F6E5D0EECAACE1B50F77965370669F542CD5DBB420` |

## Scripted provenance and neutral walkway interpretation verification

Independent affected-case verification after the scripted-confidence and held-walkway language corrections, 2026-11-12:

- **67/67 tests passed in 8 files**, 27.45 s, exit 0; no timeout or retry. These include overlapping reruns, not 67 unique additions to prior coverage.
- UI typecheck passed, exit 0. Production build passed, exit 0; Vite reported 4.66 s. Existing native-config import-extension, >500 kB chunk (App 689.06 kB; geometry 580.48 kB) and plugin-timing advisories remain.
- The three confidence suites, explicitly non-gate diagnosis suite, results study, diagnosis-comparison evidence, report and receipt suites passed. Scripted confidence describes actual actor count, arrival range, supplied events and observation duration instead of attributing generated lunches/trips to the 100-person stress scene. Eligible runtime trip rules remain qualified as possibilities rather than observed outcomes; speed overrides remain represented.
- Read-only inspection checked the runtime-trip qualification against the event manager's non-unit anchor, trips-enabled, dwelling and public-staff WC restrictions. The held-walkway suggestion now requires matched measurement for any benefit claim, and the source checks actual desk/seat destinations before offering a seated-people screen. No actionable defect found in this bounded inspection.
- No core, controls or renderer source changed in this correction. No source, tests, gates or fixtures edited by this tester; only this record was updated. No browser or full Phase 6 gate claim.

```powershell
npm test -w packages/ui -- --maxWorkers=1 test/confidence.test.ts test/confidence-applied.test.ts test/confidence-scripted.test.ts test/diagnosis.test.ts test/results-study.test.tsx test/diagnosis-comparison-evidence.test.ts test/workspace-report.test.tsx test/workspace-receipts.test.ts
npm run typecheck -w packages/ui
npm run build -w packages/ui
```

Latest selected affected-file SHA-256 identities (supersede earlier affected entries):

| File | SHA-256 |
|---|---|
| `packages/ui/src/app/design/confidence.ts` | `D3B795D8351887D5B4B6F6FB04711068E6E3F7B8735AEA33C829C35224591195` |
| `packages/ui/src/app/diagnosis/derive.ts` | `C2C2C65A0E35ECBBF03F8839A76E8D89580C0494D99A4176436FB962E89D9E06` |
| `packages/ui/test/confidence-scripted.test.ts` | `3E8C88F5C7E4A4D02B4C9958929AAEECDFCF14529C650F6AABF9C32B58C69DFE` |
| `packages/ui/test/confidence-applied.test.ts` | `ACC49A48B4E6FBF29443A738603C923E70926894AAF3B0E2970F5C87E5F2E2E4` |
| `packages/ui/test/diagnosis.test.ts` | `72909ACD576FB61D1EBF312B9FC1AF438655B417ABBA661271C62B7A46DB8E8B` |

## To record in decisions.md

Nothing. Human Phase 6 approval remains open.
