# Snowdon Towers Revit connection — scoped verification

L3 status, 2026-11-02: the live V5 capture and web review contain **18 spaces and 13 door connections**, including 308A, two proposed washrooms and a vestibule. Unit 204 remains upper-storey context, with its entry on L2. Six L3 units default to open plan / zero bedrooms. The native Level 3 trash chute is a service marker. Independent geometry and actual-core routing checks pass for these additions. Whole-floor behaviour and human visual/face-validation remain unverified. Earlier dated sections below retain the previous results for comparison.

Owner supplied `Snowdon Towers Sample Architectural.rvt` and approved an office-floor connection on 2026-11-01. No core, normative spec or authored gate changes.

## Actual source inspection

Original SHA-256: `33271010919acb2a0d0d040851393a511d86ea7fd9a1f4c054797ae03e5e44a1`; 94,691,328 bytes. A separate identical local copy was opened/upgraded in Revit 2026.5. The original hash remains unchanged.

First actual UI-thread capture: 34,615 non-type elements, 54 Rooms and 142 Doors. Document modified state was false before and after capture. Coordinates were converted from internal feet to metres.

Selected candidate: **L3 / New Construction**, elevation +5.7404 m. Native base-level rooms include **Office Unit 301, approximately 225.3 m²**, Corridor 302 and six residential/live-work spaces. These names do not establish internal office activity zones or attendance.

The office entry references **Stair S1**, a multistorey Room assigned to a lower base level. V1 incorrectly left that door unresolved when filtering solely by base level. The revised adapter captures native ClosedShell sections at eligible floors' walking heights, including the owning level. Actual revised capture connects Office 301 and Stair S1 through the native door. Full L3 review stages **15 room sections and 7 verified threshold proposals**, with spanning-room/floor-support limitations explicit. Six drawn objects are retained room-boundary voids, not imported furniture.

Revit reported six unresolved linked references. The owner continued the architectural document. Linked-model contents are not imported; this is not a complete multi-discipline model audit.

## Implemented checks and limits

The adapter reads on Revit's UI thread without transactions or saves. The live document guard combines persistent project identity with its exact normalized source-file path; copied/SaveAs files cannot satisfy the same guard. Revit managed Document wrappers were observed to change between captures, so wrapper tokens are not used as document identity. Native UniqueIds retain room/door identity. Conversion jointly selects level and phase, requires straight hosts and planar wall cutouts, bridges the proposed opening across finish-face gaps, and retains room voids as blocking footprints. Unsupported nesting and incomplete section linework are withheld explicitly. Fresh responses are read after atomic replacement, avoiding Windows reader/delete sharing conflicts.

Door spans use the smaller of nominal family Width and native cutout width. **Clear frame/leaf passage is not measured** and needs review. Independent Office 301/Stair S1 reconstruction finds zero overlap, zero removed native area and a shared 0.9144 m threshold; each room gains 0.175644353 m² of connecting strip. The native cutout is 1.016 m wide. The finish-face gap is 0.384174 m versus 0.3048 m nominal host width; the extra **79.374 mm** is explicitly flagged as an unverified finish-depth proposal. Stair S1's volume section does not prove a horizontal landing surface.

Furniture is inventoried; footprints and seats are not imported. On 2026-11-02, the owner requested source-based use prefills. Twelve clear uses are prefilled on L3. Office 301 is identified as office but needs open-plan/cellular confirmation; two elevator spaces need lobby/shaft confirmation. Studio labels supply zero bedrooms, while five live/work units retain empty bedroom counts. Names, uses and counts remain editable; missing details block running rather than becoming silent defaults.

Transport reuses the existing authenticated local fixed endpoints. It accepts no code or paths. Capture rendezvous requires a fresh matching request ID; stale responses/errors cannot satisfy a later request. Browser validation whitelists the Revit application/protocol pair and rejects a snapshot protocol change after pairing.

## Current verification

