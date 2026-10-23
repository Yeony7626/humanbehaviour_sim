# plan.json — user guide to contract 1

Written by the coding agent for step 1 (owner 2026-10-22, D1–D10; spec §11.3 "Plan format document"). **Spec §1 is normative**: this guide restates §1.1–§1.3 for someone writing or exporting a plan by hand, and adds or changes no rule. Open a file with **Open plan…** beside the plan picker; **Export plan.json** writes the open plan back as canonical JSON (same `plan.hash` on reload).

## Conventions (§1.1)

- Metres everywhere; Rhino world XY, Y up on the drawing, Z up; `elevation_m` of a level is its Z.
- Polygons: arrays of `[x, y]`, counter-clockwise, not closed (last ≠ first), not self-intersecting.
- `epsilon_m` (default 0.01) is the tolerance of every "lies on" test.
- Every entity has `id` (unique in its array) and `level` (an id in `levels[]`).

## Top level

| field | type | req / opt | default / rule |
|---|---|---|---|
| `schema_version` | `"1.0"` | req | literal |
| `id` | string | req | stable across exports |
| `name` | string | opt | |
| `source` | `{kind: "rhino"\|"massing-tool"\|"fixture"\|"dxf", file?, exported_at?}` | opt | |
| `units` | `"m"` | req | literal |
| `frame` | `"rhino-world-xy-zup"` | req | literal |
| `epsilon_m` | number [m] | opt | 0.01 |
| `synonyms` | `{pattern: tag}` | opt | merged over the preset label table |
| `levels`, `rooms`, `zones`, `targets`, `obstacles`, `doors`, `entrances`, `service_points`, `vertical_links` | arrays | req | may be empty where the rules allow |
| `count_lines` | array | opt | absent = none (no key is written in) |

## `levels[]`

| field | type | req / opt | default / rule |
|---|---|---|---|
| `id`, `name?` | string | req / opt | |
| `elevation_m` | number [m] | req | levels are ordered by it |
| `floor_to_floor_m` | number [m] | req if a stair link lacks `rise_m` | |
| `kind` | `"ground"\|"typical"\|"parkade"\|"roof"` | req | at most one `"ground"` |
| `grade` | boolean | opt | default: true for `"ground"`, else false. True = a street at this floor (a sloped site has several). `"ground"` with `grade: false` → `E_GRADE` |

## `rooms[]`

`polygon` (req, ≥ 3 points) · `tag` (req, or a `label` the synonyms map; an unknown label becomes `other` with a warning) · `label`, `area_m2` (must match the polygon within 2 %), `capacity` (default ⌊area ÷ density⌋), `access` (`public · occupant · invited · staff`), `is_circulation`, `bookable`, `density_m2_per_person`, `ceiling_m2_per_person` (opt) · `unit: {bedrooms}` (req when `tag = "unit"`).

## `zones[]`, `targets[]`, `service_points[]`, `vertical_links[]`, `obstacles[]`

As spec §1.2: zones (`polygon`, `tag`, opt `room`, `capacity`); targets (`point`, `type` desk / seat / counter / equipment / bed, `assignment` assigned / shared, opt `heading_deg`; a room of an auto-target tag with no targets gets a lattice of `capacity` targets); service points (`target` a counter, `servers`, `service_time`); vertical links (`type` stair / elevator, `stops[]` inside rooms, `stair: {width_m, rise_m?, length_m?}`, `elevator: {car_capacity, interval_s?, …}`, `exit` for stairs, default true); obstacles = elements (furniture, walls, partitions; `polygon` or `segment`, `height_m`, `bottom_m`, `see_through`, `walk`, …). A plan with no obstacles shows the **layout not drawn** banner: results that depend on the fit-out are low confidence.

## `doors[]` — thresholds

Every entry is a **threshold**: one piece of room boundary with a kind. Boundary not covered by any entry is a wall. An entry with no `kind` is a door.

| field | type | req / opt | default / rule |
|---|---|---|---|
| `segment` | `[[x1,y1],[x2,y2]]` [m] | req | within ε of one room boundary (a facade piece) or of two |
| `rooms` | `[a, b]` | opt | derived; `b = "outside"` for a piece touching one room (see below) |
| `width_m` | number [m] | opt | segment length; if stated must match within ε |
| `kind` | `"door"\|"opening"\|"glazed"\|"half"\|"steps"\|"ramp"` | opt | `"door"`; any other value → `E_THRESHOLD_KIND` |

