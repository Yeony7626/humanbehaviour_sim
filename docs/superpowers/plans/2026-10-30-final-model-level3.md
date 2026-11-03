# Material-layered Rhino model: Level 3

Owner supplied `ARCH_521_CDS/0403 final model.3dm` and selected Level 3 again. Continue the approved native-model → explicit review → web simulation flow within Phase 6. Preserve the original file, existing connected model, core, contracts and authored gates.

## Evidence and assumptions

- Original SHA-256: `752bcb14d6db21189070b784634dc3c1dc646d0038596a1396cd2255016c29de`; 80,230 objects; millimetres.
- Level 3 is interpreted as the structural slab at +8.000 m (GUID `3e1f7b2b-cfed-4865-95ae-425b6f2442dd`). Native trim vertices and the floor/wall sequence support this; no explicit level label was found. This remains an interpretation for owner review.
- Select the main structural slab. The separate façade slab at +8.049 m includes additional area and must not silently replace or enlarge it. Balconies are outside this selected floor.
- Physical wall/window material spans whole-building layers and transformed blocks. Expand detached geometry with source identities, not document explosions or bounding-box outlines.
- Three office-door components form one double-leaf doorway, including an open rotated leaf. Derive its threshold from actual jambs and verify the wall aperture; do not treat the rotated leaf as a room hole.
- All 39 initially unsupported section components are open source surfaces, confirmed by native Rhino. Their section lines lie outside the main floor or within already verified solid material (within source tolerance). Retain explicit diagnostics; any unsupported surface extending into otherwise clear walking space must block extraction.
- No additional door, room use, occupancy or arrival access is invented. Disconnected spaces must remain visible in review and corrected or excluded from the scenario explicitly.

## Implementation and ownership

Native builder owns `tools/rhino/bridge/`: an optional explicit source-selection profile for saved/live providers, block-aware sections, grouped door assemblies, coverage checks for open surfaces, a documented model profile, and focused regressions. Existing convention-based behavior remains unchanged without a profile. A reproduced `rhino3dm.Extrusion.ToBrep` argument error is fixed and covered by a real-extrusion test.

Root owns host/browser integration and this record: stage the selected floor without replacing the current review, exercise correction and Open and run with labelled test assumptions if the source supports a verified candidate, preserve both original files. Separate test agent verifies geometry evidence and focused tests after the builder freezes changes.

## Acceptance

1. Actual native floor/wall sections and one verified doorway reach web review; unsupplied information stays explicit.
2. Unsupported independent barriers, wrong floor selection, ambiguous door assemblies or source changes fail visibly.
3. Existing Level 3 daylight model tests remain passing; original source is unchanged.
4. A real worker run is claimed only after explicit test review; source extraction success alone is not simulation validation. The owner visual gate remains open.

## Current result

Saved-file extraction, independent geometry review, all 59 connector tests and actual HTTP/browser review-to-worker integration pass. Five spaces and one 1.92 m doorway; two test occupants arrive/depart with four crossings. Three unconnected spaces remain flagged. On 2026-10-31, the owner confirmed that the remaining doors have not been modeled and chose to continue saved-file review. Live capture/resync for this profile is deferred after script execution stopped responding on the document switch. The previous unsaved test document was preserved in a verified local copy. The owner-facing tab was staged in explicitly labelled saved-file mode with no test uses or arrival applied. Detailed evidence is in `../../../packages/ui/FINAL-MODEL-LEVEL3-VALIDATION.md`.
