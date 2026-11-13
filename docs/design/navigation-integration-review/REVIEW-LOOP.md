# Integrated main-tool review loop

Owner request: architect and picky UX independently test integrated main tool and fix until both score strictly above 9/10. Current production acceptance plan: TEST-PLAN.md v3. Fixed dimensions/caps retained from the walkthrough's review rubric. No prototype score transfers.

Owner extension 2026-11-12: approved character/accessibility scope and required review of everything together. Current plan is **TEST-PLAN.md v3**, adding T14–T17 without weakening the original cases or scores.

Architect: architectural relevance, spatial legibility, evidence interpretation, actionability/trade-offs, review journey (each /2).
UX: entry/navigation, language/data hierarchy, changes/reversibility/manual route, state/history/recovery, keyboard/responsive/semantics (each /2).

An unresolved material defect prevents >9; misleading conclusion/lost retained decision/blocked core task caps 8. Missing execution is not a pass. Reviewers remain independent; no averaging or rounding 9 upward. Human Phase 6 approval remains open.

| Round | Architect | UX | Status |
|---|---|---|---|
| 1 | 7.9/10 | 8.0/10 (raw 8.2, capped) | Complete; material defects require corrections and independent retest |
| 2 | 8.9/10 | 9.0/10 | Completed; café denominator scope and Undo-preview keyboard focus still require correction |
| Combined final v3 | **9.2/10** | **9.3/10** | Both strictly above 9, no caps; all assigned material findings closed with independent live retests and explicit unchanged-source carryforward |

## Round 1 correction queue

- Architect T05: shared StudyCanvas disables metric scale without replacement; focused drawings lack a persistent whole-floor locator and source-orientation cue. Prepare shared drawing bearings correction after round-1 capture. Do not add an invented geographic north arrow.
- Architect T03/T13: report/download provide opaque configuration identity without readable applied weekday, attendance and simulation window; edit title/global counts do not constitute an exact geometry receipt.
- Architect T07: comparison play icon is oversized in SuggestedChanges because component styling does not cover that surface. Review furnishing-removal language separately from unchanged simulated desk destinations.
- Architect T06: selected-room text says “for each person who comes in”, while its actual denominator is whole-building `arrived_distinct`. Clarify the denominator in displayed finding and output; preserve underlying metric.
- UX T12: reload loses kept choice, review note and applied Friday/50% scenario. Persist applied settings in the URL; save exact retained evidence and scoped notes locally with honest saving/failure/recovery states.
- UX T10: finish keyboard-only preview/undo and remaining viewport/motion permutations after corrections. These remain unverified, not inherited passes.

Independent reports: [architect round 1](architect/round-1.md), [UX round 1](ux/round-1.md). Detector assessment was read only after both verdicts were complete: 243 static findings, predominantly inherited token advisories; the comparison icon defect is actionable, and existing contextual retained-choice guidance is intentional. Detector overlay failed to start; no overlay coverage claimed.

## Corrections submitted to round 2

- Shared drawing bearings use the actual metric transform, a real whole-floor locator, and an explicit source-orientation / north-not-supplied label. Original and proposed share bounds; crowd overlays use the same drawing height. Print captures those bearings.
- Applied weekday, attendance, observation duration, preset, grid and seed coverage appear in report/download. Workspace context identifies applied settings even when form drafts differ. Exact edit receipts derive from source geometry and include object/room IDs, dimensions and coordinates.
- Furniture removal is explicitly separate from modelled desk destinations. Held-time per-person copy names the whole-building arrival denominator. Shared comparison icon dimensions apply to Suggestions as well as Results.
- Applied attendance/weekday/desks/stress/day count round-trip through the URL only when Run applies them. Returning to a different plan clears previous-plan attendance/weekday/desk/stress overrides.
- Kept choices save exact baseline/alternative evidence through the existing structured-clone cache, with scoped metadata and identity checks on restoration. Invalid, missing, interrupted or unavailable storage is disclosed. A loading restoration cannot be overwritten by Keep or exported as an empty decision. Notes have matching local scope and explicit save/failure messages.
- Owner's separate 07:00–18:00 individual-day question exposed the existing lack of an individual work-duration constraint. Setup, persona and report explain this limitation. No schedule model, simulation contract, fixture or gate change is included in these UI corrections.

Builder verification is provisional evidence only; independent reviewer acceptance and the separate test session remain required. Human Phase 6 legibility approval is not replaced by an agent score.

Round-2 independent reports: [architect](architect/round-2.md), [UX](ux/round-2.md). Separate test session passed 102/102 focused UI tests across 17 files, typecheck and production build. This is bounded regression, not the complete Phase 6 gate.

