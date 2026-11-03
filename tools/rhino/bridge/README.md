# Rhino → web simulation connector

Read a selected floor directly from an open Rhino 8 document, review it in the web app, then choose **Open and run**. **Sync floor** alone does not start a simulation. The connector reads native geometry and identifiers; it does not recognize a rendered drawing or edit the Rhino model.

The adapter supports mapped room curves and architectural solid branches with separate floor, wall and door layers. Rhino geometry does not identify room programmes, arrivals or seats by itself; those remain explicit review choices. PDF import remains a separate fallback. Revit is not implemented here.

## Start and connect

Requires Rhino 8 with Python 3 and the web app running, normally at `http://127.0.0.1:5175`. Mapped curves and HTTP use the standard library. Solid-floor reconstruction uses pinned **Shapely 2.0.7 / NumPy 1.26.4**, compatible with Rhino's Python 3.9. The startup script declares these requirements using Rhino ScriptEditor's `# r:` directives; the editor installs them in its Python package environment. There is no silent global installation. [Official package-reference instructions](https://developer.rhino3d.com/guides/scripting/advanced-packages/).

Run `tools/rhino/bridge/start.py` in Rhino's **ScriptEditor**, using its Python 3 engine. Choose the open model to connect. Copy the private connection link from the dialog into a browser tab. The browser removes the secret fragment after pairing. Select a floor, **Sync floor**, review the geometry and programmes, then **Open and run**.

The startup script's `APP_ORIGIN`, `PORT` and optional exact `SOLID_BRANCH` values can be changed before running it. The origin must exactly match the browser app: `localhost` and `127.0.0.1` are different origins. Starting another session replaces this connector's previous session and revokes its old token. Closing Rhino also stops the connection.

To stop explicitly in the same Rhino Python 3 environment:

```python
from bridge.session import stop
stop()
```

For an MCP/tool host that injects an explicit `__rhino_doc__`, use the API without showing a dialog:

```python
import sys
sys.path.insert(0, r"C:\Users\yeoni\Projects\behavior-sim\tools\rhino")
from bridge.session import start
connection_link = start(__rhino_doc__, app_origin="http://127.0.0.1:5175",
                        branch="DAYLIGHT - CDS::Level 3 - Offices")
```

Return that private link only to the person pairing the app. Do not print it into logs or save it in a plan. There is deliberately no `ActiveDoc` or `scriptcontext.doc` fallback. The adapter retains the supplied document's runtime identity, so changing the active Rhino window cannot silently switch the source. If the connected document closes, reconnect to the intended model.

## Architectural solid floors

A branch with child `Floor`, `Ext Walls` and/or `Partition ...`, `Doors::Glazing`, `Doors::Frame`, `Windows::Glazing` and `Windows::Frame` can be read directly. It does not require manually traced `Rooms` curves. Branches are separate; similarly named displaced model copies are never merged. `Floor Grid` and other analysis sheets are not substituted for the slab.

1. Read the **actual slab trim vertices** to find the floor elevation. Intersect the slab 5 mm below that surface. Cached/underlying-surface bounding extents are only broad-phase hints, never floor outlines.
2. Section architectural solids **1.2 m above the floor**, excluding lower-storey solids. Live Rhino uses `Intersection.BrepPlane`; saved-file mode accepts only verified planar faces with linear crossing edges. Window glazing/frames remain sealed walking barriers. Low walls/doors that fail to cross the plane are explicitly unsupported, not silently dropped.
3. Pair each rectangular door leaf with one native frame. Partition the clear floor along the measured door centreline, bracketed by real wall material. This extends the two adjoining clear-space polygons only through the actual aperture, so they share a threshold without filling wall thickness elsewhere. Open door leaves are replaced by thresholds; frames and walls remain excluded.
4. Retain the door leaf GUID and frame provenance. Derived space IDs use native door adjacency and side; unchanged content is deterministic, and translating an intact branch preserves identities. Space numbers are review labels, not supplied room names. No programme, capacity, furniture, target or stair/lift arrival is invented.

Sections join endpoints at **1 µm** precision; sub-1 mm² numerical slivers are excluded only while total area conservation remains within 0.0001 m². Frame pairing requires one candidate within 20 mm. Door cuts search at most 0.5 m past each leaf end for supporting wall material; an unsupported or ambiguous aperture is withheld. A polygon with an interior hole is currently **withheld with an explicit diagnostic**, not flattened. The approved office model has five simple spaces, so it needs no artificial seams. Limits are 200 doors, 1,000 spaces and 100,000 segments per section.

The saved office model produces **five spaces and four physical door connections**, with shared clear widths approximately **0.80173 m × 2 and 1.55631 m × 2**. Walkable area with door leaves open is approximately **477.04043 m²**. The differently placed `level3` zone volumes and CAD/context/tree branches are excluded. Its actual slab trim footprint is approximately 487.50044 m²; the larger bounding box is not an accurate substitute for those trims.

## Mapped room curves

Each floor has a parent layer, such as `L00`, and child layers with the exact names below. Nested parent paths also work, for example `Building A::L00::Rooms`. The parent layer GUID is the stable floor ID. Object GUIDs remain the room, furniture and threshold IDs through resync; the document's runtime ID is session-specific.

| Child layer | Native objects | Notes / object user text |
| --- | --- | --- |
| `Rooms` | Closed horizontal planar curves | One boundary per room, at the floor elevation. Object name becomes the room label. Optional `tag`, `capacity`, `access`, `bedrooms`. |
| `Labels` | Native text objects | A contained text label is used when the room curve has no object name. Furniture text is never a room. |
| `Doors` | Straight curves | Door thresholds on room boundaries. |
| `Openings`, `Glazed`, `HalfWalls`, `Steps`, `Ramps` | Straight curves | Existing threshold contract; e.g. `height_m` for a half wall, `rise_m` for steps/ramp. |
| `Walls` | Straight curves | Enables the existing inferred-opening rule on shared room boundaries. A missing wall segment can therefore imply an opening; review the result. |
| `CountLines` | Straight curves | Existing line-counting contract. |
| `Entrances` | Straight curves | Street access, only on a ground or grade floor. Equal arrival shares when there are multiple entrances. |
| `Stairs` | Native points | Single-floor stair access. Required `width_m`, `rise_m`; `exit=true` by default. |
| `Elevators` | Native points | Single-floor lift access. Required `car_capacity`. |
| `Furniture` | Supported footprint/solid/block below | Optional `category`, `height_m`, `bottom_m`, `walk`, `see_through`, `use`. Object name is retained. |
| `Targets` | Native points | Required `type`: `desk`, `seat`, `counter`, `equipment` or `bed`. Optional `assignment` (`shared` by default) and `heading_deg`. Put targets in reachable space, outside blocking furniture. |

The parent layer may have `kind` (`ground`, `typical`, `parkade`, `roof`), `grade=true` and `floor_to_floor_m` user text. A parent named `L00` defaults to ground; other names default to typical. Explicit room tags and native target points are preserved. Missing destinations are disclosed as estimates: a furniture object is not silently counted as a seat. Programmes and assumptions remain reviewable in the web app.

Document units are converted to metres. Explicit properties ending in `_m` are already metres, independent of document units. Unknown/custom units are rejected. Floor elevation comes from the first stable-ID room curve; all room curves and access/target points must be on that elevation within 10 mm. Locked and hidden mapped objects are read. Layout-space annotation, instance-definition objects outside a mapped block, deleted objects and reference-model objects are excluded.

### Supported furniture geometry

- **Closed horizontal curves:** original polygon vertices are retained, including concavities. Non-polyline curves are tessellated from a detached copy with 5 mm chord tolerance and an explicit approximation warning.
- **Vertical single-profile extrusions:** exact profile footprint and measured top/underside. No mitered, tilted or multi-profile/holed extrusions.
- **Blocks:** exactly one closed curve inside the definition must have `bsim.footprint=true` user text. Nested instance transforms are applied to detached geometry. Set `height_m` on the placed block. The marked curve is a declaration of the whole block's footprint, so it should enclose the intended obstruction.
- **General Breps and meshes:** reported as unsupported and omitted with their object IDs. The adapter never substitutes an arbitrary bounding box or mistakes a table's lowest face for its whole footprint. Supply a separate, reviewed footprint curve on `Furniture` for these objects.

For a curve/block without `height_m`, the existing 0.75 m top assumption is reported as a warning. `height_m` means the top above this floor, not thickness; `bottom_m` is the underside. Complex frosted/perforated materials and furniture use profiles need the full plan contract; this first adapter does not infer them from render materials. Invalid properties are rejected by the shared web plan loader.

The simulator derives wall edges from room boundaries and thresholds. This adapter is not a general 3D rendering, arbitrary mesh-slicing, full multi-floor link or BIM conversion service. Solid space reconstruction is limited to the explicit architectural branches described above.

## Explicit saved-file mode

### Explicit architectural selection profiles

Models without the `Floor` / `Ext Walls` convention can use a reviewed profile. Pass the same profile to `SavedFileProvider(filename, profile=...)`, `RhinoProvider(document, profile=...)`, `capture_document(document, profile=...)` or `session.start(document, profile=...)`. Omitting it preserves the original convention-based path and output.

`profiles.FINAL_MODEL_LEVEL3` selects the owner's `0403 final model.3dm` structural slab by native GUID, derives its actual top elevation (8.000 m), and sections explicitly mapped architectural materials at 9.200 m. The separate façade slab at 8.049 m and balconies are not merged. Placed window blocks are expanded from detached definition geometry with their nested transforms; each component retains its instance GUID chain. Profile mappings and source IDs are review declarations, not inferred BIM semantics or hard-coded room polygons.

The selected frame and two leaves form one explicit door assembly. Its threshold comes from the two actual frame-jamb sections and their wall bracket. A rotated open leaf does not become a wall or determine the threshold angle. Unassigned crossing door components, missing selected objects and unsupported independent barriers block extraction. Missing native connections are reported per space; the connector does not invent doors, arrival access, room uses, occupancy or activity targets.

Open architectural surfaces remain in the detached source record. They are allowed only when their actual section linework lies outside the selected slab or is covered by supported solid material within the native source tolerance. An uncovered line inside the walking area raises `OPEN_SURFACE_BARRIER_UNSUPPORTED`. The kernel never closes these sheets into guessed volumes or substitutes bounding boxes. Source tolerance is explicitly retained in metres; the selected model uses 1 µm.

Mapped polyline guides receive the same audit using their actual plane-intersection points and coplanar segments. Even an uncovered crossing point raises `NATIVE_GUIDE_BARRIER_UNSUPPORTED`; guide curves are not blindly omitted. The owner confirmed that the remaining Level 3 doors have not been modeled. Three spaces therefore remain unconnected. Continue saved-file review with the available geometry; the tested linked pair establishes only that route. Full-floor circulation remains unavailable until the missing openings are supplied. Adding a threshold in the browser does not carve native wall material.

```python
from tools.rhino.bridge.profiles import FINAL_MODEL_LEVEL3
from tools.rhino.bridge.saved_file import SavedFileProvider
provider = SavedFileProvider(model_path, profile=FINAL_MODEL_LEVEL3)
# Live Rhino, using the explicitly chosen document:
# from tools.rhino.bridge.session import start
# private_pairing_link = start(document, profile=FINAL_MODEL_LEVEL3)
```

`SavedFileProvider(filename, branch=...)` uses an explicitly configured local `.3dm` path with the same detached section/reconstruction kernel. It reports **SAVED_FILE_MODE** on every review. It cannot observe unsaved Rhino edits and is not evidence of live host synchronization. No HTTP endpoint accepts a filename.

Install `requirements-saved-file.txt` into a chosen **local test environment**, then pass the provider to the existing `BridgeService`. The service retains the same token/origin/host checks. For example, from the repository root after installing those requirements:

```python
from tools.rhino.bridge.saved_file import SavedFileProvider
from tools.rhino.bridge.service import BridgeService
provider = SavedFileProvider(model_path, branch="DAYLIGHT - CDS::Level 3 - Offices")
service = BridgeService(provider, allowed_origins=["http://127.0.0.1:5175"]).start()
private_pairing_link = service.connection_link("http://127.0.0.1:5175")
# Keep this process alive while using the browser; service.stop() revokes pairing.
```

Saved-file reads retain a SHA-256 provenance record outside `plan.json`, check size/modification time during reading, and refresh after a save. Model contents are decoded as geometry/data only; embedded text is never evaluated.

## Local protocol and security boundaries

- Binds **127.0.0.1**, default port **18799**; never a LAN interface.
- Fixed `GET /v1/status`, `POST /v1/snapshot` and their CORS preflights. No execute, write, arbitrary path, file or shell endpoint.
- Data requests require a random session Bearer token, an exact allowed Origin, a valid loopback Host and a local client address. No per-request logging. Replies use `Cache-Control: no-store`.
- Maximum JSON request 8 KiB; response 16 MiB; four concurrent data requests and eight socket-reader threads. Socket reads time out after three seconds. At most one UI read is pending, with a ten-second caller wait; a cancelled callback that has not started will not read the document later.
- Native mapped objects are capped at 20,000, each outline at 4,096 vertices, and block traversal at 1,000 members / eight nesting levels. Unsupported geometry is explicit. A native operation already running on Rhino's UI thread cannot be forcibly interrupted; another read is rejected until it returns.
- Native access happens only inside `RhinoApp.InvokeOnUiThread`. HTTP, validation and hashing work on detached plain data. Geometry conversion uses `DuplicateGeometry`, `Curve.ToPolyline` and detached transforms; it never calls the older analyzer's document-writing conversion routine.
- Hosted HTTPS app origins can be configured, but browser local-network permission and mixed-content policies still apply. Use the local app origin for the first test. Do not disable browser security.

Protocol version is `behavior-sim-rhino/1`. See `fixtures/status.json` and `fixtures/snapshot.json` for exact responses. Snapshot requests contain only `{documentId, levelId}`. Errors have `{error: {code, message, details?}}`. A changed/closed document, missing floor, unsupported model, busy Rhino and rejected credentials have distinct errors. No token or time of export enters `plan.json`; unchanged native content yields the same revision and plan content.

## Verification

From the repository root, using Python 3:

```text
python -m unittest discover -s tools/rhino/bridge -t . -p "test_*.py" -v
```

The model, dispatcher and Rhino doubles run without Rhino. Solid tests require the pinned geometry packages. Transport tests bind temporary loopback ports and close them. `fixtures/native_floor.json` is a seeded detached model; the two original protocol fixtures are generated from it. `fixtures/solid_floor_sections.json` contains actual selected-branch sections for geometric regressions. `fixtures/final_model_level3_sections.json` contains the new model's actual provider output, including open sheets and guide intersections. Set `RHINO_TEST_MODEL` to the original daylight `.3dm` to enable its explicit original-file read/hash/repeatability check; otherwise that one test is reported as skipped. These are connector tests, not phase-gate modifications.

The explicit `0403 final model.3dm` Level 3 profile passes saved-file extraction: five simple spaces, one 1.920 m modeled doorway, 438.083150997 m² walkable area, 41 accounted-for non-solid surface sections and 82 covered/outside guide crossings. Its source hash matches the inspection inventory. Builder tests pass 59/59 with the original-file check enabled. The actual saved-file HTTP connection also passes the browser review/run/resync flow: explicitly reviewed test arrival and room-use assumptions generated two people, both arrived/departed, and four crossings of the native doorway were recorded. The first test assumption produced zero population and was correctly blocked by the UI; the revised test assumptions are recorded in `final-model-inspection/web-verification.json`.

On 2026-10-31, the owner confirmed that the missing doors have not been modeled and chose saved-file review for now. Live recovery is deferred. The current result verifies the connected pair, not circulation throughout the floor. Saved-file mode remains explicitly labelled and cannot observe unsaved Rhino edits. The original daylight model's earlier live proof below does not establish live synchronization for this new file.

For a **live** test, open a separate, prepared test model in Rhino. On the UI thread, with an explicitly selected document:

```python
from bridge.verify_native import verify
# For the supplied model, also assert independent full source coverage:
result = verify(document, branch="DAYLIGHT - CDS::Level 3 - Offices",
                expected_object_count=22471)
```

This compares source object IDs, geometry/layer CRCs, full attribute serialization hashes, exported attributes, selection, object counts and document modified state before/after two captures, and checks repeatable snapshot content. It separately enumerates active objects and block-definition objects, unions their GUIDs, and refuses a zero-object audit. `expected_object_count` checks coverage against an independent inventory. It first checks attribute serialization stability, so nondeterministic plug-in data causes a visible verification failure. Serialized source data stays local. The helper does not create or edit a test model. Then pair the browser, sync, and confirm that review precedes **Open and run**. Translate an intact selected branch in a separate test document; resync should retain its GUIDs, change the geometry/revision and leave the previous web plan untouched until opened.

**Live source capture, browser review and unsaved-edit synchronization are verified for the earlier daylight model.** The supplied saved `.3dm` was loaded into a separate Rhino test document. Two live native captures produced five spaces and four doors while preserving the fingerprints of **22,471 source objects: 13,615 active objects and 8,856 block-definition objects**, plus layer, selection and modified state. The first audit attempt exposed an empty enumeration caused by Rhino's instance-definition filter; that result was rejected, the verifier was fixed, and the full-coverage audit passed. The saved-file and live geometry also have independent comparisons against the original source.

The authenticated live HTTP connection was exercised through the production browser app. Translating all **65 selected-branch objects by 0.2 m** in the test document, without saving, changed the received geometry/hash while preserving native door GUIDs. Sync retained the previously opened plan until **Open and run**. The second run, using explicitly reviewed test assumptions, generated two people who arrived and departed. All 65 original geometries were then restored; the full 22,471-object fingerprint and original native revision matched the pre-edit state. Evidence is recorded in `daylight-integration/live-http-web-report.json` and `live-restore-verification.json` under the local test-artifact folder. This verifies the connection and this model's geometry/run path; it is not a claim of calibrated behavioural accuracy or arbitrary-model support.

The live host loaded Shapely **2.0.7** and an already available NumPy **2.0.2**, despite the startup's declared NumPy 1.26.4 requirement. The actual tested runtime is recorded explicitly; do not infer that package directives replace an already imported Python module. The standalone test environment used NumPy 1.26.4.

RhinoCommon API references: [UI-thread dispatch](https://developer.rhino3d.com/api/rhinocommon/rhino.rhinoapp/invokeonuithread), [detached curve approximation](https://developer.rhino3d.com/api/rhinocommon/rhino.geometry.curve/topolyline), [extrusion profiles](https://developer.rhino3d.com/api/rhinocommon/type/rhino.geometry.extrusion/).
