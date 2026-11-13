# Live workspace extension record

## Overview

Recorded from implemented source on 2026-11-11. This is an ordinary extension record, not a replacement DESIGN.md or a new token authority. The existing [results system](../../../packages/ui/src/app/diagnosis/DESIGN.md), [Seagram study system](../../../docs/design/mockups/seagram-study/DESIGN.md), app-wide DESIGN.md and sidecars remain unchanged. The [approved direction](../../../docs/design/live-workspace-direction.md) and [PRODUCT.md](../../../PRODUCT.md) establish the inherited architectural comparison world; the source establishes what was implemented. Mockup approval does not constitute owner visual approval of the migrated tool or completion of the Phase 6 gate.

The workspace extends white drawing fields, quiet controls, thin architectural geometry and adjacent evidence into Maps, Try a change, Plan & setup, three detail presentations, import confirmation and a printable review sheet. It keeps the existing simulation session and comparison machinery. This pass records the implementation without changing production code.

## Colors

The shared shell in [workspace.css](../../../packages/ui/src/app/workspace/workspace.css) uses charcoal ink (`#252e32`), muted text (`#5b666b`), dividing rules (`#d8dedf`), rust (`#b84424`), pale supporting surfaces (`#f3f5f4`) and teal (`#206875`). White remains the drawing field. Ink-filled primary and selected controls carry action; rust marks navigation, selection and geometry edits.

Local source variants remain local: Maps uses ink `#253034`, muted `#53656b`, rule `#dce4e2` and rust `#a63d23`; detail/import use muted `#566764` and rule `#dfe5e3`; review uses ink `#253035` and rust treatments around `#ad4529`/`#a94328`. These are observed extension values, not new global primitives or an instruction to duplicate them elsewhere.

[studyPlan.ts](../../../packages/ui/src/layers/studyPlan.ts) retains pale objects (`#e9edeb`), object outlines (`#96a4a0`), wall strokes (`#52615e`) and hollow white seat/desk targets. Measured field colors and legends come from the renderer. Room-stop shading has its own disclosed room aggregation; it does not locate individual blocked aisles.

**The Evidence Color Rule.** Rust identifies a drawing change; only matching completed evidence can support a performance consequence. Proposed geometry receives no baseline movement or people overlay.

## Typography

[fonts.css](../../../packages/ui/src/app/fonts.css) loads the existing local Manrope variable font (`/fonts/manrope.woff2`, weights 400–800). The workspace shell uses Manrope with Segoe UI and sans-serif fallbacks; local surfaces use Manrope and sans-serif. The shared reading base is 13px with 1.7 line-height. Maps/setup headlines are 28px/650, reducing to 24px on narrow screens. Detail headlines use `clamp(24px,2.2vw,32px)` at weight 600; intake uses `clamp(24px,2.5vw,34px)` at 600; review uses `clamp(23px,2.2vw,30px)` at 650. Headline tracking is generally `-.035em`.

Section titles use 17–18px; drawing titles and compact headings use 12–14px. Controls and body support use 11–13px; measured tables use tabular numerals. Review paper headings use 23px on screen and 19pt in print. Existing 10–11px supporting text and 10px drawing labels are recorded as dense implementation constraints, not a reusable legibility minimum. Inline SVG supplies interface icons; programme diagram labels are SVG text.

## Layout

Shared desktop gutters are 30px, drawing/control gutters typically 22px, and mobile gutters typically 16px. Rules separate regions; tables scroll inside their own containers.

| Surface | Implemented composition | Responsive behavior |
| --- | --- | --- |
| Maps | 225px question rail, flexible drawing, 300px reading rail; 580px drawing height | Reading rail moves below at 850px; at 580px questions become three compact controls and drawing height becomes 420px. The 750px table scrolls locally. |
| Detail studies | Equal drawing pair plus 322px editing/reading rail; 440px drawing height | Rail moves below at 850px; drawings stack at 580px with 340px height. Programme table retains a 650px minimum width. |
| Plan & setup | Drawing/schedule plus 370px settings rail; 570px canvas | Rail narrows to 320px at 1100px, moves before the drawing at 800px; canvas becomes 450px. Schedule retains a 580px minimum width. |
| Import confirmation | Drawing plus 370px decision rail; 600px canvas | Single column at 800px; mobile canvas is 370px with 16px padding. |
| Review sheet | White paper on pale ground with a 300px preparation rail; paired 350px drawings | Controls precede paper at 760px and drawings stack at 300px high. Print restores paired drawings, A3 landscape, 12mm margins and 90mm drawing height. |

**The Matched View Rule.** Compare geometry with common bounds and framing. [StudyCanvas.tsx](../../../packages/ui/src/app/diagnosis/StudyCanvas.tsx) and the Maps room overlay currently both call `fitView` with a 1.5m margin. This shared framing is source-observed; final mobile acceptance belongs to finish review, not to this record.

## Elevation & Depth

The new surface styles contain no shadow system. White drawings, pale rail fills, fine borders and a bordered review paper establish hierarchy. The utility menu is positioned above content with a border. No new motion vocabulary is declared by these styles. Evidence gradients are quantitative legends, not decorative elevation.

## Shapes

Drawing fields, ruled schedules and paper are rectangular. Controls use small 3–4px corners. Main navigation and detail tabs use flat underline selection; A/B labels are outlined rectangles. The low-detail programme diagram uses circles scaled by area with actual door-derived adjacency lines. Drawing edits preserve solid additions and dashed removals. Native radio buttons, checkboxes, selects and range controls retain their familiar form.