- Revit 26.5/.NET 10 add-in builds: two SDK reference warnings, zero errors.
- Final scoped verification passes **41/41 Python regressions, 37/37 Revit/native UI tests and UI typecheck**. Production build passes with its large-chunk advisory. Actual browser checks confirm prefilled stair use, studio bedrooms = 0, unknown live/work bedroom count empty/required, Office identified with layout unresolved, and the three recovered enclosure proposals.
- Latest full UI run: **503 passed, three failed**. One existing assertion failure is `test/colourRoles.test.ts`, `colour.no_hex_literals_in_layers_and_charts`, skin-colour literals in the already modified `src/layers/actors.ts`. Two tests hit the existing 5-second timeout under load (`p6-import` round trip and `tier2-ui` coffee-bar growth); the separate test agent reran those two files with one worker and unchanged timeouts: **5/5 pass**. The full-suite record remains a failing run. Neither actor styling nor the gate was changed for this connector.
- Actual live Revit → authenticated HTTP → browser review → existing worker passed on the **Office 301/Stair S1 subset**. Five seeds completed 12-hour days. The exported day-1 run record reports **4 generated, 4 arrived, 4 departed**, mean occupant distance **16.5563 m**, and no route-failure warning. The expected typical-floor warning is retained. Playback advanced from 08:39 to 09:00 and paused successfully. This does not validate a whole-floor mixed-use population or unsaved-edit synchronization.
- Test assumptions: Office 301 as open plan, 20 m²/person, 12 estimated destinations; Stair S1 as stair; arrival at (-31.2, 6.6675), 1.2 m assumed width and 3.2766 m rise from the adjacent native levels. The arrival point and additional doorway finish depth need architectural confirmation. Exact rise input initially failed the UI's 0.1 m step constraint; a reproduced regression now permits source precision.
- Full L3 was then staged/resynced without replacing the office replay. Owner-facing review contains all 15 sections, seven doorway proposals, source-based programme prefills and required missing information. Whole-floor simulation has not been run.

Local evidence: `.playwright-mcp/revit/`, including `session/capture-v1.json`, current revised `session/capture.json`, `web-run-record.json`, `web-five-days.csv`, `web-reviewed-test.jpg`, `web-replay.jpg`, full-floor screenshots and build/test logs. Pairing credentials do not belong in this report. Human visual and face-validation gates remain open.

## Missing enclosure correction, 2026-11-02

The owner annotated two accessible washrooms, a vestibule and a chute area omitted by Room-only extraction. These enclosed spaces have no authored Revit Room objects. The expanded reader captures native wall/column/floor solid sections, door/window cutouts and fixture evidence for L3. Furniture does not define room boundaries. Labels keyed to native door Marks carry the owner's supplied uses without changing geometry.

Independent reconstruction of the v3 capture found three non-overlapping proposals: washroom 301C **4.647086502 m²**, vestibule **10.136295714 m²**, washroom 302A **2.770308436 m²**. Each lies entirely on captured floor support, outside captured walls and authored rooms, with perimeter covered by captured structure and verified aperture closures. Their native door Marks are respectively 301C; 301B/S23/302B; and 302A. Together they produce an 18-room / 12-opening candidate. This result is relative to captured material, not a claim that all source material succeeded.

The reviewer found one failed material export and a chute fixture selected from the storey below. Revised code removes unused material properties that could abort an otherwise completed section export, withholds unassigned-room proposals if any structural material fails, filters fixture evidence by positive vertical overlap above the selected floor, and phase-filters native doors/windows/fixtures. Trash remains a native service marker, not an invented walkable room. Native room outlines, source identity and source-use evidence remain reviewable.

Expanded capture also exceeded the previous 10-second bridge limit. The bridge now permits 60 seconds and the browser 75 seconds, with cancellation and fresh request matching retained. A 25-second client regression reproduces the previous timeout and passes after the change.

Separate final code verification: **35/35 Python, 37/37 Revit/native UI, UI typecheck and production build pass**. The v4 add-in builds with two SDK reference warnings and zero errors. Live v4 capture and final browser verification are pending the owner's Load Once response after the explicitly approved saved-test-copy restart. No claim of missing-enclosure completion or whole-floor simulation is made at this checkpoint.

Two additional focused builder regressions then raised the Python total to **37/37 pass**: a door absent from the selected phase cannot close a proposed enclosure, and unverified/historical plan annotations cannot classify rooms or create service markers. Current TextNotes lack view-phase provenance and are omitted; the owner hints and native fixture evidence do not depend on them. The separate reviewer confirmed the structural-failure and correct-storey safeguards. Revit was reopened after the owner explicitly confirmed saving and approved closing the test instance; the unsigned v4 prompt awaits the owner.

## Final V5 live verification

The V4 material-metadata change did not resolve the source failure. V5 records the exact native failure and its bounds, and exports TextNotes only from views in the selected phase. The owner loaded V5. Fresh capture remains unmodified before and after reading.

