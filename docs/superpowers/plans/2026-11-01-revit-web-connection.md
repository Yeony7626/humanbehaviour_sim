# Revit reference → review → web simulation

Owner approved Snowdon Towers and requested an office-floor inspection, Revit connection, room/door review and web simulation on 2026-11-01. This extends the approved native-model workflow within Phase 6; no core, normative contract or gate changes.

## Design and builder choices

- A read-only Revit 2026.5/.NET 10 (verified installed API requirement) add-in captures actual Room boundaries, labels, levels, phases and FamilyInstance door identities/relationships on Revit's UI thread. It uses a separate local copy for the first test. No transactions or source saves.
- Local bridge reuses the existing loopback HTTP transport, exact origin allowlist, ephemeral token and bounded endpoints. Revit requests contain only document/floor selection, never code or paths. Revit services capture requests from Idling; stale/unavailable capture fails visibly.
- Pure conversion preserves room geometry and measured doors, supplies diagnostics for unsupported/omitted elements and stages incomplete programmes/access for explicit review. No room use, arrival or occupancy is silently invented. Any test assumptions are recorded separately.
- Browser accepts a distinct Revit protocol/application while preserving the Rhino path. UI names the actual source. The existing plan coordinate frame is a compatibility convention: Revit internal XY/Z-up is converted to metres. Native Revit provenance is separate; no unsupported source-kind is added to the normative schema.
- Scope the first test to a verified office floor/phase; do not model the whole mixed-use building. Unsupported room geometry or door adjacency must be diagnosed rather than guessed.

## Tasks and verification

1. `tools/revit/addin/`: build host adapter against locally installed official APIs; export inventory and detached room/door data. Verify actual office floor selection and original hash.
2. `tools/revit/bridge/`: write failing converter/provider tests first; implement geometry, identity, freshness and errors; reuse authenticated transport. Save actual extracted reference fixtures for regression.
3. `packages/ui/src/import/native/`: write failing Revit client/review tests; add protocol whitelist and source-aware copy. Preserve worker and explicit Open and run gate.
4. Inspect real native geometry against output; exercise real HTTP → browser → reviewed assumptions → existing worker. Verify counts, completed movement and unchanged resync; report limits and failures explicitly.
5. Separate test-agent session verifies the finished work, changes nothing. Owner visual/face-validation gate remains open.

Host dependencies and registration are local to this test and documented. Do not commit credentials, binaries or original model. Preserve all existing dirty work.

## Builder check resolutions

The separate builder review identified finish-face wall gaps, nominal door widths, phase selection, room holes and source-specific UI copy. The converter now requires a native wall cutout spanning the walking section and both actual adjacent rooms, extends only that aperture to a shared threshold, retains room holes as blocking footprints and labels Width as nominal. Levels are selected jointly with phases. The client whitelists application/protocol pairs and rejects a different snapshot protocol after pairing. Furniture footprints and source stair arrivals remain explicit omissions for review. Missing linked models may affect available source geometry and must be disclosed in actual-model evidence.

## Earlier verification checkpoint (superseded by results below)

The add-in compiles against the installed Revit 26.5 API/.NET 10. Nine detached converter/provider tests pass; the Revit client and review tests pass. Full UI suite: 502 pass, one existing failure in `test/colourRoles.test.ts` (`colour.no_hex_literals_in_layers_and_charts`, skin-tone literals in the already modified `src/layers/actors.ts`). UI typecheck passes. No gate files or actor colours were changed for this connector. These checks do not yet establish real Revit capture or a browser simulation.

The separate model copy opened after upgrade. Revit reported six unresolved linked references and the owner was asked to continue the architectural reference without those links. Native capture and office-floor inspection remain pending this host step.

## Final result, 2026-11-02

The owner loaded the revised add-in and continued opening the architectural copy. Actual UI-thread capture, authenticated HTTP, browser review and five simulated days pass for the Office301/StairS1 test subset. Day1 reports4generated/arrived/departed occupants and16.5563m mean distance. Source hash remains unchanged. The owner clarified that full-floor review and source-backed use prefills are required: the visible service now stages all15 L3 room sections and7 doorway proposals, preassigns12 clear uses and identifies office/elevator ambiguity and missing bedroom counts explicitly. Full-floor mixed-use simulation is not claimed.

Two actual integration issues were reproduced and fixed: Revit managed Document wrappers changed between captures, so the document guard now qualifies persistent project identity with the exact normalized source-file path; Windows file-replacement sharing conflicts were avoided by reading only after capture timestamp changes. A UI0.1m step constraint rejected the native3.2766m rise and now accepts source precision. Independent final checks:23/23 Python,35/35 Revit/native UI and typecheck pass. Detailed actual evidence, geometry limits, test assumptions and the existing unrelated colour-rule failure are in `../../../packages/ui/REVIT-CONNECTION-VALIDATION.md`. Human gates remain open.

## Missing native enclosures follow-up

Owner identified missing washrooms, vestibule and chute area. Room-only extraction cannot recover spaces without Room records. Native floor/wall sections now produce enclosure proposals, with plumbing/plan-text evidence and owner labels keyed to native door Marks. Independent v3 geometry checks recover two washrooms and a vestibule with five additional door connections; trash is a service fixture. Reviewer findings added fail-closed structural-capture handling, correct storey selection for fixture evidence and native phase filtering. Expanded live capture required increasing the bridge/browser time allowance to 60/75 seconds; stale data is never substituted.

Independent revised checks pass 35 Python tests, 37 UI tests, typecheck and production build; v4 add-in builds. The owner saved and approved restarting the separate test copy. Final v4 live capture/browser verification awaits Load Once. See the scoped validation report for exact areas and unresolved limits. No normative phase gate is closed by these results.

V4's metadata change did not fix the material failure. V5's diagnostic capture identifies a north exterior rainscreen wall and records native bounds. Bounded failures veto affected room proposals and all added door passages; unknown bounds fail closed. The three target spaces and twelve doorway patches are independently verified clear of that wall. Actual authenticated browser sync shows18spaces/12doors, two proposed washrooms, vestibule and correctL3trashservicefixture. Separate final checks pass41Pythonregressions and1actual-capture core-routing test reachingall3newspaces on0.25mgrid underrecordedtestassumptions. UItypecheck/buildpass; full-floor behaviour and human gates remain open. Latest evidence and limitations are in the validation report.
