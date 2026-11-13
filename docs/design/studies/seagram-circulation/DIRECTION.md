# Recorded circulation study — development contract

This is a scoped extension of the owner-approved Seagram presentation, not a production-app change. The user requested actual simulation evidence for circulation through work areas and comparison of possible design moves. Preserve the previous paired drawings, heatmap controls, linked findings, synchronized replay and A3 sheet.

## Owner approval — 6 November 2026

Yeony approved the graphics and suggestion format ("yes l like the graphic and how it suggests"), then explicitly approved carrying the UX style forward ("carry the ux design style too. this is much better"). This study is the reference for future results screens and review sheets: drawings first, matched comparisons, findings linked to spatial evidence, simple layer/replay controls, and visible consequences and uncertainty. Preserve the visual language and interaction approach together. This approval does not endorse either tested table removal or establish simulation accuracy; it does not advance the production phase.

## Direction contract

**THESIS:** Let a design comparison reject an unsupported intervention. Draw actual routes and modeled stops, compare targeted versus broader clearance, and keep seating cost visible.

**OWN-WORLD:** Inherit `docs/design/mockups/seagram-study/DESIGN.md`: white architectural fields, charcoal outlines, orange edit marks, shared teal/amber heat and local Manrope.

**STORY:** Identify the north work-area circulation issue, inspect two clearance moves, compare results and costs, then retain the existing layout when the evidence does not support change.

**FIRST VIEWPORT:** Existing versus selected variant plans, clear actual-record provenance, common heat legend and replay clock, adjacent plain-language findings. Comparison table follows; warning stays visible.

**FORM:** Precisely specified extension of the owner-approved architectural comparison. No new concept seed or visual-world selection; new-work.md's narrow-extension exception applies.

**FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Evidence contract

Production sim-core frozen to `engine.mjs`, SHA-256 in build.json. Exact app scene configuration (`scenes.ts` arch540-a) except headless execution and seed identity: office day, one person per desk, 0.25 m walk grid, 07:00–19:00. Five seeds 1–5 for each of three plans. All paired generated-population hashes, config hashes and build hashes must match. Plans keep all 91 desk targets, room boundaries, doors and other structural information. B removes two north informal tables and eight seats; C removes four and sixteen seats.

Held time uses the production HeldRecorder cadence (0.5 s); independent room and heat observation is read-only. Through-visits are explicitly defined sampled metrics, not event-log counts. Heat is a five-seed daily mean on common absolute bands. Replay is seed 1's recorded one-second trajectories at the same actual time in both options, with stationary intervals. No scripted paths are included. Replay window selection is deterministic and disclosed. 95% intervals show seed variation only. The 30-second gridlock escape warning limits interpretation of absolute stop times.

The initial 0.5 m/default-occupancy diagnostic is preserved as `initial-default-scenario-*` and is excluded from all study results. New runs match the existing UI scene. No model, production UI, phase gate or approved fixture is changed.
