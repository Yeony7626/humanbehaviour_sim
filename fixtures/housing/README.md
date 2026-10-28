# fixtures/housing — P6 housing gate (R14 step 3)

Test agent, gate-author (spec §13 P6 "Housing (R14 step 3)"; owner 2026-10-22, D1–D10, step 3; the seven gate amendments
approved by the owner 2026-10-27). The coding agent builds against these files and may not edit them. Every room in every
plan here states its `tag` (so a label never decides a tag); hand values and their derivations are in each file's `meta`.

| file | used by | what |
|---|---|---|
| `residential-typical.json` | p6-housing, p6-access, ui p6-housing-diagnosis | 42 units on L01–L03 (96 residents, T10), ground L00 with corridor, lobby (+ amenity programme zone, capacity 1), parcel room, laundry, garbage room, bike room, storage, gym (amenity), two-car lift bank in one lobby per level (interval_s 90 whole bank), exit stair, street + lane (loading) entrances; `meta.diagnosis_triggers` names the feature planted for each §11.5.1 problem type |
| `open-plan-no-doors.json` | p6-housing `zones.programme_zone_destination_in_open_room` | open room R1 with desks and a café programme zone Z1 (no threshold between them); R2 café room as the next nearest space; variants base / full / targets in `meta` |
| `access-matrix.json` | p6-access | one room per access case, a stated group array, a zone; hand `groups` / `admitted` per actor; loader error patches |
| `kit-rooms.json` | p6-housing `layout.residential_kits_clearances` | one room per residential kit (parcel-shelves, laundry-bank + window band, bins, bike-racks, gym-floor / sofa-group), stated capacities = n |
| `placement-cases.json` | ui p6-placement, ui p6-whatif-tier2 (amendment 5) | axis-aligned plans and one hand-computed case per clause of the five §11.2 placement rules |
| `legacy-equivalent.json` | amended thresholds / library / p5 gates, p6-housing | the §2.3 legacy-equivalent setting (start_at_home false, every residential rate 0) and the §9 ids |
| `pins.json` | p6-housing, ui p6-housing-diagnosis, amended ui p6-library-diagnosis | `layout_rooms` (generateLayouts bytes of fixtures/layout/rooms.json on HEAD f97eb00), `manual_moves` (the two retired manual moves), `egress_residential_floor` (hand origins and route) |

Pins that depend on the housing build are marked `{"pending_housing_build": "R14 step 3 housing build", "was": …}` in
`fixtures/programmes/pins.json` (residential / mixed-use preset residential block and config hash; residential-floor run
residential block, config hash and run-record hash). They are recorded after the build by a later gate-author amendment;
the tests skip only those values. No gate PASS may be recorded while any pin is pending.
