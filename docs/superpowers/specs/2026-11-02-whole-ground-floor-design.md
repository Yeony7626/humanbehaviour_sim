# Whole ground floor: customer and staff study

## Owner request and decision being supported

Show the whole Snowdon ground floor together, retaining its different elevations. Connect the cafe, outdoor dining, park and shops from model evidence. Test customers and staff so the designer can identify circulation conflicts, detours, gathering and dwell, then assess a specific improvement. This implements the five goals in docs/00-goal.md; moving dots alone is not acceptance.

Current source preview: `.playwright-mcp/revit/whole-ground-preview/index.html`, using actual detached native room/door geometry. Existing separate-floor replays remain evidence of the previous technical connection tests, not evidence of a connected whole-floor study.

## Source findings

- Block35 cafe/park datum: -1.8034 m; Block37 retail/lobby: -1.0541 m; Block43 retail: 0 m. Keep native XY and Z. Do not pack them as unrelated floor cards or flatten their simulation levels.
- Dining103 and Park104 share approximately5.05 m of boundary. The existing importer closes all boundaries unless it imports a threshold. Native boundary-element classification and floor/material evidence must establish the open section before it becomes passable.
- Cafe101 and Dining103 have a0.26035 m gap. Park/Dining and Shop105 are about0.219 m apart in projection but0.7493 m apart vertically. Proximity does not establish a passage.
- Cafe101D and park entryS11B retain modeled76.2 mm raised sills as steps. Nominal storefront proposals retain their source limitations. Existing source warnings remain visible.
- The current capture has room-volume sections and horizontal material sections, not complete ramp/stair landing paths, native boundary-element categories or seating geometry. Additional read-only capture is necessary; no doorway, ramp, landing, patio furniture or service point may be invented from a name or bounding box alone.

## Whole-floor review and visualization

One combined ground-floor selection contains all three grade levels under their native identities. The default view shows all adjacent footprints in their common world XY frame. Name spaces with short human labels; elevations remain visible per block. Focus/filter can isolate a block without discarding the assembly. Axonometric/3D retains actual Z, including verified connector paths.

Review distinguishes native/model-supported geometry, explicitly accepted scenario assumptions, and unresolved connections. A missing connection can remain visible and block an affected journey. It must not become an outside arrival or implicit cross-level jump. Source/model failure and a real planning shortcoming are different evidence categories.

Extend native review from its current single-level restriction to a bounded assembly of these three ground levels. Existing single-floor imports retain their behavior. IDs remain stable, native identity/document/phase guards and read-only capture remain in place. A source sync refreshes review; it does not silently accept new routes.

## Connections and simulation contracts

Read native boundary categories, open separator curves, exterior openings, floor/ground top surfaces, ramp/stair geometry and landing locations. Require bounded clear opening geometry, supported landings, consistent native elevations, and no intersecting unknown structural-failure bounds. A separator alone does not establish a clear route through glass or material omitted from capture. Infer neither a route nor a length from XY proximity. Unknown lengths/widths/landings are review issues.

Same-level verified open boundaries use the existing `Door.kind:opening` contract. Existing stairs/lifts use their current vertical links. Native ramp paths need a **real cross-level ramp link**, because current VerticalLink supports only stair/elevator. This is a proposed normative extension requiring owner spec approval and independent gate-author tests before core implementation. Do not encode a ramp as a stair, lift or flat doorway.

Proposed ramp contract: type`ramp`, two level/room/point stops, native rising path/footprint provenance, positive slope length and width, rise equal to stop-elevation difference, and an explicit editable speed factor (initial builder proposal0.9, consistent with existing ramp thresholds). Travel time is slope length divided by sampled free speed times speed factor. Geometry supplies rise/length/width; absent geometry stays unresolved. Ramps have no elevator wait and do not use stair-choice fractions. Do not exclude an actor merely because they avoid stairs; no accessibility-code compliance is claimed. Preserve deterministic ordering/draws for unchanged legacy plans.

