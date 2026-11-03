# Original-drawing reference: architectural final PDF

These are **provisional, manually reviewed agent annotations**, not owner-approved ground truth or a phase gate. They were drawn from the original PDF raster, without examining the new detector's outputs. They must not be described as measured detector accuracy on independent projects.

Source: `C:/Users/yeoni/Downloads/36472-1._architectural_final.pdf`.

| File | Drawing | Role | Scored enclosures | Major boundary segments | Desk / table groups | Seats |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `architectural-final-page-04-left.json` | Page 4, left First Floor | Development | 4 | 17 | 11 | 26 |
| `architectural-final-page-06-left.json` | Page 6, left Fifth Floor | Development after failed v1 holdout | 6 | 19 | 11 | 25 |
| `architectural-final-page-07-left.json` | Page 7, left Seventh Floor | Unseen at v2 freeze; same-building evaluation | 5 | 17 | 5 | 39 |

## Coordinates and calibration

All points are full-sheet pixel coordinates with the original page scaled to **1800 pixels wide**. This is not a cropped coordinate system. `crop` provides the evaluation viewport, not an origin shift. `metresPerPixel` comes from the printed overall **13.33 m A–D grid** span: 571 image pixels, approximately 0.023345 m/pixel. Grid points and the original dimension are retained in `calibration`. Raster annotation precision is approximately a few pixels; wall evaluation tolerance is 0.12 m.

## What a room means here

Score `rooms` with `certainty: "clear"`. A door opening is closed across its threshold to bound its adjacent rooms, but an open functional division is not an invented wall.

On **page 4**, the upper Pool Office, Secretary, and lower Pool Office are connected: both horizontal dividers end before the west edge of those zones. Their three labeled subzones have `certainty: "uncertain"` and `inferredFunctionalBoundary: true`. The clear `office-suite-union` polygon replaces all three for enclosure recall. Do not count the union and its subzones together. The other clear rooms are Toilet, Office, and connected circulation/stair.

On **page 6**, Deputy Director office, Director Secretary, and Pool Office have separating boundaries and door thresholds. The six clear polygons are suitable for enclosure recall.

On both pages, Emergency Exit, Corridor, and the stair landing are connected; they are one circulation enclosure. The stair is included in that enclosure. The elevator shaft is excluded. Toilet stall partitions and bathroom fixtures are not separate rooms. “Toilet” is an inferred category from the drawn WC fixtures; unlike the other room names, it is not a standalone printed room label.

## What furniture means here

The list covers all clearly recognizable desk/workstation groups and chair footprints within the selected floor. Shared desk islands are one polygon with `stationCount`; do not compare their group count directly with a detector that emits each desk separately. Chairs are one item each. Cabinets, sinks/WCs, computers and loose equipment are outside the scored furniture categories. A deputy director sideboard appears as a desk-shaped work surface with zero stations.

Use spatial union/coverage for desk groups and one-to-one footprint matching for seats. Approximate hand-entered outline coordinates must not be tested for exact vertex equality. A high furniture count is not evidence of correctness: `negativeRegions` explicitly identifies description tables that must not become room or furniture candidates, and an elevator shaft excluded from room/furniture classification.

## Wall scope

Walls are the major non-passable room boundaries, including windows. Door openings are excluded. Columns are incorporated in those continuous boundaries; small bathroom stall partitions, desk edges and hatch strokes are not wall targets. This is a declared subset, so recall is meaningful for these segments. Whole-floor wall precision additionally needs false-positive checks against furniture and sheet annotations; unannotated details are not automatically false positives.

## Visual verification

Original renders and reference overlays are in `.playwright-mcp/detection-v2/truth/`:

- `original-04.png`, `original-06.png`: original 3600-pixel-wide renders.
- `left-4.png`, `left-6.png`: original left-floor inspection crops.
- `page-04-{rooms,walls,furniture}-reference.png` and page 06 equivalents: manual annotations over the original drawing.

The construction script there records hand-entered coordinates and does not read detector results. Page 6 was the first same-building holdout and became development after its failed v1 result; the history below preserves that distinction. Page 7 was unseen when v2 was frozen. None of these pages validates recognition of scanned drawings or other drawing conventions.

## Crop correction — 2026-10-30

An original-sheet visual check showed that the first evaluation crops ended near the perimeter wall centreline and cut off projecting column halves. The crop metadata was expanded to contain the full outer wall/column extents plus a small margin. No room, wall, furniture, negative-region, calibration or other annotation field changed. Detector output was not used for this correction.

Updated file SHA-256 hashes:

- `architectural-final-page-04-left.json`: `f0faec8536c66baf393ac920be0c710a2e3033f2ce3f76fe68462709e50b182f`; crop `{"x":170,"y":220,"width":625,"height":620}`.
- `architectural-final-page-06-left.json`: `fdab115b99e408461e231d0bd14a40cab2d017af5cd0bad458cabba5f5699a61`; crop `{"x":125,"y":200,"width":635,"height":615}`.

## Validation provenance update — page 7, 2026-10-30

Page 6 was first evaluated as a same-building holdout. After that evaluation failed and its results were examined for further fixes, it became a development case for the next detector version. Its original annotation file remains unchanged; its earlier `split` value records the first evaluation role, not continued independence during later iterations.

The new `architectural-final-page-07-left.json` reference was independently drawn from the original PDF before any page 7 detector output was generated or inspected. The original title is **SEVENTH FLOOR PLAN (MEETING ROOMS)**. The eighth-floor drawing on the right is excluded. Page 7 was selected after the page 6 failure, so this is an additional unseen same-building validation case, not a preregistered random sample or external-project validation.

- Five clear enclosures: Toilet, Office, Pool Office, Meeting room, and connected Emergency Exit / Corridor / stair landing. The elevator shaft and toilet stalls are not separate rooms.
- Seventeen major boundary segments, including glazing and excluding visible door gaps. Minor stall partitions remain unscored; unmatched predictions are not automatically false positives.
- Five desk/table groups and 39 individual seats. Meeting room has 29 chairs, Pool Office has eight, and Office has two. Cabinets, sanitary fixtures, computers and the display board are excluded from furniture scoring. Desk groups use spatial union/coverage; seat footprints use one-to-one overlap.
- Full-sheet coordinates at width 1800; crop `{"x":130,"y":218,"width":630,"height":610}` includes the complete perimeter columns plus margin.
- Calibration: printed A–D span 500 + 333 + 500 cm = 13.33 m, manually measured as 571 pixels; `metresPerPixel = 0.02334501`.
- SHA-256: `059d785c10eb2ae0e8ffd2f2c557791cb4fbed8c2ef8e7b9a17c9ea72a296c4e`.

Original render and three independently drawn overlays were visually checked: `.playwright-mcp/detection-v2/truth/p7-original-07.png`, `p7-left-original.png`, and `p7-{rooms,walls,furniture}-reference.png`. These remain provisional agent-reviewed references, without owner approval or human-gate closure.