The unreadable element is exterior rainscreen wall `27f91e31-2bdf-4a66-a13f-6fbddb02715b-001d48e5`; triangulation returns no usable mesh for a face. Its native XY bounds are (-12.0015, 12.709525) to (19.169825687, 13.0302). These bounds only veto proposed geometry; they never supply room outlines. Unknown bounds withhold all derived enclosures, and known bounds withhold intersecting proposals, doorway closures and final added passage strips, including between authored rooms.

The three target proposals are spatially clear of this failed wall. Independent review finds zero floor-outside area, zero captured-wall overlap and zero authored-room overlap. After doorway patches their minimum distances from failed bounds are **6.8736 m** (vestibule), **16.0403 m** (301C) and **6.6278 m** (302A). All 12 added door passages have zero overlap with captured walls or failed bounds; the nearest is **3.171662 m** away. All door spans are 0.9144 m nominal proposals. One boundary differs by 0.5 µm after snapping, within existing tolerance. Original walkable area and blocking holes are preserved.

Actual browser sync stages **18 spaces, 12 openings and six retained boundary-void objects**. Washrooms 301C/302A prefill `wc`; the vestibule prefills `corridor`, using the owner's annotated labels. The chute marker retains the correct L3 native fixture `fb95c51c-9702-490b-bcfe-18cd09d63932-000dc9e8` at (1.8034, 6.0833). It is neither a room nor an automatic simulated destination. Room uses/capacities and source notes remain reviewable; missing office layout, unit bedroom counts, lift roles and arrival prevent an accidental whole-floor run.

Separate final test session passes **41/41 Python regressions** and **1/1 actual-capture routing test**. The latter validates the converted 18-space/12-door plan and paths from the technical-test arrival to all three proposed rooms on the actual 0.25 m core grid. Test-only assumptions: Office 301 open plan, 20 m²/person, 12 desk destinations; one WC destination each; other source programmes inactive; S1 arrival as previously recorded. These assumptions do not overwrite the owner-facing review and do not establish whole-floor behaviour.

Final UI copy checks (19/19 focused tests), typecheck and production build pass after clarifying native versus proposed counts and suggested-use provenance. Existing full-suite failures remain recorded above. Original RVT SHA-256 remains unchanged. Evidence includes `full-L3-enclosures-snapshot.json`, `live-route-results.json`, the local routing test/config, `web-L3-office-washroom.jpg`, `web-L3-vestibule.jpg` and `web-L3-washroom-chute.jpg` under `.playwright-mcp/revit/`. Human gates remain open.

## Lift role correction

Owner testing found that the review asked for lobby/shaft confirmation but offered no shaft choice. Room Use now explicitly offers **Lift / elevator lobby** and **Lift / elevator shaft — not walkable**. Lift arrival remains in the Arrival tab, located in a lobby or landing rather than inside the shaft.

The shaft choice stores a UI review role, uses the existing `other` programme with zero activity capacity, and adds an existing-contract blocking obstacle covering the selected room. It introduces no new core programme or normative contract. Changing back removes only that managed footprint, preserving source furniture. Draft validation rejects shaft metadata without its matching blocker. Arrival placement rejects a shaft; changing an existing arrival's room into a shaft blocks readiness until the arrival is moved.

Separate test-agent verification: **40/40 Revit/native UI tests, typecheck and production build pass**. Regressions exercise the actual core walking grid, arrival rejection, reversible role changes and footprint validation. No core or normative changes. The live Revit review exposes both choices in the elevator Use dropdown with the Arrival-tab guidance. The owner was actively inspecting E1/E2 during verification; no role was applied on the owner's behalf.

## Automatic arrivals, 2026-11-02

The owner requested that exterior entries, stairs and lifts supply arrivals automatically. The converter now stages source-backed one-stop links rather than requiring every point to be placed manually. The existing arrival/entrance contracts remain unchanged.

Actual L3 generates **five arrivals: S1, S2, S3, E1 and E2**. Stair points are on captured floor support **inside** their stair enclosures, so incoming/outgoing routes still cross the verified stair doors. Elevator points are on supported office/corridor floor outside the shafts, located from native `Elevator Door-Center` equipment and shaft boundaries. Native lift-door evidence plus zero floor support inside E1/E2 also establishes their shaft roles and matching blocking footprints.

Arrival points in source metres:

| Core | Point | Native floor-edge clearance |
|---|---|---:|
| S1 | (-30.978413, 6.6675) | 0.301562 m |
| S2 | (-12.9667, 6.3547) | 0.341250 m |
| S3 | (13.37849811, 0.2635875) | 0.301563 m |
| E1 | (-29.0957, 7.1875) | 0.750000 m |
| E2 | (-0.3302, 5.2571) | 0.750000 m |

