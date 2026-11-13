# Main results and design suggestions — approved direction

Owner request, 6 November 2026: “let's apply this graphic and ux style to the main tool, starting with the results and design suggestions screen”. This follows explicit approval of the graphics, suggestion format and UX in `mockups/seagram-circulation/`.

Mode: Operate / Read. Current Phase 6 presentation work. Existing simulation, run-set, worker, ranking, confidence and explicit-apply contracts remain authoritative. This request authorizes carrying the approved reference into production UI; it does not advance a phase or certify model accuracy.

**THESIS:** An architect should see the issue, its location and a possible move together, then inspect the evidence and consequences before choosing.

**OWN-WORLD:** Approved Seagram study: white architectural drawing fields, charcoal typography, fine rules, restrained orange edit marks, local Manrope and measured data colours. Preserve existing quantitative colour meanings rather than recolouring evidence as decoration.

**STORY:** Select a live finding → locate it on the drawing → inspect a labelled heatmap or recorded replay → test a move → compare measured effects and costs → apply only by explicit choice. Keeping the existing arrangement is valid.

**FIRST VIEWPORT:** Paired existing / proposed drawings at the same extent, design-move options above, evidence alongside, and a five-column consequences table below. The finding selector is in the header. Thin charcoal walls, pale furniture, seat circles, orange edit marks, Manrope typography, quiet controls and comparison columns follow the approved mockup itself. Geometry, single-day replay and multi-seed findings are labelled separately.

Owner correction: “it is not same as your mock up”, followed by “i like overall icon, typology, colour scheme, map render and table column in the mockup. match the tool to them”. The first migration's single drawing plus old suggestion rail was insufficient. This correction authorizes the mockup's full graphic and interaction language on these surfaces, including their navigation header. No new design direction is being selected.

**FORM:** Precisely requested migration of an approved visual/interaction reference. No new visual world or concept tournament. Keep unrelated import, mapping and public-study behavior intact.

**FINISH:** Independent functional checks and fresh visual finish review, then scoped design documentation. Human legibility approval remains Yeony's.

## Implementation scope

- `packages/ui/src/app/App.tsx`: host the live results workspace; retain public-study path and model caveats.
- `diagnosis/ResultsDrawing.tsx`: finding marks, measured heat layers, recorded replay and focus/floor controls.
- `diagnosis/StudyCanvas.tsx` and `layers/studyPlan.ts`: shared framing and the reference's architectural linework; the existing simulation renderer supplies real heatmaps and replay.
- `diagnosis/movePreview.ts`: immutable geometry previews using the existing edit expansion and validation; previews never apply edits or manufacture performance results.
- `diagnosis/DiagnosisPage.tsx`: observation before proposal, explicit untested effect, visible variant evidence and geometry comparisons.
- `diagnosis/VariantPlan.tsx`: matched geometry extent and approved edit colour.
- `diagnosis/results-study.css`: scoped study presentation and responsive suggestions / What-if comparison.
- `whatif/suggest/SuggestPanel.tsx`: paired drawings, pre-run preview with honest status, consequences, clearance control, keyboard-contained review and explicit selection.
- `whatif/WhatIf.tsx`: shared extent for base / variant drawings.
- `replay/Timeline.tsx`: optional compact accessible slider; existing replay mode retained.

## Evidence boundary

Existing heat layers are movement, average crowding and time spent. They are not renamed “modeled stops”: the main tool does not expose the study's separate stop heat grid here. Heatmaps/replay use the recorded day; ranked findings retain their existing multi-day aggregation. Partner geometry cannot display the current plan's replay or heat. Gridlock limitations remain visible. Suggestions use existing rule generation, simulation ranking and uncertainty; no mockup results or invented improvements enter the app.

Untested proposed drawings intentionally have no heatmap or replay. Their table cells say not yet simulated / measured; only geometry and seating changes are available. The final five-column table uses design move, finding/room time lost, paired change when available, whole-floor time lost and seating cost. Missing whole-floor measurements remain explicitly unavailable; hypothesized spatial effects stay in the reading rail. It does not invent the mockup's whole-floor stop statistic for live findings that lack it. Unavailable geometry receives an explicit editor/new-plan message instead of an identical baseline passed off as a proposal.

The final migration uses shared fine-wall/pale-object drawings and hollow targets, rust additions and dashed removals, shared SVG controls, numbered observations with a locator, compact recorded replay and a full-screen suggestions workspace. The scoped source-derived system is `packages/ui/src/app/diagnosis/DESIGN.md` with its adjacent `.impeccable/design.json`. Final capture and verification evidence is recorded in `.impeccable/review/main-results-match/` and `.impeccable/review/main-results-match-verification.md`; this documentation does not close the owner's human visual gate.

## Inline comparison extension

The owner subsequently approved running comparisons, showing progress and reading actual consequences beside these drawings in the same graphic language. This is an ordinary extension of the approved surface. The incumbent scoped DESIGN.md and sidecar remain unchanged.

Select a finding and design move, inspect the geometry, then choose **Run comparison** in the reading rail. At widths up to 800px, a compact run/stop control also appears before the drawings. Progress, completed-day counts and consequences remain in this workspace. The suggestions workspace likewise places its run controls and running status before the drawing pair and consequences table. Testing alone never applies the move.

`App.tsx` owns `StudyComparisons` for the current baseline run set. Leaving the results tab does not discard its comparison or stop collecting published stages; replacing the baseline run set disposes the controller and cancels unfinished work. Comparison state is session memory, not an autosaved What-if draft. Results are keyed by proposed plan hash inside this baseline scope: switching options cannot attach one geometry's measurements to another, while identical resulting geometry can reuse its run. Only one inline comparison runs at a time. Stop retains published partial evidence; retry after a stop or error starts a replacement run for that geometry. A completed run is reused.

The proposal uses the baseline settings and seed list, retaining normal progressive stages (1, 3 and 5 days for a five-day run). The comparison requests metrics without unused heat/replay recording and uses at most two simulation lanes. Consequences include finding time lost, paired change when available, its confidence interval for multiple paired days, new ranked findings, worsened findings and seating changes. One-day evidence is directional. Changes in finding direction across published stages remain flagged as unstable, including stages published while this screen is unmounted. Pairing provenance and the untested robustness boundary remain available under Comparison evidence. A finding no longer flagged does not establish zero time lost, and missing whole-floor measurements remain unavailable.

Heatmaps and replay still belong exclusively to the existing plan's recorded day. A tested proposal remains a geometry drawing supported by comparison metrics; it does not acquire a heatmap from either the baseline or these metrics-only runs. The source check and review-capture inventory are recorded in `.impeccable/review/inline-comparison-documentation.md`. Neither that record nor this extension approves the human visual gate or establishes calibrated behavioural accuracy.

Stage-history capture waits for the baseline to reach at least the proposed stage's day count. A baseline subscription collects deferred stages even while results are unmounted; disposal removes that subscription. This prevents a faster proposal run from freezing history against an incomplete baseline.