## After round 2

- Corrected café whole-building denominator wording and peak-seat short description; corrected generic held-time ranking denominator. No arithmetic changed.
- Undo preview returns keyboard focus to the persistent original-choice button. The narrow unit regression checks that the disappearing Undo button never strands focus on BODY.
- Zero/hidden/tiny drawing dimensions now skip rendering and remove stale metric labels; no invented fallback scale. Two new regressions failed before the correction and pass afterward.
- Owner asked whether Low/Mid/High detail was lost, then required reconciliation with approved UX before moving it. Reviewer verified all three work without changing run identity. Preserve local placement: the approved integration explicitly keeps detail stages local to editing, and they are plan presentations, not simulation fidelity. No new persistent/global destination is authorized by this question.
- Owner additionally requested diverse characters and both mobility-aware people and accessible controls. This work is being scoped separately against existing model capabilities; no character or accessibility model change is included in the round-2 score.
- Owner explicitly prioritized a real office-day correction: 7.5–8 working hours plus 30–60 minutes lunch; main arrival rush 08:00–08:30, with earlier arrivals allowed. An additive opted-in schedule contract and implementation are in progress. These new behavioral results require fresh evidence; round-2 results do not validate the new schedule.

## Combined-build work after the interim third round

- Actual ARCH roster exposed two reception staff still on the old all-day rule. The optional bounded mode now includes generated office reception staff; the shared core/UI eligibility helper excludes scripted, residential and appended public-service staff. Staff actual lunch and physical-exit tests were added.
- The third-round large simulation was stopped after this scope gap; no completed staff timeline, final score or pass was claimed. See architect/round3/interim.md and ux/round3/checkpoint.md. Both desktop keyboard motion modes had verified the Undo focus correction before the interruption; mobile and the combined final build remain to retest.
- A transient blank reload recovered with HTTP200 and no captured console/network errors. It has not been established as a reproducible product defect. Machine sleep interrupted test sessions; one unchanged-timeout core test passed on fresh rerun. No timeouts were loosened.
- The broad full-core test attempt was stopped incomplete when scope changed; it is not a pass. Independent focused core verification after the final staff correction passed 40/40 across five files, with core typecheck passing. Existing gate files/fixtures remain untouched.
- The held-room screen suggestion now requires an actual desk/seat destination in that room; a standing-only stress crowd is no longer offered a seated-person screen or described as walking through nonexistent desks.
- Character/accessibility design passed a fresh builder check (“nothing important left”) and was approved by the owner. Implementation plan: `../../superpowers/plans/2026-11-12-persona-accessibility.md`. Visual rendering and chooser/settings/controls have distinct file leases. Final reviewers must assess this combined build under v3, not reuse the old prototype or partial round3 score.
- Separate pre-existing source issue: outside-first entrance-door room order is not supported consistently by graph construction/exit recording. UI final-exit confirmation respects actual room order and does not reinterpret inconsistent records as a proven departure. No broad legacy graph change is included in this task.

## Combined source freeze and verification

- Deterministic character traits now feed the portrait, plan and eye-level drawings; decorative motion responds to reduced-motion preferences. Illustrations do not assign disability identities.
- The chooser offers up to eight real recorded people plus a searchable complete list. Route badges and counts distinguish configured needs from recorded journeys. Selection and filters stay scoped to the exact study.
- Explicit step-free scenario settings preserve complete source profiles and apply through Run, URL restoration and report receipts. Scripted actors keep their supplied flags. Coverage exclusions and the existing door-flow assumption are disclosed.
- Independent bounded verification passed **150/150 UI tests across 24 files**, UI typecheck and production build. The unchanged core passed **40/40 across five files** and core typecheck. See [verification record](VERIFICATION-2026-11-12.md). This does not establish full-suite, full-gate or human approval.
- Both reviewers are executing the combined v3 live plan against the frozen source. Final scores remain pending actual journeys and interaction checks; earlier scores do not transfer.

## Combined live corrections

