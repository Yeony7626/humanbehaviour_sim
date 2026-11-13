# Tool workspace mockups

Eight linked interactive mockups extend the approved Seagram architectural comparison style. Start at [the catalogue](catalog.html), served over HTTP from the repository root. Local preview: <http://127.0.0.1:8767/docs/design/mockups/tool-workspace/catalog.html>.

| Screen | Route | Interaction |
| --- | --- | --- |
| Maps | [Maps](index.html?view=maps) | Switch recorded movement, modeled stops and replay; choose an archived option and work area; inspect matching room evidence. |
| Try a change | [Change](index.html?view=change) | Compare existing and western/both-aisle table removals; inspect seating costs and recorded differences; preview run and stop states; keep the existing arrangement. |
| Plan & setup | [Setup](index.html?view=setup) | Inspect source geometry, programme, occupancy and run assumptions; edit and review a local draft. |
| Programme diagram | [Low detail](stages.html?stage=low) | Adjust washroom area and schematic service distribution while conserving total programme area. |
| Unfurnished plan | [Mid detail](stages.html?stage=mid) | Adjust a corridor-width target and inspect the area required by the conceptual wall move. |
| Furnished plan | [High detail](stages.html?stage=high) | Compare archived furniture-removal geometry, measured heat and paired results. |
| Import & interpretation | [Import](handoff.html?view=import) | Select an example detail level, confirm assumptions and continue to the corresponding study. This is an example flow, not a new file importer. |
| Review sheet & export | [Report](handoff.html?view=report) | Choose a drawing pair, edit a note, toggle optional provenance, download a text summary or print an A3 sheet. Model limitations remain visible. |

## Evidence and limits

The source is [seagram-circulation/results.json](../seagram-circulation/results.json): the archived table-removal experiment, with three cases and five matched seeds. It is distinct from the later live screen/partition experiment. The live experiment's figures must not be attached to these drawings.

Replay uses 181 recorded frames covering 10:03:20–10:06:20, with interpolation between eligible moving samples. Heatmaps show recorded five-day means, using shared 0–0.5, 0.5–2 and >2 person-min per 1 m² cell bands. Repeated gridlock escapes limit interpretation of modeled stops; these are not calibrated real-world wait times.

Low-detail area totals and mid-detail geometry calculations derive from the source plan, but their arrangements are illustrative concepts without simulated movement outcomes. Test-brief downloads record assumptions, not results. Higher plan detail does not establish higher simulation accuracy.

Prototype run states do not execute a simulation. Setup changes remain unapplied local drafts and do not alter archived measurements or the live tool. The live-tool link opens the application without transferring draft settings. Report printing calls `window.print()` with A3 landscape CSS and 10 mm margins; no PDF is generated automatically.

## Design and implementation

[The direction contract](../../tool-workspace-direction.md) carries the inherited no-concept-seed rationale. This is an ordinary extension of the approved world. [The incumbent mockup system](../seagram-study/DESIGN.md) and [scoped production results system](../../../../packages/ui/src/app/diagnosis/DESIGN.md) remain unchanged.

`workspace.css` imports `../seagram-study/study.css`; `stages.css` and `handoff.css` extend it. `plan.js` renders archived SVG geometry, heat and actors. `workspace.js`, `stages.js` and `handoff.js` own their respective interactions. The catalogue shares the stylesheet.

The extension retains local Manrope, white drawing fields, fine charcoal walls, pale furniture, hollow seats, rust intervention marks, inline SVG controls and ruled evidence tables. Desktop rails sit beside drawings; narrow layouts stack comparisons and keep tables within local scroll regions. Supporting 11 px text is an observed density constraint, not a new minimum-size rule.

## Verification and approval

[Verification](../../../../.impeccable/review/tool-workspace/verification.md) records independent data checks, browser interactions and desktop/mobile captures. [Finish review](../../../../.impeccable/review/tool-workspace/finish-review.md) records the initial review and the same reviewer's bounded confirmation that the two requested corrections were resolved. Its final disposition is ship within that scope; it is not owner visual approval.

These are separate mockups. No production migration or Phase 6 gate is certified. Yeony's human legibility approval remains open.
