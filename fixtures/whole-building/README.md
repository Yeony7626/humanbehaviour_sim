# Whole-building gate fixtures (spec §13 P6 "Whole-building Snowdon", §11.8)

Gate-author fixtures (test agent, 2026-11-04). The coding agent builds against them and may not edit them. Every
expected value is a hand value in the file's `meta`; none was read from the code under test, except `pins.json`, which
records the outputs of the unchanged code at this commit (building.untouched_unchanged asks for exactly that).

| file | used by | what it is |
|---|---|---|
| `native-capture.json` | `tools/revit/bridge/test_building_assembly.py`; `meta.plan` by `packages/sim-core/test/p6-whole-building.test.ts`, `packages/ui/test/p6-native-building.test.ts`, `packages/ui/test/p6-ai-read.test.ts` | a hand-written Revit capture in the bridge input shape (+ `meta`) |
| `mixed-small.json` | `p6-whole-building.test.ts` | a hand-written plan.json (§13 description) with `meta` hand calculations |
| `pins.json` | `building.untouched_unchanged` | resolved-config, run and plan pins recorded on phase-1 `284086e` src |
| `red-baseline.txt` | report | which new lines are red on the unchanged src, and why |
| `native-open-edge-blocked.json` | `tools/revit/bridge/test_open_edges.py`; `meta.draft` by `packages/ui/test/p6-native-building.test.ts` | Snowdon follow-up (a): `native-open-edge.json` plus a raised surface and a planter on the park edges; `meta.followups_pins` for `building.followups_bridge_untouched` |
| `open-edge-blocked.json` | `packages/sim-core/test/p6-whole-building.test.ts` | follow-up (b): `open-edge.json` plus an obstacle on `E-park-west`; pre-amendment `populationHash` pin |
| `native-raised-dining.json` | `tools/revit/bridge/test_seat_datum.py`; `meta.draft*` by `p6-native-building.test.ts` | follow-up (e): dining room floor 0.61 m above its level, six chairs |
| `resi-context-more.json`, `resi-context-more-open.json` | `p6-native-building.test.ts`; the open plan also by `p6-whole-building.test.ts` | follow-ups (d), (f): parking level, named residential rooms, rooms reached only through homes, sections |
| `staff-wc.json` | `packages/sim-core/test/p6-whole-building.test.ts` | W12 staff washroom trips: café + shop staff, two WCs; hand E[N_i], seeds, pre-amendment populationHash pins |
| `native-3d.json` | `tools/revit/bridge/test_reading_3d.py`; `meta.draft_3d*` by `packages/ui/test/p6-reading-report.test.ts`, `p6-native-building.test.ts` | W14 3D reading: a hand-written captureVersion 8 capture (every W14.1 field, in the v8 add-in's shape), hand `meta.expected`, variants v1 / s1-l2-door, and the `building:` drafts W14 implies (hand edits listed in `meta.draft_3d_why`) |
| `native-3d-v7.json` | `test_reading_3d.py`; `meta.plan` by `p6-reading-report.test.ts` | the same capture with every W14.1 field removed (v7); `meta.pins`: pre-amendment `building:` pins of it, `native-open-edge-blocked.json` and `native-raised-dining.json` (`reading3d.fallback_when_absent`) |
| `cafe-seating.json` | `packages/sim-core/test/p6-whole-building.test.ts` | WB45 `public.cafe_seating`: `public-space.json` plus a mezzanine dining room on level M (four seats, café stair); hand configs, seeds and seat-hold rule in `meta` |

## Capture fields the add-in does not write yet (gate-author readings, A)

§11.8 W2 / W3 need source facts the add-in (`tools/revit/addin/App.cs`, captureVersion 7) does not capture. The fixture
writes them in the capture's own conventions (camelCase, metres, `levelId` / `phaseId`, native ids); the add-in and the
bridge are expected to read these names:

- `stairs[]` (top level): one row per native `OST_Stairs` element: `{ id, name, category: "OST_Stairs", phaseId,
  bounds: [[minX, minY, minZ], [maxX, maxY, maxZ]], runs: [{ id, lengthM, widthM?, baseElevationM, topElevationM }] }`.
  The z span of `bounds` is the element's vertical extent ("spans the level's elevation", W2). `widthM` absent = the run
  width was not captured (stair Y → WB4 1.2 m, assumed). A stair element with no stair room around it (here `st-u205`, inside
  Two Story Unit 205) is a unit's private stair (WB13).
- `enclosureGeometry[].fixtures[].facing: [x, y]`: the native `FacingOrientation`, as `furnishings[]` already carry it (W3
  "moved 0.6 m along its native facing"). Plumbing fixtures are `category: "OST_PlumbingFixtures"` rows of that list (as
  captured today, with `family`, `point`, `bounds`); the café's coffee machine and microwave are plumbing-fixture rows too
  (W3 reads the café mapping under the same `OST_PlumbingFixtures` sentence).
- A lift car is one multistorey native Room named "Elevator <n>" (number E1 / E2 / E3) with a `sections[]` row for every
  level it passes, as Snowdon's Stair S1 is one multistorey Room; a native lift door is an `Elevator Door-Center` row in that
  level's `enclosureGeometry[].fixtures` (as built for L3). A stair room is likewise one multistorey Room with a section per
  level.

Everything else is the as-built capture shape (`tools/revit/bridge/test_convert.py` `source()`). The capture was checked on
the as-built bridge level by level (`build_snapshot(source, "doc-wb", "<level>:ph")`): every door verifies, each stair and
lift finds its landings where the fixture says, both street doors give entrances (`native-capture.json` `meta.sanity`).

## `meta.plan`

The hand-written contract-1 plan of the same building at wall centrelines, carrying the W1–W4 facts as the `building:`
assembly must give them. It is not the bridge's byte output: the bridge patches door strips and chooses per-level ids for
multistorey rooms (`<native id>@<level>` here is the gate author's choice; no test pins the bridge's ids). It carries
`native_source.buildingAssembly { id: "building:ph", levelIds, phaseId }` (reading, beside the as-built `groundAssembly`) and
`native_source.excludedLevels` (W1).

## Snowdon trimmed capture (W14.7; held, not committed)

`snowdon/capture-v8-trimmed.json`, `snowdon/expected.json` and `tools/revit/bridge/test_snowdon_reading.py` (`reading3d.snowdon_expected`)
are ready but not committed: the W14.7 trims (drop `furnitureMeshes`, enclosure `annotations`, `sourcePath`; floor faces as
loops only in `floorGeometry` and `groundGeometry`; the v8 capture has no enclosure material triangles) plus every float rounded to
9 decimals give 5 949 645 bytes, against the WB60 budget of 3 MB. Without rounding the W14.7 trims give 8 268 356 bytes. The
remaining mass is rows W14.7 keeps: enclosure `solidSections` (2.1 MB), floor-face loops (2.0 MB incl. ground), room
`loops` / `sections` (1.1 MB). Recipe (deterministic): json.load the owner's v8 capture; pop `furnitureMeshes`, `sourcePath`; set
every `enclosureGeometry[].annotations` and every `floorGeometry` / `groundGeometry` `surfaces[].triangles` to `[]`; round every
float to 9 decimals (-0.0 written as 0.0); json.dumps(separators=(',', ':'), ensure_ascii=False), key order as captured, UTF-8,
one trailing newline. With the triangles gone, the as-built W8 / W10 triangle tests (`surfaces.py`, `furnishings.py` support) and
furniture footprints (`furnitureMeshes`) read nothing on this fixture; `reading3d.snowdon_expected` asserts none of them.
