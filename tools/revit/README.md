# Revit → web review

Read-only Revit 2026.5 adapter. The installed API is version 26.5 and references .NET 10; build against the actual installed version. Earlier Revit versions need a separately built/verified target.

Build with Microsoft's .NET SDK:

```powershell
dotnet build tools/revit/addin/BehaviorSim.Revit.csproj -c Release '-p:RevitRoot=C:/Program Files/Autodesk/Revit 2026'
```

Install the Python geometry dependency in a chosen local Python environment (`shapely==2.0.7`, as used by the existing Rhino bridge). Start `tools/revit/start.ps1` with explicit `-ModelPath`, `-SessionRoot`, and `-Python` paths. Optional `-AssemblyPath` selects a different build output and `-PythonPackages` supplies its dependency folder. Use a separate model copy for testing. Save and close existing Revit sessions before launching; the script refuses to close or replace them.

Revit may ask whether to load this unsigned local add-in. The user must decide whether to load it. No trust preferences are changed by the launcher. The add-in reads the active model on Revit's UI thread without transactions or saves. It writes detached capture data only to the configured local session folder. The connector reads the active model even when the user switches documents; the browser rejects a document change during sync.

The launching terminal displays a private connection link. Paste it into **Connect Rhino / Revit** in the web app. Keep that terminal and Revit open. Choose a level **and phase**, sync, review rooms/doors and prefilled uses, supply missing occupancy/access details, then explicitly choose **Open and run**. A sync alone never starts a simulation. Pairing credentials remain in browser memory and do not belong in saved plans or reports.

`bridge.serve` supports explicit local `--level`, `--phase`, repeated `--room` and `--label` selections. Missing selected source objects fail visibly. The current owner-facing service shows full L3; the initial technical run selected only Office 301 and Stair S1. Room-volume sections across levels are not proof of horizontal floor support: check landings, mezzanines and atrium voids before a whole-floor run.

## Supported inputs and limits

### Unassigned enclosed spaces

Optional launcher `-EnclosureLevelId <native-level-UniqueId>` enables a material capture for that one floor, in the latest native phase. This is separate from authored Room extraction. Native wall/column solid sections at floor +1.2 m and floor support at floor −0.005 m bound additional room proposals. Verified native door/window cutouts temporarily close apertures for enclosure reconstruction; furniture does not form boundaries. Missing floor support, incomplete structural capture, nested overlaps and unverified apertures prevent unsupported rooms/connections from being created.

Names and programme suggestions come from native plumbing fixtures or explicitly phase-qualified plan text. V5 captures TextNotes only from plan views in the selected phase; older captures without text-phase provenance omit that evidence. Local `bridge.serve --enclosure-hints <JSON-file>` can additionally carry owner-supplied labels keyed by native door Mark; its `doorMarks` entries change names/uses only. Separately, bounded `doorCorrections` require explicit owner evidence; see Door correction in review below. These hints are not accepted over HTTP. The Snowdon hints distinguish accessible washrooms 301C/302A and the vestibule, with owner-annotation evidence retained.

Unreadable structure retains its warning. Native bounds veto affected proposed rooms, doorway closures and added passage geometry. If failure bounds are unknown, additional rooms and added door passages are withheld. Bounds never stand in for missing wall geometry. The Snowdon rainscreen-wall triangulation warning remains; independent checks establish that the three added spaces and all twelve doorway patches lie outside its bounds.

Trash/chute equipment appears as a source service marker, with native identity and positive vertical overlap above the selected floor. It does not create a walkable room or a simulated destination automatically. Proposed rooms and connections still require review. Nominal doorway spans do not establish accessibility compliance.

Expanded captures can take tens of seconds; a whole-building capture (every level with rooms as an enclosure level, up to 24) can take minutes. The Revit bridge waits up to 9 minutes; the browser allows 10 minutes and keeps cancellation available. No stale capture is substituted after a timeout.

### Automatic arrivals

Supported source geometry prefills arrivals for review. Stairs use verified doors and floor-supported landings inside the stair enclosure, retaining door crossing/counting. Lifts use native elevator-door equipment, a shaft boundary and a supported destination outside the shaft. A native lift-door fixture plus absent shaft floor support can also resolve the shaft role automatically. Room names alone do not establish a lift entry. Floorless, blocked, ambiguous or unlocated evidence remains a review item.

The Arrival tab lists detected entries with source evidence and assumptions. Users can adjust, add or remove them; manual placement is a fallback. Defaults remain explicit: 1.2 m stair width, 8-person lift capacity, nearest lower native level for rise (3.3 m only when no lower level exists), and existing scenario timing. Small doorway portal areas retain the existing cutout/finish-boundary assumption rather than claiming separately measured threshold finish.

