# Actual PDF vector development fixtures

`vector-source-page-4.json` and `vector-source-page-6.json` preserve extracted input for `test/pdf-real-plan.test.ts`. These are development regressions, not Phase 6 gates, an approved reference set, or evidence of general PDF accuracy. Page 6 failed its first held-out evaluation and is now development material; its expected six clear rooms remain unchanged.

## Provenance and contents

Source: owner-supplied `C:/Users/yeoni/Downloads/36472-1._architectural_final.pdf`, SHA-256 `15aef3f62a97d1c5cd312475c12c787fd29efbbe64e0d2e9064e517da1450f76` (recorded source digest). The page coordinates are the original 1,800 px-wide PDF.js preview coordinates, y down. Both pages use the previously recorded calibration of `0.02334501` metres per pixel. This regression does not independently validate that calibration.

The fixtures derive only from `.playwright-mcp/detection-v2/vectors-page4.json`, `vectors-page6.json`, `baseline-page4.json`, and `baseline-page6.json`. The fixtures record SHA-256 digests of those exact capture files. They do not derive from the reference annotations or the `after-page*.json` detector outputs.

| Page | Full capture paths | Retained whole paint operations | Full-page text boxes | Baseline furniture retained | Fixture bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4 | 42,977 | 20,792 | 557 | 46 | 662,238 |
| 6 | 45,115 | 22,164 | 482 | 46 | 720,042 |

Selection uses the bounding box of **all subpaths in each paint operation**. An operation is retained when that box intersects the baseline crop enlarged by 0.5 m on every side (`0.5 / metresPerPixel` preview pixels). Every retained operation is copied whole, with original order, IDs, coordinates, subpaths, closed flags, paint, fill rule, colours, width, dash and any layer or `clipRect` property. No rounding, clipping, geometry substitution, hand annotation, or removal by classification occurs. A compound path that crosses the crop retains its complete geometry outside the crop too.

The 2026-10-30 source refresh includes exact rectangular PDF clip-state metadata: 6,622 retained page-4 operations and 6,892 page-6 operations carry `clipRect`. This is source extraction evidence, not an annotation rectangle or a substitute for the original subpaths. The updated source capture digests are recorded in the fixture manifests; baseline text and furniture capture digests are unchanged.

The JSON payload is UTF-8, zlib-deflated at level 9, then base64-encoded. Its uncompressed byte length and SHA-256 are checked when the tests load it. The payload contains `paths`, the complete baseline `texts` array, the original extraction notes, and the complete baseline `before.furniture` array as `beforeFurniture`, with all 46 footprints on each page. The before-furniture data is used only to exercise plan import; it is never passed to room detection. Page 6's furniture was added after the first room-only regression so the final import regression also covers its structural-stroke contamination.

The source capture itself has limitations: page 4 records 1,456 partly clipped or uninspectable clipped paint operations omitted by extraction; page 6 records 1,638. Those original notices remain in the payload. The fixtures preserve the captured data, not a claim that every source PDF operation was extracted.

During fixture creation, both full-page captures and these selected paths were run through the same detector. Rooms, walls, columns and doors were JSON-identical on each page. Diagnostic note counts for excluded compound fills differ because the full capture includes material outside the selected area. Full-page text is retained so label-context handling is also exercised.

## What the regressions assert

The detector receives only paths, crop, scale and source text. The test loads the existing provisional `architectural-final-page-04-left.json` and `architectural-final-page-06-left.json` annotations **after** detection, only as expected scoring geometry. `evaluateScopedDetection` requires all four page-4 clear rooms and all six page-6 clear rooms to match one-to-one at IoU ≥ 0.5, with zero extra named rooms. No exact detected-vertex snapshot is used. Page 4's three uncertain open functional subzones are not treated as three extra enclosed rooms; the existing reference's clear connected office-suite enclosure is scored.

Page 4 must also leave one unnamed enclosure unresolved and suggest exactly three shared internal door thresholds. For the `buildPdfPlan` regression, the explicit review assumptions are: upper floor; Corridor → `corridor`, WC → `wc`, Office → `cellular`, Pool Office → `open-plan`; one stair at preview point `[330, 500]`, width 1.2 m, rise 3.6 m; every furniture object height 0.75 m. These are test assumptions, not facts inferred from the PDF. All 46 page-4 furniture footprints must survive conversion unchanged. Page 6's additional import check uses the same explicit assumptions (director and secretary rooms are cellular) and exercises the general furniture review helper: only original Objects 37 and 45, thin structural strokes crossing room boundaries, are withheld; all 44 remaining footprints must import. This cleanup is documented separately from frozen room recognition.

Run from the repository root:

```powershell
npm test -w packages/ui -- test/pdf-real-plan.test.ts
```

At initial addition, all three page-4 checks passed; page 6 recovered four of the required six clear rooms, missing Pool Office and circulation/stair landing. After the exact-clip source refresh on 2026-10-30, all four tests pass, with the page-6 expectation unchanged at six. The selected/full-source geometry equivalence was checked again after this refresh. This statement records that verification; run the test for current status.

## Reproduce the source selection

Use the capture paths and digests recorded in each fixture. This Node code reconstructs its payload without consulting annotations. Run it from the repository root with Node 24; replace `page` with 4 or 6. Exact compressed bytes can depend on the zlib version; the uncompressed payload digest is the invariant.

```js
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

const page = 4;
const fixture = JSON.parse(fs.readFileSync(
  `packages/ui/test/fixtures/pdf-benchmark/vector-source-page-${page}.json`, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const capture = fs.readFileSync(fixture.source.vectorCapture);
const baselineCapture = fs.readFileSync(fixture.source.baselineCapture);
if (sha(capture) !== fixture.source.vectorCaptureSha256 ||
    sha(baselineCapture) !== fixture.source.baselineCaptureSha256)
  throw new Error('Source capture has changed. Do not silently rebaseline.');
const vector = JSON.parse(capture), baseline = JSON.parse(baselineCapture);
const c = baseline.crop, margin = fixture.selection.marginM / baseline.metresPerPixel;
const paths = vector.paths.filter(path => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const subpath of path.subpaths) for (const [x, y] of subpath.points) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return x1 >= c.x - margin && x0 <= c.x + c.width + margin &&
    y1 >= c.y - margin && y0 <= c.y + c.height + margin;
});
const bytes = Buffer.from(JSON.stringify({
  paths, texts: baseline.texts, extractionNotes: vector.notes,
  beforeFurniture: baseline.before.furniture,
}));
if (sha(bytes) !== fixture.payload.sha256) throw new Error('Payload differs.');
const data = deflateSync(bytes, { level: 9 }).toString('base64');
console.log({ page, pathCount: paths.length, uncompressedBytes: bytes.length,
  sha256: sha(bytes), compressedBase64Matches: data === fixture.payload.data });
```
