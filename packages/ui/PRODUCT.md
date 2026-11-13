# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Yeony, an architectural designer in Vancouver, reviewing office, residential and mixed-use floor plans.

## Product Purpose

Use movement, dwell, route choice and interaction evidence to decide plan and floor-plate form. The five goals in ../../docs/00-goal.md govern each design change. The UI communicates results from the existing deterministic worker pipeline.

## Operating Context

Desktop architectural review, with responsive navigation and inspection on smaller screens. Show the finding, its location and a concrete design move together; keep the underlying evidence accessible.

## Capabilities and Constraints

The owner approved the interactive white landing and simplified studio mockups on 2026-10-29. Landing uses a real, frozen, scripted eight-minute simulation recording from ARCH540 Option A; it is labelled as a recorded example and does not start a full analysis. Studio findings, comparisons, uncertainty and exports remain live. Pixel guides provide authored navigation prompts, not model-generated recommendations. No simulation contracts or phase gates change.

## Product Principles

- Start with the user's own plan. Review one plan by default; A/B comparison is an optional feature when the user has an alternative. The supplied ARCH540 A/B layouts are development examples, not a required workflow (owner clarification, 2026-10-29).
- The actual plan is the visual subject.
- Professional and precise, with small playful pixel characters.
- White backgrounds, spatial evidence first, secondary details disclosed on demand.
- Preserve semantic data colors and provisional or confidence labels.
- Top-down people in plan; full-body people in 3D.

## Plan Entry

“Open your plan” is available from the landing page and studio. PDF intake accepts exported and scanned drawings locally, one page at a time. On a busy sheet, the app suggests plan areas from linework while suppressing regular schedules, borders and note boxes. Users can choose a suggestion, adjust its bounds or use the whole sheet. After calibrating a known distance, the app suggests wall centre lines and room outlines within that area. Users accept and correct those outlines, assign programmes and mark doors and street or vertical access. Corrections include moving shared corners, merging or splitting rooms, removing false outlines and adding missing spaces, with undo. The reviewed geometry passes through the existing plan.json loader before opening the studio; a prepared JSON can also be opened directly. Saved geometry is kept in this browser and can be downloaded as plan.json. The PDF itself is not retained after leaving intake.

Detection first uses PDF drawing geometry: compound paint paths, layer evidence, clipping, filled/outlined walls, glazing, columns and supported door swings. It reconstructs predominantly orthogonal enclosures without blindly closing narrow open passages. On labelled plans, unnamed enclosures remain unresolved for review. Where usable vector enclosures are unavailable, image analysis supplies more limited suggestions; its adjustable doorway-gap setting applies to that fallback. Spaces below 2 m² and spaces with substantial interior holes can be omitted. Angled, curved, cluttered or poor scans may need manual correction. Suggestions are provisional. Detected rooms require programme confirmation; entry connectivity and final geometry confirmation remain mandatory.

Room names are matched by their position inside the suggested outlines. Exported PDF text is read directly; rooms without names trigger local English OCR of the selected area. Recognition assets ship with the app and drawing data is not uploaded. Label reading can be skipped without discarding geometry. Names, room numbers and clear programme suggestions remain editable; generic “Office” does not imply an open or cellular layout. Notes, dimensions and area annotations are filtered, but incidental text, repeated grids and mixed raster/vector sheets can still confuse these heuristics. Users must review the selected area, names and programmes before running.

For layered PDFs, furniture and object layers are rendered separately from room analysis. Their connected outlines become provisional footprints, preserving concave shapes. Furniture/fixture layers and generically named OBJECT layers are initially selected as candidate sources; users can change the selection. Regular miniature description grids are excluded; a grid touching furniture can cause the whole ambiguous group to be omitted. A review step preserves contained objects, corrects very small raster overshoots within explicit bounds, and withholds thin room-conflicting strokes supported by structural evidence. It reports changes and offers Undo to restore original suggestions. Objects can be renamed, typed, moved, reshaped, removed or added manually. Scans and flattened PDFs have no layer-based furniture extraction and use the manual furniture tool.

Reviewed footprints become existing plan.json obstacles and appear in plan and 3D. Object type and height are not inferred; height starts at an explicit editable 0.75 m assumption. Programme defaults still supply occupancy and destinations. Estimated destinations inside furniture are removed; they do not draw additional invented desks or chairs beside imported footprints. Actual seating positions are not recognized. Unconfirmed drawing edits are not autosaved. No simulation schema, worker contract, phase gate or research calibration claim changes.

The supplied 36472 architectural set exposed failures not covered by the original synthetic tests: furniture cutouts in structural fills, mixed OBJECT layers, outlined and hatch-only columns, and shared wall/furniture stroke weights. The revised detector matched 4/4, 6/6 and 5/5 clear room enclosures on three floors against provisional independent agent annotations, with approximately 96–97% major-wall recall. The first two floors were development cases; the third was unused before the room detector froze. Later furniture reconciliation means the final complete pipeline is not an untouched holdout result. Furniture completeness remains partial: desk/table coverage is 99.5%, 70.2% and 82.1%, and chair matches are 25/26, 20/25 and 35/39. These same-building results do not establish general PDF, scan or behavioural accuracy. See PDF-DETECTION-VALIDATION.md for exact scope, retained failures and functional checks.

## Rhino Connection