## Components

- **Navigation and controls:** shell routes retain rust underlines; selected framing/settings controls retain ink fill and white text through hover/focus. Maps uses a 2px teal focus outline with 3px offset; detail/import/review use 2px rust with 3px offset. Disabled controls reduce opacity and show a not-allowed cursor. These local focus differences are not unified by this documentation pass.
- **Maps:** [MapsWorkspace.tsx](../../../packages/ui/src/app/workspace/MapsWorkspace.tsx) connects question controls, room selection, large drawing, reading rail and room evidence table. Recorded movement and replay use one completed day. Crowd stops use matching completed room evidence and explicitly name density blocking, units and aggregation. Running, unavailable and failed evidence receive explicit text and retry controls. Detailed map routes remain available.
- **Detail studies:** [DetailWorkspace.tsx](../../../packages/ui/src/app/workspace/DetailWorkspace.tsx) presents low programme/area changes, mid room-edge changes and high furniture moves. All three retain model inputs. Programme circles share area scale across alternatives; edges represent actual connecting doors. Mid hides furniture for presentation without removing it from the simulation. High can show recorded heat/people on existing A; B remains geometry-only. Invalid, unmeasured, in-progress, interrupted, stopped and completed proposal states are named. Changing a drawing requires validation and a matched run before consequences become evidence.
- **Setup:** [SetupWorkspace.tsx](../../../packages/ui/src/app/workspace/SetupWorkspace.tsx) places the plan and schedule beside real scenario controls. Settings are drafts until Run; prior results remain associated with their executed settings. This is a settings and drawing extension, not a new simulation contract.
- **Import confirmation:** [PlanIntakeReview.tsx](../../../packages/ui/src/app/workspace/PlanIntakeReview.tsx) shows source geometry and a reasoned suggested detail level, editable radio choices, limitations, Back and Confirm & analyse. Pending confirmation disables controls; missing topology disables analysis. [planDetail.ts](../../../packages/ui/src/app/workspace/planDetail.ts) inspects stated source geometry and identified furniture/places, excludes generated assumptions, and conservatively suggests mid for partial coverage. This is deterministic source inspection, not image recognition or a confidence score. User correction changes the starting view, not available evidence. No source geometry receives an explicit programme-only message.
- **Review sheet:** [ReviewSheet.tsx](../../../packages/ui/src/app/workspace/ReviewSheet.tsx) separates an editable review note from findings and offers geometry, matching comparisons and optional recorded movement on A. Print/text retain model limits and warning summaries when provenance is hidden. Canvas captures used for print are generated from the current drawing; the sheet has no replay. Unavailable measurements remain unquantified rather than zero.

**The Evidence Identity Rule.** Plan, configuration, seed context and completed state determine which evidence can be presented together. [mapEvidence.ts](../../../packages/ui/src/app/workspace/mapEvidence.ts), [evidenceContext.ts](../../../packages/ui/src/app/workspace/evidenceContext.ts), [detailGeometry.ts](../../../packages/ui/src/app/workspace/detailGeometry.ts) and [reviewEvidence.ts](../../../packages/ui/src/app/workspace/reviewEvidence.ts) carry these boundaries. One recorded day is distinct from multi-day findings; modeled stops are distinct from calibrated real-world waiting. Low/mid/high changes presentation, not simulation fidelity.

## Do's and Don'ts

- **Do** retain source geometry, matched framing and the distinction between drawing edits and tested outcomes.
- **Do** preserve local table scrolling, keyboard states, visible run status and limitations in print.
- **Do** read the existing scoped DESIGN.md files as the visual authority before extending these surfaces.
- **Don't** transfer illustrative mockup values, movement or thresholds into live results.
- **Don't** interpret a detail suggestion, generated furniture or completed simulation as field validation.
- **Don't** turn this extension's local palette variants, dense captions or framing repair into a replacement global design system.

Asset provenance: no new raster illustration or image-generation asset was introduced. Plans are live canvas/SVG geometry; icons are inline SVG; Manrope is the existing local font. Review print images are temporary canvas snapshots of live drawings. PNGs and the PDF in this folder are verification captures, not product artwork.

Evidence checked: the five workspace stylesheets; the sampled components and helpers linked above; shared StudyCanvas/studyPlan rendering; fonts.css; both scoped DESIGN.md files; PRODUCT.md; the direction contract; and [verification.md](verification.md). The latter records desktop/mobile captures, import worker gating, real comparison/replay, print inspection, 69 focused tests and passing UI typecheck/build before the last framing adjustment. This documenter pass did not independently rerun those checks or certify the latest screenshots. Final finish review and owner visual approval remain separate.

Final verification addendum: the independent nine-file run passed 70 tests, UI typecheck and production build. The final build also includes a stable browser scrollbar gutter to preserve canvas width during layout and full-page capture. The bounded finish review accepted all scored repairs, including complete mobile floor perimeters and the Results drawing pair. Actual completed replay/comparison and the final two-page A3 export are recorded in verification.md. Owner visual approval remains separate.

Not canonized or repaired: dense 10–11px text, local color/focus variants and previously reported app-wide design-record drift remain outside this documentation-only scope. No kickers, glyph icons, hard shadows or system display faces are introduced as house rules.