Independent review confirms all five 0.2 m arrival disks lie entirely on native floors and avoid walls, blocking polygons/segments and unreadable structural bounds. Connecting 0.4 m-wide sweeps avoid those barriers. Small areas absent from captured Floors are confined to the existing verified doorway portal strips: S1 0.0793752 m², S2/S3 0.00254 m² each; threshold floor/finish remains an explicit assumption. No unsupported area is accepted elsewhere along those sweeps. Lift sweeps remain on captured floor to floating-point precision. Multiple distinct doors without a unique supported landing remain unresolved rather than selecting an arbitrary entry.

Widths (1.2 m), lift capacity (8), nearest-lower-level rise (3.2766 m here), and existing run-config waiting/boarding values remain editable assumptions. Native object IDs, landing-room IDs, location evidence and assumptions accompany each detected arrival. The Arrival tab initially selects an existing source arrival, displays its values, and allows correction, addition or removal. Missing ground entries receive an exterior-door message, not an instruction to add an upper-floor stair.

Street entry requires an explicit grade level (source grade or an explicit Ground-level name), a native exterior-host door function and a verified cutout on the room boundary. A null adjacent Room alone never implies outdoors. Detached conversion tests cover this branch. **No actual Snowdon ground/site-entry test is claimed.** The new add-in build exports exterior host Function and compiles with two SDK warnings/zero errors; the current live L3 test continues using the owner's loaded V5 capture, whose existing stair/lift evidence is sufficient. No additional Revit restart was needed for L3.

Separate verification passes **55/55 Python regressions, 43/43 Revit/native UI tests, typecheck, production build and the actual-capture core-routing test**. All five automatic arrivals reach the test office on the 0.25 m grid. Removing each stair's own verified door makes its route unavailable, demonstrating that stair-door crossing is retained. All three recovered spaces remain reachable. The model test uses the same explicit office/WC occupancy assumptions; whole-floor behavioural accuracy is not established.

Live browser verification confirms the five detected markers, preselected source arrival, populated position/type/capacity fields and editable controls. The previous manual-arrival readiness message is absent; the remaining checks concern office layout and unknown unit bedroom counts. Source shaft roles and blocking footprints are present. No occupancy choices or arrival corrections were applied on the owner's behalf.

Evidence: `full-L3-auto-arrivals-snapshot.json`, `automatic-arrivals-analysis.json`, updated `live-route-results.json`, `web-automatic-arrivals.jpg` and the local routing test/config under `.playwright-mcp/revit/`. Human visual and face-validation gates remain open; original source geometry is not modified.

## Door 308A and unit interpretation, 2026-11-02

The owner confirmed that 308A's original +254 mm opening offset is a modeling error and should be treated as an ordinary door. A native-ID-specific local correction retains that evidence without relaxing other apertures. The actual 0.9144 m nominal opening bridges a 0.155575 m finish-face gap. Independent geometry review found zero added-passage overlap with blocking geometry or unreadable structural bounds. The latest live capture already places the opening at floor level; the correction remains idempotent.

Unit 204 is the upper portion of a unit entered on L2: visible context, zero destination capacity, no duplicate L3 household or independent L3 door demand. Private internal movement between storeys is not modeled in this single-floor review. Six L3 residential units default to open plan / zero bedrooms. Explicit source counts can override that default; optional correction replaces the mandatory question. General bedroom recognition from arbitrary nested geometry is not validated.

Manual internal doors now use two room choices, editable width and one wall click to stage a preview. Apply commits the room threshold and door together. The helper rejects wide/unrelated gaps, blocked structure, third-room overlap, conflicting openings and unknown structural-failure bounds. Collinear native boundary fragments are normalized before placement. Advanced endpoints remain available.

Independent final checks: **59/59 Python tests, 54/54 focused UI tests, typecheck and production build pass**. Two actual-capture integration cases pass: corrected source routing/population and manual placement on the original missing-308-door snapshot. Removing 308A blocks its route. Unit 204 adds no household, and zero-bedroom defaults introduce no readiness issue. Browser sync visibly showed **18 spaces / 13 openings / five arrivals**. Final hands-on one-click placement was not completed because the browser moved into a running review during inspection; the running review was left alone. Evidence: `full-L3-corrected-snapshot.json`, `manual-308-proposal.json`, `live-route-results.json` and `web-corrected-L3-review.jpg` under `.playwright-mcp/revit/`. Human visual/face-validation remains open.