The landing page and studio offer a Rhino connection alongside file import. A local read-only connector runs inside Rhino 8. Pair with its private link, choose a mapped floor, sync into a review, then explicitly choose **Open and run**. Sync alone starts no simulation and never replaces the current saved plan. Room uses and capacities remain editable. Resync preserves native object IDs; changed geometry produces a new plan hash. A failed connection leaves the last opened plan available offline. Pairing credentials are held in memory and are not stored with plans.

The adapter reads explicitly mapped room outlines, thresholds, furniture and targets. It also derives spaces and door thresholds from supported architectural solid branches with Floor, Ext Walls, Partition, Doors and Windows layers. The owner's Level 3 Offices model yields five spaces and four physical doors from native horizontal sections. Source trim edges define the floor; bounding boxes are not substituted for geometry. Unsupported geometry and spaces with interior holes are reported explicitly. General Brep/mesh furniture still requires reviewed footprint geometry; furniture is not inferred from the architectural shell. Setup and exact supported geometry are documented in `../../tools/rhino/bridge/README.md`.

Review stages geometry even when the source has no arrival access or room programmes. Users select rooms and doors on the plan, edit room labels/uses/destination capacity/density, correct/add/remove door thresholds, and explicitly place an upper-floor stair/lift arrival. Invalid edits retain the previous valid draft. Open and run requires reviewed access and a reachable occupied programme with usable destinations. Office density and scenario factors determine population; destination capacity is not a headcount promise. Estimated targets do not draw furniture absent from the native model.

Independent geometry checks match the five rooms and four doors against the original file. Actual saved-file and live Rhino HTTP/browser integration pass through review and the existing worker: two test office occupants arrive, move through modeled doors and depart; a separate scripted route probe crosses all four physical doors without intersecting original wall/frame material. These are technical checks with labelled occupancy/access assumptions, not calibrated behavioural predictions. Same-file resync, changed-copy resync, offline recovery and source preservation pass. Live unsaved edits also appear on sync, preserve source door identities and run after explicit review. Temporary edits in the separate Rhino test document were restored and checked against its full 22,471-object fingerprint; the original file was not saved or changed. See RHINO-CONNECTION-VALIDATION.md for evidence and limits. This is not a Revit implementation or a completed human visual gate.

The separate `0403 final model.3dm` Level 3 selection uses an explicit material-layer/slab/door profile, including detached transformed blocks. It yields five spaces and one 1.92 m double-leaf doorway. Open surfaces and drawing guides are accepted only when their actual sections are outside the selected floor or already covered by verified solid material within source tolerance. Three spaces have no modeled doorway; the owner confirmed on 2026-10-31 that these doors have not been modeled, and they remain flagged. Saved-file review and a two-space browser simulation pass. The owner chose saved-file review for now and deferred live recovery for this source; unsaved Rhino edits are not included. This is not whole-floor circulation validation. See FINAL-MODEL-LEVEL3-VALIDATION.md for assumptions and evidence.

The Revit 2026.5 connection reads Snowdon Towers natively and stages full L3 / New Construction for review: 15 authored room sections plus three enclosed-space proposals, with 13 doorway proposals (including owner-confirmed ordinary door 308A) and a native trash-chute service marker. Native floor/wall sections recover the two washrooms and vestibule; owner annotations supply their uses. Unreadable structural bounds veto affected proposals and added door passages. Source geometry automatically supplies three stair and two lift arrivals, with editable parameter assumptions; native elevator-door evidence also resolves both shaft roles. Stair points remain inside supported landings so routes still cross their doors. Source names prefill clear uses; generic office layout remains a review item. Units default to open plan / zero bedrooms unless source information establishes a count, with optional correction. Unit 204 is upper-storey context entered on L2, without a duplicate L3 household or entry demand. Missing internal doors can be previewed by choosing two rooms, width and one wall click, then applied. All automatic arrivals and three recovered spaces are reachable in the actual core grid under recorded test assumptions. A scoped Office 301/Stair S1 live-browser test completed five simulated days with four test occupants arriving and departing. Full-floor mixed-use behaviour, broader floor support, clear door passage and actual ground/site-entry detection still need validation. This does not inherit the Rhino connector's unsaved-edit test claims. See REVIT-CONNECTION-VALIDATION.md for evidence and limits.

## Source of Truth

The owner approved carrying the Seagram mockup's graphic language into results and design suggestions on 6 November 2026, then explicitly requested matching its icons, typography, colours, map rendering and table columns. These surfaces use white architectural comparison drawings, Manrope, fine rules, pale objects, rust edit marks and shared SVG controls. Recorded evidence, untested geometry and unavailable measurements remain visibly distinct. The scoped system is recorded in `src/app/diagnosis/DESIGN.md`; this approval of direction does not close the finished UI's human visual gate or replace unrelated app-wide design rules.

../../docs/00-goal.md, ../../docs/spec.md, ../../docs/03-review-log.md and ../../docs/04-decisions.md retain authority. Design documentation records presentation only; it does not approve a phase gate.


Level 1 supports separate ground reviews for Snowdon's cafe/park and retail blocks. Native entries and recovered internal spaces stage for review, with nominal storefront proposals clearly identified and two modeled cafe sills retained as76.2 mm steps. Public visit studies use editable arrival rate, dwell and duration through the existing scripted-actor contract. The cafe and retail browser replays were verified with10/20 customer visits, people/trails/door totals; actual-model deterministic tests pass on all three ground levels. This is a scenario study rather than calibrated customer prediction: kitchen/purchase queues, outdoor seating inference and inter-block movement are not included. Reviewed settings persist into the studio instead of falling back to an empty office run.
