# PDF detection and review validation

Work requested by Yeony; current phase remains Phase 6. This record does not close the owner’s visualisation or face-validation gates.

## Source and scope

Local source: `36472-1._architectural_final.pdf`, SHA-256 `15aef3f62a97d1c5cd312475c12c787fd29efbbe64e0d2e9064e517da1450f76`. PDF content was not uploaded. Page 4’s left first floor is the initial development case. Page 6’s left fifth floor failed the first frozen evaluation and subsequently became a development case. Page 7’s left seventh floor was independently annotated before the next evaluation.

References are provisional agent annotations of the original drawings. They are not architect-approved ground truth. All cases share one building and CAD drawing conventions; no result establishes accuracy for other drawings or scans.

## Detection approach

The browser preserves compound PDF paint paths, layers, transforms and clipping before classifying filled wall strips, supported outline pairs, glazing, columns and door swings. Room enclosures are constructed from those boundaries. Generic door-gap bridging is off for this vector path: a narrow open passage is not automatically partitioned. Nearby raster axes are registered to supported wall centre lines within the existing 0.25 m drafting tolerance; small offsets can therefore be simplified and still need review.

Furniture uses separate layer-based footprint extraction. A subsequent review step keeps contained objects, registers only tiny raster overshoots to a unique room (at most one analysis pixel and 1 cm, with no more than 2% area change), and withholds thin room-conflicting strokes supported by wall/opening evidence. The UI reports these changes and preserves original suggestions through Undo. This is a heuristic review aid, not object classification. It does not infer chair capacity, activity destinations, furniture models or heights. Room uses, vertical access and imported footprint heights require review. Scanned PDFs retain the image-analysis fallback and its more limited suggestions; the supplied vector PDF does not validate scan accuracy.

Unnamed enclosures on a labelled drawing remain unresolved rather than automatically becoming rooms. This matters for shafts and service spaces. Blue wall evidence is an inspection overlay; accepted room outlines and furniture footprints determine the current simulation geometry.

## Findings retained during development

- Initial page-4 crop clipped exterior columns; corrected using the original sheet without changing reference polygons.
- Filled floor regions with furniture cutouts were previously confused with wall geometry; compound paints now remain grouped.
- Door swings supply provisional thresholds, including double leaves. Imported openings are projected onto shared room boundaries and remain reviewable.
- The first page-6 run recovered only one named room. It exposed outlined columns and short jambs omitted by the initial classifier. That failed output remains `after-page6-v1.json` in the local comparison folder.
- Two valid chair footprints failed area-based containment because the core triangulation overcounted a concave polygon. The UI adapter now tests containment directly by splitting edges at room-boundary intersections. The core package was not edited. Benchmark polygon intersections use their own exact integration instead of the affected helper.
- A first-floor furniture footprint straddled a reconstructed wall because the reconstruction followed a nearby column/hinge axis. Registering shared axes back to the supported wall line fixed the import without removing the footprint.
- The frozen v2 detector recovered all five clear rooms on previously unused page 7. Full import then exposed two page-6 structural strokes on furniture layers and a page-7 cabinet overshoot of 3.455 mm. These failures are retained in the original import reports. The later furniture review step withholds only those two page-6 strokes and adjusts one page-7 footprint, reducing its area by 0.102%. Page 7 is therefore an unseen-at-freeze room-recognition check, not an untouched test of the final complete import pipeline.

## Exactly two UX review/fix loops

These were simulated agent reviews, not recruited users or human architects.

| Loop | Independent perspectives | Findings acted on | Verification |
| --- | --- | --- | --- |
| 1 | First-time user; architect | Manual crop while area analysis runs; full-sheet scale view; separate Rooms/Access/Furniture inspectors; preserve suggestions; persistent readiness actions; explicit floor access; safe bulk programme assignment; source/model visibility | Focused interaction tests and actual-PDF desktop/mobile checks |
| 2 | First-time user; independent architect | Persistent validation issues with correction links; interior room labels; named and selectable door connections with widths; hide inactive creation fields | 12 interaction/helper tests and actual-PDF desktop/mobile confirmation; no browser errors or mobile overflow |

The main studio navigation contains Design review and Replay. Comparison opens through Design review → Explore more tools → Compare with another plan.

## Scoring rules