## Level 1 cafe and retail acceptance, 2026-11-02

The owner requested ground-floor cafe/retail studies. The native test reader now captures four explicitly selected structural levels and identifies three native L1 grade levels. `--ground-only` lists those three grades separately. Ground room sections and doors owned on another elevation are excluded; no inter-block walking connection is invented. Existing L3 behavior and source contracts are unchanged.

Final native capture: `.playwright-mcp/revit/capture-ground-v4-native.json`, captured 23:00:50 UTC, `modifiedBefore=false`, `modifiedAfter=false`. Read the current native rendezvous from the desktop environment: the restricted execution environment retained an older session/capture.json view. Fresh uniquely named capture artifacts avoid that stale evidence.

| Native level | Review spaces | Connections | Outdoor entries |
|---|---:|---:|---:|
| L1 - Block 35, cafe/park | 9 | 7 | 1 |
| L1 - Block 37, retail/lobby | 10 | 8 | 4 |
| L1 - Block 43, two retail units | 2 | 4 | 4 |

Four cafe enclosures (including two fixture-classified washrooms) are recovered using native wall/floor sections. Door 101D links the cafe to Pocket Park104; S11B connects the park to outside. Both retain the native **76.2 mm raised sill** as `kind:steps`, not an ordinary accessible door. Native upward-facing floor intersections use the uppermost finish above overlapping structural/finish slabs. A small modeled sill up to150 mm is accepted only with native floor contacts on both sides, retained evidence and an explicit review note. The owner-corrected 254 mm L3 opening remains a separate scoped ordinary-door correction; it is not generalized.

Storefronts 105D,109A,108C,108D and source stair doors can lack a LocationPoint and IFC cutout. The reader first attempts exact native curtain-cell identity where available. Its fallback checks actual instance solid-edge extents against native nominal Width/Height in a straight curtain-wall host. Those are explicitly labelled **family-geometry proposals**, not measured cutouts or clear jamb widths. Unknown/zero dimensions stay withheld. A one-micrometre boundary-contact tolerance fixes floating-point roundoff; it does not enlarge room/door tolerances generally. Native source exterior-host Function and an explicitly configured grade are required for street proposals. The E2 ground shaft is blocked without inventing another street arrival.

The automatic core population still supports offices/homes, not general retail customers. A separate **Public visit study** therefore uses the existing scripted-actor contract: reviewed visits/hour per public room, dwell minutes and study hours. The defaults are12 visits/hour,15 minutes dwell,2 hours; these are scenario assumptions. Arrivals are evenly spaced; final dwell plus five minutes are reserved for departure. Public cafe is distinguished from its staff kitchen. Named outdoor areas permit public walking, with zero inferred seating/demand. The helper checks public room connections and actual walk-grid routes to every selected estimated destination. A blocked shaft cannot pass merely because a room-graph route exists.

Reviewed run settings now travel through one shared import-registration path from either landing/import or studio. Scene identity includes explicit run settings, and browser storage restores them. Live testing caught and fixed a prior handoff that dropped the customers and ran an empty office scenario.

Independent acceptance: **73/73 Python tests,61/61 focused native/Revit/public-study UI tests,typecheck and production build pass**. Four actual-capture studies pass with generated/arrived/departed counts: Block35=2/2/2,Block37=2/2/2,Block43=4/4/4,Shop109=2/2/2. These technical cases use3 visits/hour per room,1-minute dwell,1-hour duration. Repeated runs give byte-identical trajectory logs and matching events/records. The cafe door-removal control blocks readiness. Live browser cafe test runs10 visits over1 hour with5-minute dwell and shows people, trails and door totals. The corrected live retail run also completes and opens a non-empty replay:20 visits over1 hour,5-minute dwell; peak visible occupancy4. Both cafe and retail replays show people, trails and door totals and are left open at10x speed. Evidence: web-live-cafe-public-study.jpg and web-live-retail-public-study.jpg. A final regression confirms that changing a cafe to storage removes its customer demand.

Limits: no calibrated demand claim; no kitchen-service/purchase queue or takeaway choice; no inferred outdoor dining seats; no simulated journey between different ground elevations. Unresolved source openings, incomplete structure and missing links retain their diagnostics. General cafe/retail automatic design recommendations and human face-validation are not established by these scripted technical tests. Original source RVT is not written.