| kind | walking | sight | its own fields |
|---|---|---|---|
| `door` | passable, capacity 2.0–2.25 p/s per metre (token bucket), queues | open | `swing` (`none`\|`into-a`\|`into-b`\|`both`), `leaf_into_path`, `access_controlled` |
| `opening` | passable, no leaf, no cap, no door queue | open | — |
| `glazed` | blocks | glass to the ceiling | `see_through` (`glazed` default, `frosted` + `band_m`, `perforated` + `transmission`) |
| `half` | blocks | solid up to `height_m`, open above | `height_m` (default 1.1) |
| `steps` | passable, never by a wheelchair actor; crossing held at the stair speed (0.48 m/s along the slope) | open | `rise_m` (req), `length_m` (default 1.6 × rise) |
| `ramp` | passable; crossing at free speed × `speed_factor` | open | `rise_m` (req), `length_m` (default 12 × rise), `speed_factor` (default 0.9) |

- A field of another kind → `E_THRESHOLD_FIELD` (e.g. `access_controlled` on an opening, `height_m` on a door, steps without `rise_m`). `width_m` and `rooms` apply to every kind.
- One room touched: a passable kind opens to `"outside"` on a **grade level** and is `E_DANGLING_DOOR` elsewhere; a glazed or half piece opens to `"outside"` on any level (a window, a curtain wall).
- Every passable threshold is also a counting line under its own id.

## `entrances[]`

| field | type | req / opt | default / rule |
|---|---|---|---|
| `door` \| `vertical_link` | string | exactly one req | `door` must name a **passable** threshold (a storefront opening is fine), else `E_REF` |
| `kind` | `"street"\|"parkade-elevator"\|"loading"\|"elevator"\|"stair"` | req | `elevator` / `stair` only on a plan with no grade level |
| `arrival_share` | number [0..1] | req | the shares sum to 1 |
| `exit` | boolean | opt | default true for `street`, else false: the entrance's outside threshold counts as an exit for egress. Only legal on a passable threshold to outside on a grade level, else `E_EXIT` |

A plan with no grade level and no entrances gets one entrance per elevator and exit stair (typical floor).

## `count_lines[]`

`segment` (req, longer than ε, else `E_COUNT_LINE`) · `name` (opt). A drawn section line: it may cross rooms, walls and thresholds; the model never reads it, only the counter does (crossings per minute by direction, p/min and p/min per metre of line). Ids are unique across `doors[]` and `count_lines[]` (`E_DUPLICATE_ID`).

## Minimal valid plan

```json
{
  "schema_version": "1.0", "id": "minimal", "units": "m", "frame": "rhino-world-xy-zup",
  "levels": [{ "id": "L00", "elevation_m": 0, "kind": "ground" }],
  "rooms": [{ "id": "lobby", "level": "L00", "tag": "lobby", "polygon": [[0, 0], [10, 0], [10, 6], [0, 6]] }],
  "zones": [], "targets": [], "obstacles": [],
  "doors": [{ "id": "d-street", "level": "L00", "segment": [[0, 2.5], [0, 3.5]] }],
  "entrances": [{ "id": "e-street", "level": "L00", "door": "d-street", "kind": "street", "arrival_share": 1 }],
  "service_points": [], "vertical_links": []
}
```

## One example per threshold kind (on a shared wall x = 10 between rooms A and B)

```json
{ "id": "t-door",    "level": "L00", "segment": [[10, 0.5], [10, 1.5]], "swing": "into-b" }
{ "id": "t-opening", "level": "L00", "segment": [[10, 2.0], [10, 3.0]], "kind": "opening" }
{ "id": "t-glazed",  "level": "L00", "segment": [[10, 3.5], [10, 4.5]], "kind": "glazed" }
{ "id": "t-frosted", "level": "L00", "segment": [[10, 4.5], [10, 5.5]], "kind": "glazed", "see_through": "frosted", "band_m": [0.9, 1.8] }
{ "id": "t-half",    "level": "L00", "segment": [[10, 6.0], [10, 7.0]], "kind": "half", "height_m": 1.2 }
{ "id": "t-steps",   "level": "L00", "segment": [[10, 8.0], [10, 9.0]], "kind": "steps", "rise_m": 0.45 }
{ "id": "t-ramp",    "level": "L00", "segment": [[10, 9.5], [10, 10.5]], "kind": "ramp", "rise_m": 0.3, "length_m": 4.0 }
```

## Two grade levels (a sloped site)

