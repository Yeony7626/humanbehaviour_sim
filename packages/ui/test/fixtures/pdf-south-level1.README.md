# South Level 1 source fixture

`pdf-south-level1.json.gz` contains the actual PDF.js vector paths and text boxes extracted from the owner's `Architectural_BC_Ph_2_-_South.pdf`, page 4 (AS201, Level 1). It is a gzip-compressed JSON snapshot, not a hand-drawn replacement plan. The original PDF was read locally and was not modified or uploaded.

- Original PDF SHA-256: `BE1E2CA0A2BC2B1C2B453A568ECB9C2AA59D7BE840142509ECDB82EA24BCEE16`.
- Fixture SHA-256: `19844D79C868E112754871A41EF036D53DC4A3A18B86B68221751D72DAC1193A`.
- Preview coordinates: 1800 × 1200; 8,984 paths, 184 text boxes, no named optional-content layers.
- Test crop: x=0, y=106.2, width=1693.8, height=808.2.
- Calibration: 0.0635 m/preview pixel, checked against the sheet's 3500 mm grid dimension and printed 1:125 scale.

The nongate regression `../pdf-unlayered-structure.test.ts` supplies expected interior sample points and printed-area comparisons only after source-based detection. Runtime code does not use this filename, source IDs, expected room points, or expected areas to construct geometry. Area captions influence name selection only; they never reshape a detected room.

The original before-fix reader recovered no vector enclosures and fell back to 145 image fragments. Final source-only detection yields 46 enclosures, of which 29 have room names; 17 remain unresolved. Eleven enclosed-room checks use distinct containment and ±25% printed-area bounds. Separate negative tests keep both lift shafts out of the lobby and prevent one swing from generating two perpendicular openings. These are development regressions, not a Phase 6 human acceptance gate.