Ramp traversal must have its own semantic identity in route events/metrics and visualization; it may not count as stair use. The implementation plan must enumerate any necessary frame-state/worker/record contract extensions. Existing record/log formats must remain readable, and an incompatible format change must be explicit/versioned. Display movement along captured connector geometry; do not depict teleportation or a vertical stair where a ramp exists.

If the native model lacks a required connector, show its endpoints and missing evidence. A user-authored proposed connector is a separate, explicitly reviewed design variant, never a hidden baseline repair. Stop for the owner on any new connector whose actual form/location cannot be established from source.

## Customer and staff scenarios

Use the existing explicit scripted-actor mechanism initially; do not silently activate the unbuilt retail/food automatic-demand skeleton. Seed controls all sampled choices. Display demand, dwell, start/end times, staff counts and journey assumptions before running and retain them through import, persistence, replay and export.

Builder-proposed editable starting scenario:2 hours,12 customer arrivals/hour for each cafe/shop venue,15-minute visit dwell, three cafe staff (counter/kitchen/runner) and one staff member per retail unit. These are assumptions, not source facts or calibration. Dining receives onward cafe visits, not a duplicate independent population. Park is a public route with optional explicitly selected dwell points. Native chairs/counters supply targets when supported; estimated targets remain distinctly labelled. Do not invent outdoor seating capacity.

Customers may visit public cafe/dining/park/shop destinations and onward venues only through verified routes. They cannot take kitchen/storage/staff-only shortcuts. Staff can travel between the cafe counter, kitchen and dining service points, or shop counter/storage when those destinations exist. Otherwise flag missing destinations instead of creating a fake backroom. Use verified arrivals; a dedicated staff entrance is not assumed from an unlabeled exterior door. Scenario assumptions, including which entrances are public, remain reviewable.

The first study covers walking, door/connector congestion, dwell and customer-staff encounters. Purchase/service queues, takeaway demand and operational staffing forecasts are not claimed. Surface these limits alongside results.

## What the designer gets

Record routes, trip completion/failures, travel time/distance by role and journey, venue dwell, door/connector counts, crowding and encounters. Show the location, affected journeys and source/run evidence for an issue. A longer route alone is not automatically a design defect. Offer a concrete design move only when it follows from an observed modeled condition; unsupported generic office recommendations must not imply that the public plan is problem-free.

Test at least one owner-reviewable variant against the same demand/seeds: for example a verified connection reopening or an explicitly proposed connector where baseline evidence shows a missing/long route. Choose the intervention after source audit and baseline results, not in advance. Compare travel, conflicts and completed journeys, retaining uncertainty.

## Acceptance and boundaries

1. All three blocks visible together in native XY; exact source elevations retained. A camera/filter change cannot change physics or hashes.
2. Every accepted opening/connector traces to native evidence or an explicit accepted variant. Removing a required link blocks the affected trip; no spawn/route jumps between disconnected levels.
3. Ramp/stair/door travel tests cover elevation/rise, length, traversal time and distinct route/metric semantics. Separate gate-author session specifies new normative tests; existing gates/fixtures remain untouched by the builder.
4. Customers cannot enter staff-only areas; staff complete supported service journeys. Missing destinations and unsupported connectors fail visibly.
5. Actual-model baseline journeys complete where verified connections exist; unsupported journeys are reported. Repeating plan/config/seed/build gives identical logs/events.
6. Actual browser combined review, 2D and3D replay, configuration persistence and role-specific evidence pass a separate test session. Owner visual/face-validation remains open.
7. A planning recommendation names the tested issue, location and measured consequence. If source information prevents a defensible connected study, report that limitation instead of declaring a successful whole-floor simulation.

Work stays within Phase6. Do not edit docs/spec.md, normative contracts or gate-author files until the relevant owner approval/gate-author checkpoint. Do not write to the original Revit model or deploy. Preserve the current dirty workspace.
