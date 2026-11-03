# Rhino web connection implementation plan

> **For agentic workers:** Use separate ownership for the native adapter and browser integration. Preserve concurrent edits and read-only phase gates. The owner approved the flow described in chat on 2026-10-30; implement this bounded Rhino-first import extension within Phase 6, not a new simulation phase.

**Goal:** An architect synchronizes a selected Rhino floor into the existing web simulator, reviews the received model, then explicitly opens and runs it. Rhino source geometry remains unchanged.

**Architecture:** A local, read-only Python 3 connector running inside Rhino exposes fixed snapshot endpoints. The browser pairs with that connector, stages and validates the snapshot through the existing plan loader, and uses the existing imported-scene/run pipeline only after the user chooses Open and run. MCP can start and inspect the native connector; ordinary Sync/Run buttons work without an assistant.

**Tech stack:** Existing React/TypeScript/Vite and browser workers; Rhino 8 Python 3, RhinoCommon, Python standard-library HTTP server. No additional cloud service or simulation dependency.

**Spec:** Approved chat flow: web simulation connected to authoring software; explicit Sync floor; source model not modified; Rhino first and Revit later. docs/spec.md remains normative for plan.json. docs/00-goal.md remains the product goal.

## Constraints and implementation choices

- No sim-core, worker protocol, normative spec/decision/diagram or phase-gate edits.
- Preserve the completed PDF work and its honest limits. PDF remains a fallback.
- No Revit source-kind/schema addition. A future Revit adapter needs its own source-contract decision.
- Native room outlines, labels, openings, access and object identity are read directly. Rhino's general geometry is not automatically BIM: missing semantic mappings are diagnosed. No pixel recognition or arbitrary box substitution.
- Initially support the existing `<floor>::Rooms/Labels/Doors/Openings/Glazed/HalfWalls/Steps/Ramps/Walls/CountLines/Entrances/Stairs/Elevators` conventions. Extend with Furniture and Targets layers. Stable native GUIDs identify objects; source timestamps do not change plan hashes.
- Closed planar footprint curves are exact supported furniture inputs. Supported 3D objects/blocks may supply trustworthy footprint geometry and measured heights; unsupported forms produce explicit diagnostics, never silently labelled exact bounding boxes.
- New extraction uses an explicit RhinoDoc handle and detached geometry. Do not reuse plan_analyzer.py's mutating ConvertCurveToPolyline(delete_input=True), implicit sc.doc or index-based entity IDs.
- Review occurs in the connection screen; the existing application auto-runs on opening an imported scene, so the final button is explicitly **Open and run**. Sync alone never starts a worker or replaces the current plan.
- Credentials live in memory, never plan.json, IndexedDB, logs or URL queries. A connector launch link may transfer credentials in its fragment; consume and remove it immediately.

## Native protocol v1

Bind only `127.0.0.1`, default port 18799 (configurable at startup). Every data request requires a random session Bearer token, an allowed exact browser Origin and valid loopback Host. Handle preflight only for allowed origins. No arbitrary script, filesystem or model-write endpoint. Bound body sizes, requests, UI wait and response sizes; report disconnect, stale document, unsupported geometry and busy Rhino distinctly.

`GET /v1/status`:

```ts
{
  protocol: 'behavior-sim-rhino/1', application: 'Rhino', applicationVersion: string,
  document: { id: string, name: string, unitSystem: string },
  floors: { id: string, name: string, elevationM: number, roomCount: number, furnitureCount: number }[],
  ready: boolean,
  diagnostics: { severity: 'warning'|'error', code: string, message: string, objectIds?: string[] }[]
}
```

`POST /v1/snapshot`, JSON body `{ documentId: string, levelId: string }`:

```ts
{
  protocol: 'behavior-sim-rhino/1',
  document: { id: string, name: string, unitSystem: string }, levelId: string,
  revision: string, plan: unknown,
  diagnostics: { severity: 'warning'|'error', code: string, message: string, objectIds?: string[] }[]
}
```

The browser rejects mismatching documents/floors and obsolete asynchronous responses. Revision is a deterministic digest of the native snapshot; the existing plan loader's hash remains authoritative for simulation caching. Connection metadata remains outside plan.json. Errors use `{error:{code,message,details?:string[]}}` with appropriate status codes. Python only reads Rhino data on its UI thread using InvokeOnUiThread; background threads handle HTTP and detached data only.

Connection link: the web app's existing origin with `?panel=connect` and fragment `rhino=<URL-encoded JSON { endpoint, token }>`. Endpoint must be HTTP loopback with an explicit port and no credentials/query/fragment/path except optional trailing slash. Do not follow redirects. The connector allowlist defaults to the stated local app origin; hosted HTTPS origin support is configurable and subject to browser local-network permission. No automatic browser opening is needed in the library API.

## Ownership and tasks

### Native connector — worker

- [x] New `tools/rhino/bridge/` extraction, HTTP transport, runnable start script and setup README.
- [x] Pure-data tests for deterministic conversion, units, native IDs, room/door/access references and furniture footprints.
- [x] HTTP tests for pairing/auth/origin/host, limits, document change, unknown floor, timeout and clean stop.
- [x] Native read-only checks preserve object GUIDs/counts/geometry hashes; live test in an isolated document covers all 22,471 active and definition objects.

### Browser connection — worker

- [x] New `packages/ui/src/import/native/` client, in-memory connection state and intake/review UI, preserving the approved white studio design.
- [x] Landing and studio connection entries; Sync floor stages a candidate; Open and run reuses existing imported-plan handling.
- [x] Explain setup/disconnection/missing room definitions; show the selected floor, received rooms/furniture, warnings and reviewable programmes. Native furniture identity is preserved.
- [x] Cancelled, failed, stale or invalid sync leaves the previous imported plan unchanged. Repeated identical snapshots remain the same plan hash.
- [x] Unit and browser checks for pairing, snapshot validation, review-before-run, resync, failure recovery and offline saved-plan reopening.

### Integration — root and independent tester

- [x] Independently run connector tests (27), browser unit/component tests (13), typecheck/build and built-browser fixture flow (1). Actual HTTP service-to-Chromium verification also passes without interception; provider is a detached synthetic floor, not a live Rhino document.
- [x] Verify actual Level 3 Offices, sync after an unsaved source edit in a separate test document, stable IDs, unchanged-source reads and complete restoration.
- [x] Verify browser simulation still uses the existing workers and recorded plan/config hashes.
- [x] Report exact supported geometry and live-verification limits; leave the owner visual gate open.

## Known environment condition

At implementation start no Rhino MCP slot was connected. Router spawn reported an OS process-launch restriction; a separately launched Rhino process did not remain running. The owner has been asked which model to use or to open it. This does not block connector/client development and isolated protocol tests; do not claim live Rhino verification until a document is actually reached.

The owner subsequently connected Rhino. The real Level 3 floor now passes live extraction, authenticated browser review, simulation, unsaved edit/resync and restoration checks. See the completed Level 3 plan and `../../../packages/ui/RHINO-CONNECTION-VALIDATION.md`; the original startup limitation is resolved. The human visual gate remains open.
