# Furniture regression crops

`pdf-furniture-crops.json` contains four small, text-free raster excerpts from the owner's supplied `36472-1._architectural_final.pdf`, sheet 4. The full PDF, title block, project identity and room text are not included.

The source was the local PDF.js furniture-only render used to reproduce the reported import failures: the `Furniture`, `50_FURNITURE`, fixture and `OBJECT` layers, with PDF text omitted. These are actual drawing pixels, not redrawn test diagrams. The excerpts were visually checked against the original sheet.

Each `pixels` field is a base64-encoded zlib stream of row-major 8-bit grayscale pixels. Tests expand it using Node's built-in `inflateSync`; no image library or original PDF is required. No resizing, thresholding or drawing cleanup was applied to the crops.

The replay calibration is `0.0235 * 625 / 1800` metres per rendered pixel, matching the local reproduction's 625-pixel selected area rendered at 1800 pixels wide. This is the reproduction parameter, not an independently verified scale measurement.

Cases:

- `concave-workstation`: one paired T-shaped workstation and two separate chairs. The test checks the recesses stay empty.
- `chair`: one complete chair outline. Its semantic type is known by visual review, but the detector must leave it unclassified.
- `finish-grid`: a two-row, five-column room-finish description box; no furniture should be produced.
- `joined-grid-cabinet`: a description grid physically touching a cabinet corner. The whole ambiguous group is omitted rather than inventing where to separate it.

These regression cases establish specific retained shapes and rejected false positives. They do not measure overall recognition accuracy or completeness on architectural PDFs.