Room polygons use one-to-one matching at intersection-over-union ≥0.5. Major-wall recall uses 0.12 m proximity and a 10° direction limit. Wall references are a declared subset, so unmatched lines are unscored rather than automatically false positives. Desk groups use union-area coverage, with ≥80% coverage reported separately; chairs use one-to-one footprint matches. Description-table false detections are checked separately. Counts alone are not accuracy.

## Functional checks

| PDF page | Clear rooms matched, before → frozen v2 | Major-wall recall, before → v2 | Extra named rooms after | Final retained furniture |
| --- | --- | --- | ---: | ---: |
| 4, first floor · development | 0/4 → 4/4 | 93.2% → 96.9% | 0 | 46 |
| 6, fifth floor · development after failed v1 | 1/6 → 6/6 | 85.7% → 96.2% | 0 | 44 |
| 7, seventh floor · unseen at v2 freeze | 1/5 → 5/5 | 92.0% → 96.5% | 0 | 55 |

Mean matched room IoU is 99.5%, 98.4%, and 99.2%, respectively. Each floor leaves one unnamed enclosure unresolved. Before-wall figures score raw line candidates that the previous app withheld; they are not a claim that those lines were displayed as confirmed walls.

Furniture completeness remains a limitation: desk/table area coverage is 99.5%, 70.2%, and 82.1%; chair matches are 25/26, 20/25, and 35/39. Neither the new wall/room detector nor the later furniture reconciliation improves those coverage figures. Missing and grouped objects still need review. No global furniture or wall precision is claimed from these subset annotations.

All three reviewed drafts pass plan validation with all retained objects and 3, 6, and 4 internal door connections. No named room is disconnected in the threshold graph. Test assumptions: upper floor; stair at page-pixel `[330,500]` (page 7 `[330,510]`), 1.2 m width and 3.6 m rise; explicit corridor/WC/cellular/open-plan/meeting programmes; furniture height 0.75 m; seed 11; 0.25 m walk grid. These are test inputs, not facts recognized from the PDF or behaviour calibration.

One-hour runtime checks complete on each floor. Default population produces two actors on page 4, one on page 6 and none on page 7 in that interval; completion alone is not movement validation. Independently, the actual page-6 production UI completed import, review, opening, and a full 07:00–19:00 Draft run: 432,001 steps, one actor arriving/departing, two trips and 24.11 m travelled. This is a functional smoke check, not a realistic occupancy or behaviour validation. Small footprints that contain no 0.25 m walk-grid cell centre are reported by the core and do not block walking at that resolution.

The independent test agent verified typechecks, production build, 263 focused PDF/import/UI tests, a final 25-test furniture/import scope, selected replay/comparison/export/worker and determinism checks, the render gate, and the Rhino threshold analyzer. The PDF browser suite passes 9/9 after updating non-gate navigation selectors to the two-loop layout. Optional comparison navigation/performance passes: 229 ms return to Design review, two canvases left active, results preserved. This is a scoped regression run, not a new full 75-line Phase 6 gate. The owner’s human visualisation/face-validation gate remains open.

The full page-7 production run also generated zero people. A final functional presentation fix now says **No people were simulated**, asks the user to check room uses/capacity/arrivals, and states that movement, queues and interactions were not tested. It preserves geometry findings and distinguishes missing records or residents with no arrival events from an empty population. Two regression tests, typecheck/build and saved-page-7 browser reload pass. This warning does not change or repair the generated population.

## Remaining furniture issues

A read-only source investigation reproduced the frozen outputs and identified a specific future fix: `joinedDescriptionGrid` scans all ink inside a component's bounding box, so a disconnected finish-label grid can cause a desk/wall component to be withheld. Other limitations include a chair placed on a structural CAD layer, several chairs merged with desks or adjacent chairs, and open outlines represented as thin strokes instead of complete furniture surfaces. One unmatched chair is present but below the fixed IoU threshold; unmatched references are not all absent objects. These findings are recorded, not silently corrected in the frozen benchmark. The owner subsequently approved direct Rhino-to-web input, with PDF retained as a reviewed fallback.

Local before/after artifacts, exact scores, source hashes and preserved failure evidence are in `.playwright-mcp/detection-v2/`; open its `index.html` through the local Vite server. `freeze.json` and `after-page6-v1.json` preserve the initial failure; `freeze-v2.json` and `manifest.json` identify the room-recognition evaluation. No source PDF contents were sent to an external service.
