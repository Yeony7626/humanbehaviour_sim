# Level 3 Rhino connection validation

The owner selected `DAYLIGHT - CDS::Level 3 - Offices` in `DeSagun_Kim_ARCH533_DaylightModel.3dm`. Both the saved-model connection and the live Rhino connection pass the checks below. The original file remains unchanged; live edit testing used a separate, unsaved Rhino document imported from that file.

## Verified geometry

- Original file SHA-256: `2b56ed2ce57e557a1b581413af1f4451be38318d6635bb86ad126b6e5ae517c9`; unchanged after testing.
- Floor elevation 7 m; architectural section 1.2 m above the floor. Lower-storey wall copies, offset zone models, imported CAD and context trees are excluded.
- Actual trimmed slab area 487.500438 m². The larger cached/untrimmed bounding extent was independently identified and rejected as floor geometry.
- Five simple spaces, four physical doors, zero overlapping room area and no filled interior holes. Door source GUIDs and frame pairings are retained.
- Independently expected walkable union after restoring floor under door panels: 477.040429 m²; extracted union: 477.040434 m². Door centres differ by less than 0.33 micrometres; widths by less than 19 micrometres in the independent comparison. These figures describe this file, not general extraction accuracy.
- Native rooms have no supplied programme, capacity, arrival access or furniture metadata. Numbered space labels are provisional; review does not silently manufacture these facts.

Independent evidence: `../../.playwright-mcp/native-connection/daylight-integration/independent-baseline.md`, `independent-verification.md` and `independent-final-verification.md` in the same folder. The baseline records its corrected bounding-box assumption explicitly.

## Actual saved-file browser flow

`verify-web.cjs` runs the real Python SavedFileProvider and authenticated BridgeService against the production web build. Browser responses are not mocked. It begins with a byte-identical copy of the original source, then modifies only that disposable copy.

Verified: five rooms and four doors arrive in review; no simulation worker starts on sync; room names/uses/density and arrival are reviewed; explicit Open and run invokes the existing worker; unchanged sync is recognized; translating all 65 selected-branch objects by 200 mm produces a changed preview/hash and retains source door IDs; the previous plan remains active until explicitly opened; disconnect preserves the last plan; saved plans reopen offline; pairing credentials are absent from saved plans; original source hash stays unchanged.

The browser scenario uses **test assumptions**, not assertions about the design: two large office spaces at 50 m²/person with four estimated destinations each; central circulation with an explicitly placed stair; two small spaces inactive. Two people generated, arrived and departed. Four recorded doorway crossings; mean occupant travel 31.27 m. No route warnings or uncaught browser errors.

Artifacts: `actual-http-web-report.json`, `actual-model-unreviewed.png`, `actual-model-reviewed.png` and `actual-model-simulation.png` in the same integration folder.

## Independent path check

A separate scripted technical probe sends one actor into each of the four branches and back. Four actors arrive/depart; eight crossings cover all four source door GUIDs. All 557 recorded movement segments avoid the original wall/frame polygons, even at zero tolerance, and stay within the floor. This verifies observed path centrelines, not body clearance or realistic activity assumptions. Evidence: `door-route-probe.json` and `independent-path-verification.json`.

## Live Rhino browser flow

Rhino 8.26 connected through MCP. The original model was imported into an empty, separate document; conversion from source millimetres to document metres preserves the verified geometry exactly. Live capture reads detached geometry on Rhino's UI thread. The production browser receives it through the actual authenticated HTTP service, without intercepted responses.

`verify-live-web.cjs` verifies five spaces/four physical doors, explicit review, and simulation using the existing worker. With the same labelled test assumptions, two occupants generate, arrive and depart. Unchanged sync is recognized. An unsaved 0.2 m translation of the 65 selected-branch objects changes the synced geometry and plan hash while retaining physical door GUIDs. The active plan stays unchanged until Open and run; the changed plan then runs successfully with two departures.

All 65 geometries were subsequently restored. The full before/after fingerprint agrees across 22,471 unique objects, including geometry, attributes, object IDs, layers, selection and document modified state. The snapshot revision also returns to its original value. The first source audit incorrectly enumerated zero objects and was discarded; the corrected verifier rejects empty coverage and checks the expected object count, with two regression tests. No save was made to the original source file.

Evidence: `live-http-web-report.json`, `live-source-verification.json`, `live-restore-verification.json`, `independent-live-verification.md`, `live-rhino-review.png` and `live-rhino-simulation.png` in the integration folder. Root executed the live host/browser operations; the separate tester independently checked the recorded geometry and preservation evidence. The focused Python inventory covers 40 checks across the full and subsequent targeted runs; 27 UI tests, type checking, production build and two built-browser fixture journeys also pass.

## Limits

Saved-file mode cannot see unsaved Rhino edits and says so in the interface; the live connector can. Existing mapped-curve import remains supported. Solid extraction is limited to the documented semantic layers and supported section/door geometry; it is not unrestricted BIM recognition. Unsupported interior holes are rejected rather than filled. The owner must still review uses, access and face-validity; no phase gate is closed by these checks.