```json
"levels": [
  { "id": "L00", "elevation_m": 0, "kind": "ground" },
  { "id": "L01", "elevation_m": 4, "kind": "typical", "grade": true }
],
"entrances": [
  { "id": "L00-e-street", "level": "L00", "door": "L00-d-street", "kind": "street", "arrival_share": 0.6 },
  { "id": "L01-e-street", "level": "L01", "door": "L01-d-street", "kind": "street", "arrival_share": 0.4 }
]
```

Both street doors open to outside; both entrances are exits (default), so egress counts the nearest of the exit-stair doors and the street exits on each level. `fixtures/thresholds/two-grade.json` is a complete file.

## A count line

```json
"count_lines": [{ "id": "cl-lobby", "level": "L00", "segment": [[2, 1], [2, 5]], "name": "lobby section" }]
```

+ = crossing from the left of the line's direction (first point → second point) to its right; a point on the line counts as right.

## Error codes (each with a one-line fix)

| code | fix |
|---|---|
| `E_JSON` | the text is not JSON: fix the character at the line and column shown (an import-entry code, not a loader code) |
| `E_SCHEMA` | a required field or array is missing or has the wrong type: add it as above |
| `E_LEVEL` | the entity's `level` is not in `levels[]`: add the level or fix the id |
| `E_DUPLICATE_ID` | two entities of one array (or a threshold and a count line) share an id: rename one |
| `E_AREA` | `area_m2` differs from the polygon by > 2 %: drop `area_m2` or fix the polygon |
| `E_UNIT` | a `unit` room needs `unit.bedrooms` (integer ≥ 0) |
| `E_DOOR_WIDTH` | `width_m` differs from the segment length: drop it or fix the segment |
| `E_DOOR_OFF_BOUNDARY` | the threshold lies on no room boundary (or on more than two): snap it to the wall |
| `E_DANGLING_DOOR` | a passable threshold touches one room on a level that is not a grade level: put it on a shared wall, or mark the level `grade: true` if a street is at its floor |
| `E_THRESHOLD_KIND` | `kind` is not door / opening / glazed / half / steps / ramp |
| `E_THRESHOLD_FIELD` | a field of another kind (e.g. `access_controlled` on an opening), or steps / ramp without `rise_m`: remove it or change the kind |
| `E_GRADE` | `kind: "ground"` with `grade: false`: drop `grade` or change the kind |
| `E_EXIT` | `exit` on an entrance that is not a passable threshold to outside on a grade level: remove `exit` |
| `E_COUNT_LINE` | the count line is shorter than `epsilon_m` (or has no segment): draw it longer |
| `E_REF` | a reference names nothing (or an entrance names a glazed / half threshold): fix the id or use a passable threshold |
| `E_ENTRANCE_KIND` | an `elevator` / `stair` entrance on a plan with a grade level: use `street` (or another outside kind) |
| `E_SHARE` | entrance `arrival_share` values do not sum to 1 |
| `E_NO_ENTRANCE` | no entrance and no vertical link, or a grade level with no entrance: add an entrance |
| `E_LINK` | a stair needs 2 stops (an elevator ≥ 2; one stop only on a plan without a grade level) and `stair.width_m`; an elevator needs `car_capacity` |
| `E_LINK_STOP` | a link stop is not inside a room on its level: move the point |
| `E_TARGET_OUTSIDE` | a target point is in no room: move it inside |
| `E_ZONE_OUTSIDE` | a zone's centroid is in no room: move the zone |
| `E_ELEMENT_GEOMETRY` | an element needs exactly one of `polygon` / `segment` (segment longer than ε) |
| `E_ELEMENT_OUTSIDE` | a segment element's ends must lie in one room of its level |
| `E_ELEMENT_FIELD` | `band_m` / `transmission` / `capacity` without the matching `see_through` / `use` |

Warnings never block opening: `W_UNKNOWN_LABEL`, `W_TARGETS`, `W_TYPICAL_FLOOR`, `W_PASSABLE_LOW`, `W_ELEMENT_NO_CELL`.

## From Rhino

`tools/rhino/plan_analyzer.py` (inside Rhino) writes this format. Layers per level: `Rooms`, `Labels`, `Doors` (entries with no `kind`), `Openings`, `Glazed`, `HalfWalls` (user text `height_m`), `Steps` / `Ramps` (user text `rise_m`, optional `length_m`), `Walls`, `CountLines`, `Entrances`, `Elevators`, `Stairs`. A level layer with user text `grade=true` is a grade level. With a `Walls` layer, every unwalled stretch shared by two rooms longer than 0.3 m becomes an `opening`; without one, nothing is inferred.