Grade entry requires explicit grade information or an explicitly named Ground level, native exterior-host Function and a valid door cutout at the room boundary. Null adjacent Room references are not treated as outdoors. The latest add-in exports host Function; older captures without that evidence cannot auto-create street entries. Current actual Snowdon evidence is L3 only: three stairs/two lifts. Its ground/site entry has not been validated.

- Actual finish-face Room boundaries, room names/numbers, level elevations and phase-dependent door FromRoom/ToRoom references are read using native stable UniqueIds.
- Doors require both selected adjacent rooms, a supported native wall cutout spanning the walking section and a valid nominal Width parameter. Only the verified aperture is bridged across wall thickness, producing one shared threshold. Null room references never imply exterior/stair access.
- Door spans use the smaller of native cutout width and nominal Width. This is **not measured jamb clearance**. Frame and leaf clearances require review; supported extraction is not an accessibility/egress certification.
- Holes in a single room region are retained as blocking footprints. Disconnected regions, invalid loops, ambiguous aperture contact and unsupported door hosts are explicitly diagnosed/withheld. Curved boundaries use Revit tessellation; this is an approximation.
- Furniture is inventoried only; no footprints or seats are inferred. Clear source names prefill stairs, corridors, lobbies and residential units. Office is identified without guessing open-plan versus cellular. Bedroom counts use explicit source labels or contained named bedroom records when available; otherwise the owner's default is open plan / zero. Correction is optional. Upper sections of units owned on another level remain visible context with zero destination capacity and no duplicate household or independent entry demand. Internal movement between storeys is outside this single-floor analysis. Suggestions retain their evidence and remain editable. Reviewed uses and capacities supply estimated destinations. Arrival access must be explicitly confirmed.
- Door finish-face depth can differ from nominal host width. Additional finish depth is explicitly flagged as a review proposal; it is not an independent wall-material clearance check. Doorway bridging accepts at most the host width plus 80 mm of finish/contact search depth.
- The live document guard uses persistent project identity qualified by the exact normalized local source-file path. Revit managed Document wrappers can change between calls. Different copies/SaveAs paths require reconnecting; reopening the same file may retain its identity, with fresh geometry/revision checked on sync. Runtime capture envelopes do not change the simulation plan hash.
- Revit internal XY/Z-up coordinates are converted to metres. The existing `rhino-world-xy-zup` frame literal is retained solely as the unchanged plan-contract convention. `native_source` records Revit document/level/phase and door provenance; no false Rhino source-kind is assigned.
- HTTP transport reuses the existing fixed endpoints, local bind, host/origin checks, ephemeral token and response/request bounds. It accepts no filename, code, transaction or model-writing operation. Capture rendezvous requests contain only a random ID. Fresh responses are required; old snapshots do not masquerade as a live connection.

Tests: `python -m unittest discover -s tools/revit/bridge -t . -v` and the UI test suite. Actual-model integration evidence is recorded separately; these unit tests alone do not establish host or behavioural accuracy. Human visual and face-validation gates remain open.

### Door correction in review

Local enclosure-hints JSON may include `doorCorrections`, keyed by native door UniqueId, with `condition: "level-door"` and owner evidence. This bounded, local-only override permits the specifically approved raised opening to meet the selected walking plane; original offset evidence remains attached. It never changes Revit or relaxes other openings. Snowdon 308A uses this owner decision.

To add a missing internal door, choose both rooms and an opening width, choose **Preview door on plan**, and click their shared wall once. Review the proposed threshold before **Apply opening**. Opposing finish faces may be joined across at most 0.6 m; the pick must be within 1 m. Blocked, overlapping or unrelated placements fail without changing the draft. Advanced endpoint editing remains available. This is a reviewed passage assumption, not measured jamb clearance.

### Ground-floor public visit review

Launcher arrays `-EnclosureLevelIds` and `-GradeLevelIds` select up to four structural/explicit ground levels. `bridge.serve --ground-only` lists individual ground levels and, for two to four levels in the same phase, a combined **Whole ground floor** selection first. No floor number alone establishes street access.

