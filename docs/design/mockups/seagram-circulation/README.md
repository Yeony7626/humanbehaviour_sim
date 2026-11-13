# Seagram circulation presentation

Scoped extension of the [Seagram design system](../seagram-study/DESIGN.md), implemented by importing its `study.css` and applying `circulation.css`. The incumbent DESIGN.md remains unchanged; this extension does not establish a new visual world or require a new token sidecar.

## Open the study

Serve the repository through a local HTTP server, then open [index.html](index.html) for the interactive comparison or [review.html](review.html) for the A3 landscape sheet. Both load [results.json](results.json) through `circulation.js`; opening them directly as local files can prevent evidence loading. The sheet selects B or C; `review.html?option=both` opens C.

The exported [one-page A3 PDF](../../../../output/pdf/seagram-circulation-study.pdf) shows option B drawings and the comparison of all three layouts. The [study evidence README](../../studies/seagram-circulation/README.md) owns definitions, archived runs, uncertainty and reproduction commands.

## Design continuity

- White architectural drawing fields, charcoal outlines, orange removal marks and teal/amber heat retain the incumbent palette. Green provenance surfaces and the amber numerical warning are local semantic treatments.
- Local Manrope, fine rules, flat surfaces, small rounded controls and inline SVG icons retain the established materials. The interactive headline is 28px, dropping to 25px and 23px; body copy remains 13px. The reading heading is 16px and the comparison heading 18px.
- The **Matched View Rule** continues: existing and selected layouts share focus and a replay clock. The **Shared Scale Rule** continues with this study's quantities: 0–0.5, 0.5–2 and above 2 person-minutes per 1 m² cell, across five-seed daily means. The incumbent illustrative journey-count thresholds do not describe these records.
- A 322px reading column accompanies equal plan panels, becomes 270px at 1100px, then moves below at 800px. Plans stack at 520px. Comparison tables scroll within their own container on narrow screens; print removes the minimum table width.
- Case buttons, a heat-quantity selector, seating-cost comparison and the persistent gridlock warning extend the existing controls and evidence pattern. Replay uses actual seed 1 trajectories at 1×/4×/12×; findings restore a common focus and recorded moment. Sheet frames explicitly disclose enlarged people and faded heat.

The original mockup's illustrative-evidence language remains correct for that mockup. This extension instead identifies actual production-engine records, while keeping “not field-validated” visible. Neither table-removal option demonstrates a reliable reduction in north-area stop time across the five matched seeds. Repeated 30-second gridlock escapes limit interpretation; the comparison leaves the existing layout a valid choice.

## Review record

The finish reviewer returned **SHIP**. Desktop, mobile, sheet, sheet-mobile and print captures are archived under `.impeccable/review/seagram-circulation/` at the repository root. The handoff reports browser checks passing for replay, case choice, heat quantity, shared focus and mobile overflow, and `check.mjs` passing for all 15 paired runs. These are study checks, not production phase gates or field validation.

Documentation checked `circulation.css`, inherited `study.css`, `circulation.js`, both HTML entry points, the incumbent DESIGN.md, PRODUCT.md and the study direction/evidence records. No production code, phase gate, incumbent design file or global sidecar was changed by this documentation pass.

Not canonized or repaired: inherited dense captions and this sheet's 8–10px supporting print text remain local readability limitations; enlarged replay actors remain a disclosed representation choice, not a simulation-scale standard. Local status colors and layout overrides are not promoted to global tokens.
