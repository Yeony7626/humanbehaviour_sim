# Level 3 native model → review → web simulation

Owner instruction: use `DAYLIGHT - CDS::Level 3 - Offices` in `DeSagun_Kim_ARCH533_DaylightModel.3dm`; build and test reading rooms and doors, let the user check them, then run the web simulator. This extends the approved Rhino connection within Phase 6. The original model, core, normative contracts and authored phase gates remain unchanged.

## Source and boundaries

- Source is the owner-provided file under `OneDrive/March term4/ARCH_533_ESAC_2/`. Read only; compare source hash before/after testing. Edits for resync testing belong only to a separate test copy.
- Select the exact office branch. Do not combine the separately placed `level3` zone model, imported CAD or context trees.
- Use the floor's actual elevation and horizontal sections of native solids. Wall-layer geometry extends below this storey; a top projection is insufficient.
- Preserve the room void around the central core. If the existing simple-polygon contract requires subdivisions, identify them as connected analysis areas, with explicit open seams. Never fill a hole or invent a wall.
- Derive door thresholds from the four modeled assemblies, grouping frame/glazing components and retaining stable source identities. Missing doors/access remain visible gaps for review.
- No room names, programme, occupancy, furniture or arrival location are asserted as supplied metadata. Suggested values remain editable assumptions. Saved-file testing and live unsaved-model sync are reported separately.

## Native adapter — native_rhino_connector

Own `tools/rhino/bridge/` and `daylight-integration` artifacts. Retain mapped-curve compatibility and existing loopback authentication/limits.

1. Extract detached floor/wall/door sections from live Rhino and the saved file through shared conversion logic. Reject unsupported geometry explicitly. Avoid bounding-box stand-ins for outlines.
2. Reconstruct usable spaces and connecting thresholds; canonical output, metre conversion, stable IDs and a deterministic revision. Support the selected semantic layer structure without matching a file hash or hard-coding room polygons.
3. Test geometry, holes, door apertures, source isolation, units and revisions. Generate a real-model fixture and provenance report from this file.
4. Verify source-preserving reads and changed-source resync on a separate copy. Live host verification depends on an available Rhino session; continue saved-file integration meanwhile.

## Review UI — native_web_ui

Own native intake/client/review and native-specific tests. Preserve the approved white plan-first design; read Impeccable craft-floor before edits.

1. Stage geometry for review, including reviewable missing programme/access information. No worker starts on sync.
2. Select/highlight rooms and doors on the plan. Edit room labels, uses and capacity; correct/add/remove threshold geometry and kind. Invalid edits preserve the previous valid state. Show actual connections and width.
3. Explicitly place upper-floor arrival by stair/lift and expose its assumptions. Never masquerade an upper floor as street/ground access.
4. Validate runnable geometry, arrival access and meaningful population assumptions before Open and run; fresh resync requires a fresh review. Capacity is not an exact population promise: office generation also uses density and scenario factors.
5. Unit/component tests for corrections, stale responses, invalid geometry, access, review gating and existing pairing behavior. One batched desktop/mobile visual inspection, one corrective pass if needed.

## Integration — root and separate test agent

1. Exercise the actual saved .3dm through the authenticated service and production web build, without browser-response mocks. Verify selection, room/door review, corrections and no early worker.
2. With explicitly labelled test assumptions, run the existing worker; confirm nonzero generated people, movement and recorded trips through the derived plan. Inspect playback against source geometry. Do not equate technical success with calibrated behavioral accuracy.
3. Repeat unchanged sync (same hash), changed copy (new hash, retained source identities), failure/disconnect (last opened plan survives), and offline reopening.
4. Independently run focused connector/UI tests and typecheck/build. Report exact extraction fidelity and remaining host/human validation limits. No phase completion claim.

## Host status at start

No Rhino MCP slot is connected. The owner has been asked to open the model in Rhino 8 and run MCPConnect while independent work proceeds. A saved-file connection can establish the real geometry-to-browser path; it does not prove live Rhino UI-thread extraction or unsaved edit synchronization.

## Completed verification

Rhino connected after the owner's reply. Saved-file and live UI-thread extraction agree on five spaces and four physical doors. Both actual HTTP/browser flows pass through explicit review and the existing simulation worker. Live testing translated 65 objects in a separate, unsaved imported document by 0.2 m, verified changed sync and a second successful run, then restored every geometry. The complete 22,471-object fingerprint and original snapshot revision match after restoration; the original file remains unchanged. The web review is paired to the restored Level 3 geometry. Room uses, occupancy and arrival remain owner-reviewed assumptions. Detailed evidence and limits are in `../../../packages/ui/RHINO-CONNECTION-VALIDATION.md`. The owner visual gate remains open.