The combined selection ID is `ground:<phaseId>`. `native_source.groundAssembly` records `{id, levelIds, phaseId}`; `levelIds` contains original native Revit UniqueIds, while each plan level remains `<nativeId>:<phaseId>`. Native XY and elevations remain unchanged. The existing contract permits one primary `kind: ground`: the lowest selected datum uses that kind; other native grade levels use `kind: typical`, and every selected level retains `grade: true`. `native_source.sourceLevelKinds` preserves the individual source selections' original kinds. Duplicate conflicting native identities stop conversion. Assembly arrival shares are normalized across the complete selection. Known excluded adjacent rooms never become outside arrivals.

Reader capture v5 adds each boundary element's native identity/category and tessellated 3D curves. `groundGeometry` contains actual upward-face loops, triangles and material identity for floor/toposolid/ramp/stair solids inside the bounded ground study region, plus native stair-run path curves. Native geometry failures retain object identity and bounds. Capture is capped at 40,000 ground-surface triangles; unresolved output is diagnosed, never filled from a bounding box. Furniture and casework retain phase-qualified native LocationPoints; these are family origins, not verified seats, customer standing positions or seating capacity. The model remains read-only and linked files remain excluded.

Same-level room-separator openings require a matching native separator on both room boundaries, continuous actual top-surface support on both sides, complete captured structural sections and clearance from known failure bounds. A separator alone is insufficient. Cross-level geometry remains unresolved until a measured continuous path, width and supported landings establish a real connector. The importer never connects patches from XY proximity or silently converts a ramp to stairs. A missing native ramp centerline may be investigated from actual surfaces; this reader does not invent one.

The reader captures exterior-host Function, native floor-top contacts and curtain-door family geometry. Curtain openings derived from actual solid extents plus nominal Width/Height are review proposals, not measured clear apertures. Supported small raised sills remain steps with source notes. Zero-width, mismatched or unsupported openings stay withheld.

Pure cafe/retail ground reviews offer **Public visit study** with explicit demand, dwell and duration. It uses scripted public visitors through reviewed outdoor entries; it does not generate office workers or claim calibrated retail demand. Destinations are estimates; service/purchase queues and outdoor seating inference are absent. Both room-graph and walk-grid reachability must pass. Reviewed scenario settings persist when the floor opens in the studio and after browser reload.

### Native furniture in the ground study

Reader v6 additionally captures phase-qualified actual instance solid triangles and native facing orientation for furniture/casework on the configured grade levels. The capture has a 60,000 furniture-triangle budget; failure leaves inventory and a diagnostic, never a box substitute. The converter projects those actual triangles into native silhouettes (1 µm numerical precision, at most 1 mm outline simplification) and measures height from their Z vertices. Those silhouettes become walking obstacles with stable native IDs. Conflicting duplicate identities stop conversion; repeated identical rows are deduplicated.

Recognized native chair and counter families may supply separately labelled **approach** targets when actual floor surfaces, room containment and captured structure establish clearance. The native family origin remains attached as `sourceAnchor`; it is not treated as a measured sitting pose. Approach assumptions are explicit: 0.35 m beyond the measured silhouette on the facing side, with opposite-side fallback and 0.2 m clear floor radius. Unsupported approaches remain absent. Unknown families, an instance name alone, missing solids and bounding boxes cannot create a seat/counter target. Native tables block movement but do not invent seats. This does not infer purchase/service queues or operational seating capacity.

`native_source.furnishingProvenance` connects each obstacle/approach to native identity, category, family, measured geometry, original location/orientation and `requiresReview: true`. Approach IDs begin `revit-approach-`. Review these locations before running; source sync does not accept them automatically.

Reader v7 shares identical actual native symbol meshes by content hash and retains each native instance transform. The triangle budget applies to unique meshes; repeated chairs do not consume it again. The converter preserves genuine holes by splitting silhouettes into simple obstacle pieces. Plan provenance references the measured shapes and native identities without copying raw mesh payloads into every level.

`native_source.walkingSurfaceAudit` compares actual top surfaces at each native room point with its level datum. A room's Revit level does not prove a horizontal walking floor there. Offsets exceeding 50 mm or missing surfaces remain `unverified`, with `NATIVE_FLOOR_DATUM_MISMATCH` diagnostics. No level is silently moved. Actual raised horizontal surface polygons with less than 1.5 m clearance block walking underneath; `raisedSurfaceProvenance` retains their source identity and world elevation. Underlying structural slabs do not establish a route through raised finishes or lawns. This is conservative source review, not a new 3D navigation model.

Native room-shell mesh coordinates and boundary curves can differ because Revit uses float mesh vertices and double curve vertices. Separator evidence matching permits 10 µm numerical deviation after 1 µm normalization; it never bridges physical gaps. A proved Dining–Park separator does not establish walkability of the whole heterogeneous park.
