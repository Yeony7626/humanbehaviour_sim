# 0403 final model: Level 3 verification

The owner supplied `ARCH_521_CDS/0403 final model.3dm` and chose Level 3. The selected structural slab is at +8.000 m, inferred from the original floor sequence and matching wall/door elevations; the file has no explicit Level 3 label. The separately offset façade slab and balconies are excluded from this selection.

## What works

- The actual saved file yields five simple spaces and one physical double-leaf doorway, 1.92 m clear width. Room union is 438.083151 m² inside the 474.767583 m² structural slab.
- Material layers and transformed block components are read directly. All 41 open surfaces and 82 crossing guide primitives are retained and checked: none introduces an unaccounted barrier inside clear walking space at the source's 1 µm tolerance.
- Independent geometry checks find zero room overlap, zero solid wall/frame overlap and no area outside the selected slab. The rotated door leaf does not become a false room hole.
- A fresh independent run passes all 59 connector tests, with zero skips. The original daylight model regression remains passing.
- Actual authenticated HTTP → production browser → explicit review → existing simulation worker passes. Two test occupants arrive, make four doorway crossings and depart. Unchanged resync is recognized without replacing the active plan. No browser page errors or route failures were observed.
- The original file's SHA-256 remains `752bcb14d6db21189070b784634dc3c1dc646d0038596a1396cd2255016c29de`.

The browser test deliberately uses only the two spaces joined by the modeled doorway: one circulation space, one office at an assumed 10 m²/person, eight estimated destinations and an explicitly placed test stair (1.2 m wide, 4 m rise). The three other spaces stay unassigned/inactive. An initial 25 m²/person test setting generated zero occupants and the review correctly blocked it. These are test assumptions, not recovered programme or measured attendance.

## What remains unresolved

On 2026-10-31, the owner confirmed that the remaining doors have not been modeled. Three spaces therefore have no modeled doorway to another space. They remain flagged, and no openings were invented. Add the missing wall openings in Rhino before treating the whole floor as a connected circulation model. The web threshold editor can edit openings on shared boundaries; it cannot carve a doorway through separated native wall faces.

Room uses, occupancy, arrival access and furniture/activity targets are not supplied. No CAD-derived doors have been added.

On 2026-10-31, the owner chose to continue saved-file review and defer live recovery. The earlier live attempt stopped responding after the document switch. New-model live capture, unsaved-edit sync and live source-preservation checks are therefore **not claimed**. The web review uses the actual saved-file service and labels this limitation; unsaved Rhino edits are not included. The earlier model's successful live test does not establish live support for this source selection. The previous unsaved test document was backed up and its 22,471-object copy verified at `.playwright-mcp/native-connection/final-model-inspection/daylight-session-before-final-model.3dm` before switching.

No simulation core, worker contract, normative spec or phase gate was changed or closed.

## Evidence

Artifacts under `../../.playwright-mcp/native-connection/final-model-inspection/`:

- `independent-floor-selection.md`, `independent-kernel-check.md`, `independent-provider-check.md`
- `native-profile-{source,status,snapshot,metrics,provenance}.json`
- `rhino-section-audit.json`, `native-open-surface-overlap.json`, `native-guide-coverage.json`
- `web-verification.json`, `web-review-unassigned.png`, `web-reviewed-test.png`, `web-simulation.png`

The profile and exact supported inputs are documented in `../../tools/rhino/bridge/README.md`.
