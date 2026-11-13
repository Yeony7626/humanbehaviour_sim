# Main tool workspace migration

Owner approval: 2026-11-10, “yes i like this. apply these mockups to the main tool too, keeping the same graphic and ux style and connecting them to the actual simulation”. Subsequent instruction: automatically identify low/mid/high after receiving the plan, ask for confirmation, then analyse.

Mode: Operate / Read. Phase 6 communication rework; no phase transition, core model or contract change.

THESIS: Draw a possible change, measure it against the same scenario, and keep consequences beside the drawing.

OWN-WORLD: Preserve the approved Seagram reference: local Manrope, white drawing fields, thin charcoal walls, pale furniture and hollow seats, rust edits, small SVG icons, restrained controls and ruled comparison tables.

STORY: Import and review source interpretation; confirm the suggested stage; inspect plan and people settings; locate movement or modeled crowd stops; edit geometry in the appropriate detail view; run a matched comparison; share drawings and measured consequences with a review note.

FIRST VIEWPORT: Maps has a question rail, large plan and room reading. Change/detail studies pair existing and proposed drawings with editing and actual run controls. Setup places the drawing and room schedule beside real settings. Import confirmation presents the source drawing beside a short explanation and a confirm action. Review export is a drawing-led paper sheet with a separate preparation rail.

FORM: Ordinary extension of the approved world. No concept seed, as recorded in the inherited Seagram direction and tool-workspace-direction.md. Owner explicitly asked to carry that system into the tool. Mockups are visual references, never live evidence sources.

## Authority and quality bar

Reference: `mockups/tool-workspace/` and `.impeccable/review/tool-workspace/` desktop/mobile captures. Incumbent design records: `mockups/seagram-study/DESIGN.md` and `packages/ui/src/app/diagnosis/DESIGN.md` from repository root.

Retain drawing-first compositions at desktop and mobile, meaningful thin-line icons, consistent typography and colors. Controls stay close to drawings; wide schedules/tables scroll locally. Print retains readable model limitations. Existing detailed maps, editor, 3D views and validated import workflows remain accessible.

## Live evidence contract

- Use the current RunSession, SeedSet and WhatIfCtl, not archived mockup JSON. Every result remains scoped to its plan, configuration, seeds and build.
- Recorded movement/replay belongs to the completed replay day. Room stop shading uses measured density-held person-minutes per room/day and does not claim cell locations.
- Proposed geometry receives no baseline heatmap or people overlay. Its numeric consequences come from its matched comparison. Pending, cancelled, error and geometry-only states remain explicit.
- Low/mid/high are plan-detail presentations, not simulation fidelity. Geometry edits use existing validation and worker runs. Merely switching views does not remove hidden model inputs or invent a bubble-to-route engine.
- Stage suggestion inspects stated source outlines, doors, furniture and places. Generated places/layouts do not establish source detail. Partial furniture coverage suggests mid conservatively; users may correct the suggestion. Confirmation does not create missing topology; required geometry/connections/arrivals remain explicit.
- Imported plans do not start analysis until confirmed. Returning from confirmation preserves import corrections.
- Settings are drafts until Run. They apply to both replay and multi-day runs. Previous results remain labelled and cannot be paired with different settings.
- Review notes are separate from findings. Model limitations remain in print/text when optional provenance is hidden.

FINISH: Focused behavior tests, independent read-only review, bounded desktop/mobile/print inspection, fresh finish review and documentation. Owner visual approval of the migrated tool remains separate from approval of the mockups.