- UX reproduced keyboard focus falling to BODY after an asynchronous persona seek at desktop/mobile and normal/reduced motion. Replay seek controls now remain focusable while unavailable, expose their state through ARIA, and guard overlapping requests. Pause remains immediate during a pending advance. Deferred-operation regressions failed before the correction and pass afterward; live matrix retesting is required.
- UX reproduced the Low-detail programme editor jumping from the implicitly selected corridor to another room after changing its tag. The edit now pins the visible room ID before changing its programme. A reordered-room regression reproduces the original jump and verifies selection through edits and Undo; 10 detail-workspace tests pass after the correction.
- The architect saved the completed architectural run before these UI-only edits. Its early/rush/reception schedules, actual lunch events, source profiles and recorded trajectories remain evidence for the unchanged model/configuration. Final reports must identify that run's build separately from the final control-fix build.
- A further actual short-window replay sequence (End → rewind → End) exposed a worker error. Restoring a future checkpoint after truncating history extended event/snapshot arrays with holes; the error was reproduced from the exact saved source in Node. The worker now restores within retained history and rebuilds forward, including returning the final checkpoint frame. The new regression compares repeated backward/forward seeks with uninterrupted frames and final records. A fresh End seek alone could pass; the defect was sequence-dependent. No core simulation, keyframe or protocol change was required.
- Software WebGL testing established a real eye-view lifecycle failure, separate from unsupported-device fallback: Ground rendered, but changing to Level 1 lost the context and subsequent returns failed. Per-level cleanup now disposes resources without deliberately losing the reusable canvas context. Lifecycle tests failed before the correction and pass afterward. Actual 0 → 1 → 0 transitions are being independently retested; mocked canvas/fallback checks alone do not establish acceptance.
- Independent live retests passed the short-recording End → rewind → End sequence with actual frame/time checks in all four viewport/motion cells. Software WebGL passed 16 floor transitions without context loss. Separate verification passed 30/30 affected tests across 11 files, UI typecheck and build.
- The final fresh architectural café check closed the denominator arithmetic issue but exposed stale confidence-driver prose: the legacy 90% / 12:15 / 28-minute lunch explanation contradicted the applied bounded office schedule. Config-aware confidence now preserves actual bounded schedule assumptions across findings, metric rows and answer compositions, including the mobility-adjusted doorway rate. Geometry and artefact classes remain intact; legacy/scripted scheduling explanations retain their scope. Eleven focused confidence tests and typecheck passed; scores remain pending independent live verification of this material interpretation correction.
- The bounded-office correction passed fresh live ARCH and office checks. A subsequent scripted stress-scene check exposed inapplicable generated lunch/trip provenance and an unsupported seated-person benefit in Results. UX withheld acceptance (raw 8.9, capped 8.0). Confidence now describes supplied actor schedules and only applicable runtime/physical rules; the bounded branch is unchanged. The held-room walkway rationale no longer invents seated people or estimates an unmeasured benefit. New scripted-confidence and no-seated-destination regressions pass; both reviewers are retesting these exact failures before final scores.

## Final combined acceptance

Final source/build: **9e70ce2+dirty-8d10214a5d5c**. Independent reports: [architect final](architect/round-4.md), [picky UX final](ux/final-review.md). Both reviewers used the unchanged rubric, retained real deductions, and withheld acceptance when material issues appeared. Neither read the other's final score before scoring. The architect records the earlier unsolicited interim coordination status separately.

All assigned v3 cases pass in their stated coverage. Actual architectural runs establish early/rush/reception office-day behavior and honest recording limits. Actual desktop/mobile and normal/reduced-motion checks close keyboard, replay-history, renderer-floor-transition and room-selection failures. Final matched comparison, exact retained downloads, reload, applied assumptions and scripted-source explanations pass. Reports distinguish fresh final-build evidence from unaffected behavior checked on earlier explicitly identified builds; older office-model performance numbers are not reused as current results.

Remaining deductions: dense supporting prose/report receipts, long event-list keyboard traversal, small locator, advanced-editor complexity and minor detail-entry discoverability. These do not block the tested tasks. Low/Mid/High remains local to plan editing as approved.

[Independent verification](VERIFICATION-2026-11-12.md): initial combined UI 150/150 and core 40/40, followed by affected-case checks after each correction. Latest interpretation checks 67/67, UI typecheck and production build passed. Follow-up counts overlap and are not summed as unique tests. This is bounded verification, not a full project gate audit. Existing gate files/fixtures and decisions.md were not changed; no commit or human Phase 6 approval was recorded.

The owner-specified work/lunch and rush-window requirements are implemented. The additional 70% rush / 15% earlier / 15% later distribution remains an explicitly disclosed implementation assumption, not an observed population or newly recorded owner decision.

## Rulings

- v2 replaces only obsolete archive-number and mock-boundary expectations with corresponding live evidence and working-feature checks; case intent and score strictness remain fixed.
- User explicitly authorizes corrective iterations until threshold, superseding the skill's default bounded self-polish limit. All corrections stay within the approved visual direction and Phase 6 UI.
- Questions skipped: owner has already authorized the review-and-fix loop and supplied the score threshold; further direction questions would not unblock this work.
