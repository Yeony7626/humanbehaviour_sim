# spec.md — behavior-sim technical specification

Written by the Architect agent, 2026-10-16, from the approved Phase 0 brief (`docs/research/brief.md`, §5 authoritative), `docs/01-architecture.mermaid`, `docs/02-build-process.mermaid` and the spec appendix of `docs/03-review-log.md`. Once the owner marks "spec OK" this file supersedes the appendix. Status: **approved by Yeony, 2026-10-16 — supersedes the review-log appendix**

Conventions. Every number cites brief §5 / §2 / §2b by source (Sn, Tn), or is marked **D** (derived, derivation stated) or **A** (assumption). Values taken from the Tabak 2009 thesis (brief S20; DOI 10.6100/IR640457) cite "S20 p. N" with the printed page; other sources added 2026-10-18 are cited by name and listed in decisions.md (owner decisions 2026-10-18). "tol" values are in §12. Field notation: `name: type [unit] (req|opt) — rule`. Phase numbers refer to `02-build-process.mermaid`.

---

## 1. Contract 1 — plan.json

### 1.1 Coordinate convention (settles deferred item 3)

- Units: **metres**, everywhere. The Plan analyzer converts from the Rhino document unit (mm, cm, m, ft) before writing; plan.json never states another unit.
- Frame: **Rhino world XY**, X to the right, Y up on the drawing, **Z-up**; `elevation_m` of a level is its Rhino Z. The origin is the Rhino world origin; no re-origin.
- The simulation is 2D per level. Polygons are arrays of `[x, y]`, counter-clockwise, not closed (last ≠ first), no self-intersection. ε = `epsilon_m` (default 0.01 m) for all coincidence tests.
- `level` is a **string id** (e.g. `"L00"`, `"L03"`), unique within the file; order is by `elevation_m`.

### 1.2 Schema

Top level
- `schema_version: "1.0"` (req) · `id: string` (req, stable across exports) · `name: string` (opt)
- `source: { kind: "rhino"|"massing-tool"|"fixture"|"dxf", file?: string, exported_at?: ISO-8601 }` (opt)
- `units: "m"` (req, literal) · `frame: "rhino-world-xy-zup"` (req, literal) · `epsilon_m: number` (opt, default 0.01)
- `synonyms: { [pattern: string]: ProgrammeTag }` (opt) — plan-level label→tag table, tried **before** the library's synonyms (§1.4, §11.5). It is also where the owner's one-time answer to a synonym collision is stored (§11.5 "Synonyms and collisions"). (owner 2026-10-22, D1–D10, step 2)
- `levels[]`, `rooms[]`, `zones[]`, `targets[]`, `obstacles[]`, `doors[]`, `entrances[]`, `service_points[]`, `vertical_links[]` (all req; arrays may be empty where the loader rules allow)
- `count_lines[]` (opt; owner 2026-10-22, D1–D10, step 1) — drawn section lines, §11 throughput. Absent means none, and the loaded plan then has **no** `count_lines` key (an empty array is not written in), so `plan.hash` of every existing file is unchanged

**Every entity below carries `level: string` (req) and `id: string` (req, unique within its array).**

`levels[]`
- `id`, `name?` · `elevation_m: number` (req) · `floor_to_floor_m: number` (req if any stair link lacks `rise_m`)
- `kind: "ground"|"typical"|"parkade"|"roof"` (req) — exactly one or zero levels may be `"ground"`
- `grade: boolean` (opt; owner 2026-10-22, D1–D10, step 1, D4) — the level has a street at its floor (a sloped site has several). Resolved default: `kind = "ground"`. `kind: "ground"` with `grade: false` → `E_GRADE`. A **grade level** is any level whose resolved `grade` is true; with no `grade` field stated, the grade levels are exactly the `"ground"` level, as before

`rooms[]`
- `polygon: [x,y][]` [m] (req, ≥ 3 vertices)
- `label: string` (opt, raw Rhino text) · `tag: ProgrammeTag` (req; the analyzer fills it from `label` via synonyms)
- `area_m2: number` (opt; derived from the polygon; if present must match within 2 %, else loader error)
- `capacity: integer` (opt; default ⌊area / ρ_tag⌋ from the NECB density in §8, T9)
- `access: AccessClass | AccessGroup[]` (opt; default by tag, §1.4; the group array is new, owner 2026-10-22, D1–D10, step 3, D3: kept as stated, an unknown group → `E_ACCESS_GROUP`) · `is_circulation: boolean` (opt; default by tag) · `bookable: boolean` (opt; default by tag)
- `unit: { bedrooms: integer ≥ 0 }` (req when `tag = "unit"`; studio = 0 bedrooms) — population by the CoV EMG rule, §8 (T10)
- `density_m2_per_person?: number` · `ceiling_m2_per_person?: number` (opt; per-room overrides of the §8 defaults)

`zones[]` — sub-room areas events and queues refer to
- `polygon` (req) · `room: string` (opt; derived by centroid containment) · `tag: ZoneTag` (req) · `capacity: integer` (opt)
- `programme: ProgrammeTag` (opt; owner 2026-10-22, D1–D10, step 3, D2). A zone with a programme is a **destination space** (§9), in addition to its room. `tag` stays required (usually `waiting-area`). Rules:
  - the zone polygon must lie inside its room within ε, else `E_ZONE_OUTSIDE`;
  - `programme` must be a transient tag of the library (not `unit`, `open-plan`, `cellular` or a circulation tag), else `E_ZONE_PROGRAMME`;
  - the default `capacity` of a programme zone is its places count (below);
  - the zone inherits its room's access (no zone-level access in step 3, **A**).

  The loader writes nothing into a zone (§1.3 rule 15). Defaults live in the derived view `resolveZone` (`sim-core/src/plan/zones.ts`).

**Places of a destination space** (owner 2026-10-22, D1–D10, step 3). This is a derived view, `placesOf(plan, space)` (`sim-core/src/plan/places.ts`). It writes nothing into the loaded plan.
- The places are the stated or auto-generated targets inside the room or zone.
- If there are none and the space is a programme zone, or a room tagged `parcel-room`, `laundry`, `garbage-room`, `bike-room` or `storage`, the view adds n = max(1, ⌊area ÷ `place_m2`⌋) points on the §1.2 lattice (inset 0.6 m). `place_m2` comes from the library space record (**A**): parcel-room 4, laundry 3, garbage-room 4, bike-room 6, storage 6; a programme zone takes its programme's value, else 4 m².
- These points are type `equipment` (standing), except in zones whose programme's target type is `seat`. They are not `targets[]`.
- So the §1.2 auto-generation list is unchanged, and `residential-floor` (whose parcel room has no targets) keeps its `plan.hash` and `walkHash`.

`targets[]` — where an actor stands or sits
- `point: [x,y]` (req) · `room` (opt, derived by containment; error if the point is in no room)
- `type: "desk"|"seat"|"counter"|"equipment"|"bed"` (req) · `assignment: "assigned"|"shared"` (req)
- `heading_deg: number` (opt; facing while seated, default toward the room centroid, **D**) · `auto_generated: boolean` (opt, set by the loader)
- Auto-generation rule: a room with no targets and tag in {open-plan, cellular, meeting, cafe-kitchen, amenity, retail, unit} gets `capacity` targets of the tag's default type on a hexagonal lattice inside the polygon offset −0.6 m (**A**), `auto_generated: true`.

`obstacles[]` — **elements**: anything placed in a room that is not a room boundary or a door — furniture, columns, a wall or half wall, a glazed or frosted partition, a screen, a couch, a kitchen island, a planter, social / gathering furniture (owner 2026-10-20, elements). The array keeps its name so every existing plan keeps its `plan.hash`. Every field below except `id`, `level` and the geometry is optional; an entry with only `polygon` (and optionally `height_m`) is a legacy obstacle and means exactly what it meant before.

- geometry, exactly one of (`E_ELEMENT_GEOMETRY` otherwise):
  - `polygon: [x,y][]` [m] — a footprint (furniture, island, column, pod), §1.1 polygon rules;
  - `segment: [[x1,y1],[x2,y2]]` [m] — a thin vertical plane (wall, half wall, partition, screen), length > ε, both ends inside one room polygon of its level or on its boundary within ε (`E_ELEMENT_OUTSIDE` otherwise); `thickness_m: number` [m] (opt, default 0.1; drawing only, the model treats the segment as zero-thickness). A partition does not split a room: rooms, doors and the room graph are unchanged; an opening is a gap between two segments.
- `height_m: number` [m] (opt, > 0, default `gaze.furniture_top_m` 0.75) — top of the element above its level's floor; a column or full-height partition takes `height_m` ≥ `gaze.ceiling_m`.
- `bottom_m: number` [m] (opt, ≥ 0, < `height_m`, default 0) — underside of a raised element (overhead cabinet, hung screen, bulkhead).
- `see_through: "solid"|"glazed"|"frosted"|"perforated"` (opt, default `"solid"`); `band_m: [z0, z1]` [m] (req iff `"frosted"`; `bottom_m` ≤ z0 < z1 ≤ `height_m`; absolute heights above the floor); `transmission: number` [0..1] (req iff `"perforated"`). Sight transmission τ(z) at height z where a sightline crosses the element: outside [`bottom_m`, `height_m`] τ = 1; inside it: solid 0 · glazed 1 · frosted 0 in [z0, z1], 1 elsewhere · perforated `transmission`. Read only by the gaze pass (§11.1).
- `walk: "blocks"|"passable"` (opt, default `"blocks"`). Read by the walk grid (§7), the generator's perch lattice (§8) and VGA (§7); a passable element is invisible to all three. Loader warning `W_PASSABLE_LOW` when `walk = "passable"`, `bottom_m` < 2.0 (**A**, head clearance) and τ < 1 anywhere below 2.0 m (the user asserts people walk through it).
- `use: "none"|"seat"|"counter"|"gathering"` (opt, default `"none"`); `capacity: integer ≥ 1` (req iff `use = "seat"`, opt for `"gathering"`). **Tier 3, defined but not simulated in v1**: accepted, hashed and shown; no sim, gaze or metric code reads it until the Layer 1 spec (§15.7).
- `name: string`, `category: string` (opt, free text: "couch", "kitchen island", "half wall" …) — shown in the UI, **never read by any model code**.

`doors[]`
- `segment: [[x1,y1],[x2,y2]]` [m] (req; must lie within ε of a room boundary, or of two)
- `rooms: [a: string, b: string]` (opt; derived as the rooms whose boundaries contain the segment within ε; `"outside"` allowed as `b` on the ground level) 
- `width_m: number` (opt; default = segment length; if present must match within ε)
- `swing: "none"|"into-a"|"into-b"|"both"` (opt, default `"none"`) · `leaf_into_path: boolean` (opt, default false; selects the 2.2 P/m/s rate, S8)
- `access_controlled: boolean` (opt, default false; passable only by `access ≥ occupant` or invited)

**Thresholds** (owner 2026-10-22, D1–D10, step 1, D1). Every `doors[]` entry is a **threshold**: one piece of room boundary with a kind. Boundary not covered by any entry is **wall** (full height, opaque, impassable), as before. The array keeps its name and an entry with no `kind` is a door, so every existing file keeps its meaning and its `plan.hash`. The UI calls the list "thresholds".
- `kind: "door"|"opening"|"glazed"|"half"|"steps"|"ramp"` (opt, resolved default `"door"`; any other value → `E_THRESHOLD_KIND`)

| kind | walk | sight (τ at height z, as an element, §1.2 `obstacles[]`) | kind-only fields |
|---|---|---|---|
| `door` | passable; capacity token bucket (`movement/doors.ts`), `swing`, `leaf_into_path`, `access_controlled` as above | open, full height (as today) | the four door fields |
| `opening` | passable; no leaf, no flow cap, no door `queue` record (crowding by density, as in a corridor) | open, full height | — |
| `glazed` | blocks | a full-height segment element: `see_through` (opt, `"glazed"` default; `"frosted"` + `band_m` or `"perforated"` + `transmission` as §1.2), `bottom_m` 0, top ≥ `gaze.ceiling_m` | `see_through`, `band_m`, `transmission` |
| `half` | blocks | a solid segment element from 0 to `height_m`, τ = 1 above | `height_m` (opt, > 0, default 1.1, **A**) |
| `steps` | passable, never by a wheelchair actor; crossing = a stair traversal of `length_m` at the §2.1 stair speed (S7 0.48 m/s along the slope, the P4 LOS factor applies) | open, full height | `rise_m` (req, > 0), `length_m` (opt, default 1.6 × `rise_m`, **D** as stair links) |
| `ramp` | passable; crossing = `length_m` at free speed × `speed_factor` | open, full height | `rise_m` (req, > 0), `length_m` (opt, default 12 × `rise_m`, a 1:12 slope, **A**), `speed_factor` (opt, (0, 1], default 0.9, **A**, Researcher B) |

- A kind-only field on another kind → `E_THRESHOLD_FIELD` (e.g. `access_controlled` on an opening, `height_m` on a door, steps without `rise_m`). `width_m` and `rooms` apply to every kind.
- **Passable** = door, opening, steps, ramp. A passable threshold is a room-graph edge (§1.3 rule 2) and emits `door_crossing { door: <threshold id> }` records (§10), so the `door_crossing` stream of an all-door plan is unchanged. Glazed and half are not graph edges and emit nothing.
- Steps / ramp crossing (**D**): when a route crosses the threshold, the actor is held at the crossing point in state 5 with `speed_mps` = the traversal speed for `length_m ÷ speed`, then continues; the route cost adds that time. The hold reuses the stair-traversal state already in the keyframe (keyframe stays v6; the `p4-determinism` v6 literal is a gate file). The level does not change: the step is inside one level (D4).
- `rooms` of a non-passable kind touching one room is `[a, "outside"]` on **any** level (a facade window or curtain wall).

`count_lines[]` (owner 2026-10-22, D1–D10, step 1) — drawn section lines
- `segment: [[x1,y1],[x2,y2]]` [m] (req; length > ε, else `E_COUNT_LINE`) · `name: string` (opt). May cross rooms, walls and thresholds; the model never reads it (only the §11 counter does). Ids are unique across `doors[]` ∪ `count_lines[]` (`E_DUPLICATE_ID`), because every passable threshold is also a counting line under its own id.

`entrances[]` — arrival/departure points of the run
- exactly one of `door: string` | `vertical_link: string` (req) — `door` names any **passable** threshold (a storefront `opening` is an entrance), else `E_REF` (owner 2026-10-22, D1–D10, step 1)
- `kind: "street"|"parkade-elevator"|"loading"|"elevator"|"stair"` (req) — `elevator`/`stair` kinds are only legal on a plan with no grade level (typical floor) (owner 2026-10-22, D1–D10, step 1: "ground" → "grade"; identical for every existing file)
- `exit: boolean` (opt; owner 2026-10-22, D1–D10, step 1, D4; resolved default true for `kind = "street"`, false otherwise) — the entrance's outside threshold counts as an exit for egress (§11). Only legal on an entrance whose `door` is a passable threshold to `outside` on a grade level, else `E_EXIT`
- `arrival_share: number` [0..1] (req; shares sum to 1 ± 1e-6 over the entrances on the levels in the run; the scenario may override)

`service_points[]`
- `target: string` (req, type `counter`) · `servers: integer ≥ 1` (req)
- `service_time: { dist: "const"|"exp"|"lognormal", mean_s: number, sd_s?: number }` (req)
- `queue_zone: string` (opt; a zone tagged `queue-line`; default: a 1.0 m-wide strip 6 m long behind the counter, **A**) · `queue_capacity: integer` (opt)

`vertical_links[]`
- `type: "stair"|"elevator"` (req)
- `stops[]: { level: string, point: [x,y], zone?: string }` (req; exactly 2 for a stair, ≥ 2 for an elevator; every `point` must lie inside a room on its level — "located on both levels". Exception (decisions.md 2026-10-17): on a plan with no `"ground"` level a stair or elevator may have **one** stop — the link continues to floors outside the plan; a one-stop stair takes `rise_m` from `stair.rise_m`, else the stop level's `floor_to_floor_m`, else `E_LINK`. On a plan with a ground level a one-stop link is still `E_LINK`; owner 2026-10-22, D1–D10, step 1: read "ground level" as "grade level" here, identical for every existing file)
- `stair: { rise_m?: number, length_m?: number, width_m: number }` (req for stairs; `rise_m` default = |Δelevation| of the two stops; `length_m` default = 1.6 × rise, **D**, appendix)
- `elevator: { interval_s: number, car_capacity: integer, door_open_s: 2, door_close_s: 3, board_s: 1.2, alight_s: 1.0, travel_s_per_level: 1.5 }` (req for elevators; the four timing defaults are S12; `travel_s_per_level` is **A**; `interval_s` default from preset §2.3)
- `exit: boolean` (opt, stairs only, default true) — an exit stair is a legal typical-floor entrance

### 1.3 Loader rules (every rule is a P1 test, §13)

1. Every entity has a `level` that exists in `levels[]`; else reject with `E_LEVEL`.
2. Room boundaries are impassable except along **passable threshold** segments (door, opening, steps, ramp; owner 2026-10-22, D1–D10, step 1; every legacy door is one, so the rule and the P1 gate `grid.walls_impassable_except_door_segments` read as before). Two rooms are adjacent iff they share a boundary edge within ε; a passable threshold whose segment is on a shared edge links them.
3. **Entrance rule**: a plan must have ≥ 1 entrance **or** ≥ 1 vertical link; else reject with `E_NO_ENTRANCE`.
4. **Typical-floor rule**: if no level is a grade level (owner 2026-10-22, D1–D10, step 1; was "no level is `"ground"`", identical for every existing file) and `entrances[]` is empty, the loader creates one entrance per elevator (`kind: "elevator"`) and per exit stair (`kind: "stair"`), arrival shares = preset stair-vs-lift share for the run (§2.3), normalised. Elevator-kind arrivals are released in batches ≤ `car_capacity` every `interval_s` (decisions.md 2026-10-16). Lobby scenes are skipped when no ground level exists.
5. Each entrance implies an `outside` graph node attached to its door or link.
6. Door `rooms` derived by containment; a door touching only one room on the ground level gets `b = "outside"`; a door touching one room on another level is `E_DANGLING_DOOR`. (owner 2026-10-22, D1–D10, step 1) Read for every threshold: a **passable** threshold touching one room gets `b = "outside"` on **any grade level** and is `E_DANGLING_DOOR` on a non-grade level; a glazed or half threshold touching one room gets `"outside"` on any level (§1.2).
7. Targets auto-generated when absent (rule in §1.2); `capacity` derived from density when absent.
8. Residential `unit` rooms are anchors with population 2 + 1 × (bedrooms − 1), studio 1 (T10).
9. A `label` with no synonym match → `tag: "other"` plus a loader warning listing the label; `other` is passable, access `occupant`, no targets (**A**). (owner 2026-10-22, D1–D10, step 2) The warning is `W_UNKNOWN_LABEL`, as before. "Synonym match" means the §11.5 resolver `resolveLabel`: plan-level `synonyms` first, then the library's **active** synonyms. A label matching only a **skeleton** synonym (e.g. "Laundry") still becomes `other` with `W_UNKNOWN_LABEL` in step 2.
10. **Elements kept as stated** (owner 2026-10-20, elements): the loaded plan keeps each `obstacles[]` entry **exactly as stated** (no default written into it); defaults are resolved in a derived view (`resolveElement`, `sim-core/src/plan/elements.ts`) that every reader uses. So `plan.hash` of a plan changes only when its file changes. Ids are unique within `obstacles[]` (existing rule).
11. **Element fields** (owner 2026-10-20, elements): `band_m` / `transmission` / `capacity` stated without the matching `see_through` / `use` → `E_ELEMENT_FIELD`; geometry rules `E_ELEMENT_GEOMETRY`, `E_ELEMENT_OUTSIDE` and warning `W_PASSABLE_LOW` as §1.2. Rules 10–11 are P6 gate lines (§13).
12. **The stated file is the edit substrate** (owner 2026-10-22, tier 2). A plan edit (§11.2) is applied to the plan **as stated** (the JSON the user opened, kept by the UI as `rawPlan`; rule 10 already keeps elements as stated), and the result is loaded with `loadPlan`. The loaded `Plan` is never edited for a plan edit, because it cannot tell a stated field (e.g. ARCH540 café `capacity: 22`) from a derived one (`area_m2`, default `capacity`, door `rooms`, auto targets, promoted entrances). So the applied plan equals `loadPlan` of its exported file by construction.
13. **Thresholds, grade, exits and count lines kept as stated** (owner 2026-10-22, D1–D10, step 1). As rule 10: the loader writes `kind`, the kind-only fields, `levels[].grade`, `entrances[].exit` and `count_lines` into the loaded plan **only when the file states them**; defaults live in derived views (`resolveThreshold`, `isGrade`, `isExit`, `sim-core/src/plan/thresholds.ts`) that every reader uses. The loader keeps writing the four legacy door defaults (`width_m`, `swing`, `leaf_into_path`, `access_controlled`) into every entry exactly as today (inert on a non-door kind; `E_THRESHOLD_FIELD` is checked on the file as stated). So `plan.hash` and `walkHash` of every existing file are unchanged (gate `thresholds.legacy_plans_unchanged`). New codes: `E_THRESHOLD_KIND`, `E_THRESHOLD_FIELD`, `E_GRADE`, `E_EXIT`, `E_COUNT_LINE` (§1.2). Rules 2, 4, 6 and 13 are P6 gate lines (§13).
14. **Library defaults stay out of the stated plan** (owner 2026-10-22, D1–D10, step 2). The loader takes tag defaults (access, circulation, bookable, role, target type, density) from the library's space records (§11.5). For every tag of §1.4 those values equal today's `TAG_DEFAULTS` exactly, so every loaded plan, `plan.hash` and `walkHash` are unchanged. A synonym collision (§11.5) is reported **beside** the plan by `labelReport(stated)` and **never** in `plan.warnings`, as `W_VARIANT_*_DROPPED` (§11.2), because `plan.hash` covers `warnings`. `office-floor` L00 "Café" (no stated `tag`) is the live case. A one-time collision choice is written into the stated file as a plan-level `synonyms` entry. That changes that file's `plan.hash` like any edit, and nothing else.
15. **Zones and access groups kept as stated** (owner 2026-10-22, D1–D10, step 3). The loader writes zone `programme`, zone `capacity` and an array `access` only when the file states them. New codes: `E_ZONE_OUTSIDE`, `E_ZONE_PROGRAMME`, `E_ACCESS_GROUP`. A plan that states none of them loads byte-identically to step 2. Rule 15 is a P6 gate line (§13 "Housing").

### 1.4 Vocabulary (brief §5; lists are A unless cited)

`ProgrammeTag` (office): `lobby reception open-plan cellular meeting cafe-kitchen print-aux wc corridor stair elevator-lobby` (meeting: S37 S38; print-aux: S16 "aux"). Residential adds `parcel-room amenity unit`. Mixed-use adds `retail parkade-lobby loading`. Spec adds `other` (**A**).

(owner 2026-10-22, D1–D10, step 3, D8) Residential adds the tags `laundry`, `garbage-room`, `bike-room` and `storage`. These were step-2 skeleton spaces; their synonym patterns are now active, with the numbered suffix allowed ("Laundry 2"). "Mail room" stays `parcel-room` and "Gym" stays `amenity`, because both are frozen legacy synonyms. The 17 legacy patterns and `matchLabel` are unchanged, and no fixture label matches the new patterns. Untagged "Office" / "Café" on a residential-context level stay `other` (§11.5; owner 2026-10-24, decisions.md row "Owner answers 2026-10-24" (4)).

`AccessClass`: `public · occupant · invited · staff` ([APM] §III.A; four-way split **A**). Rule: an actor may enter a room iff `room.access ≤ actor.access`, or the actor holds an invitation for that room (visitor-via-reception, [APM] §IV A).

**Access groups** (owner 2026-10-22, D1–D10, step 3, D3). Groups replace the ladder. The ladder rule above remains as their exact legacy case.
- `AccessGroup = "public" | "occupant" | "invited" | "staff" | "resident" | "visitor" | "courier"`. Tenant groups come in step 4.
- One derived function decides admission: `admits(space, actor, invitations)` (`sim-core/src/plan/access.ts`). Routing feasibility, the §9 `space_query`, the access-controlled door and the §11.4.5 relevant set all read it.
- **Room groups.** A stated array is used as stated. Otherwise, for a class L (stated, or the library default for the tag), the groups are {classes ≥ L in `public < occupant < invited < staff`} ∪ the library `extra_groups[tag]`.
  - Step 3 has one extra group: `parcel-room` + `courier`.
  - The four new residential tags default to `["resident", "staff"]` (**A**).
  - A zone uses its room's groups.
- **Actor groups.** The class of the actor's profile, plus its population's groups. Resident: {`invited`, `resident`}. Courier: {`public`, `courier`}. Residential visitor: {`public`, `visitor`}. Office occupant, visitor and staff: exactly {their class}.
- **Admission**: the room's groups and the actor's groups intersect, or the actor holds an invitation for that room (a visitor via reception; a residential visitor for its host unit).
- **Exact legacy mapping (D).** A legacy actor holds exactly {C}, and a legacy room's groups are {classes ≥ L}. So they intersect iff C ≥ L, which is the ladder rule. No legacy room lists `resident` or `courier`. Gate `access.groups_reproduce_legacy_ladder`.

`ZoneTag`: `desk seat queue-line service-point door waiting-area` (`waiting-area` **A**).

Tag defaults (access · circulation · bookable · anchor/transient · default target type):

| tag | access | circ. | bookable | role in §8 | target |
|---|---|---|---|---|---|
| lobby, elevator-lobby, corridor, stair, parkade-lobby | public | yes | no | transient | — |
| reception, retail | public | no | no | transient | counter |
| open-plan, cellular | occupant | no | no | **anchor** | desk |
| meeting | occupant | no | **yes** | transient | seat |
| cafe-kitchen, amenity | occupant | no | no | transient | seat |
| print-aux, wc | occupant | no | no | transient | equipment |
| unit | invited | no | no | **anchor** | seat |
| parcel-room, loading | occupant / staff | no | no | transient | equipment |
| other | occupant | no | no | transient | — |

(owner 2026-10-22, D1–D10, step 2) The tag-defaults table above, the synonym table, the NECB schedule letter per tag (§8), the 62.1 ceiling per tag (§8) and the dwell per visit (§2.1) now live in the programme library (§11.5) as one space record per tag. The values are unchanged. `PRESET_SYNONYMS` and `matchLabel(label, planSynonyms)` keep their export, signature and answers. They are now a view of the library's legacy synonym list, in today's order (`loader.synonym_table_maps_labels`, `planEdits.ts`, `ui/src/whatif/templates.ts` keep working). Context-aware resolution is the new export `resolveLabel` (§11.5). No `ProgrammeTag` is added in step 2. New programmes (laundry, garbage, bike room, public café, staff office …) are skeleton space records with a `step2_tag` fallback (§11.5), and they become tags in steps 3–4.

Synonym table shape: `{ "^(open ?plan|workstations?|office)$": "open-plan", … }` — keys are case-insensitive regular expressions matched against the trimmed label; first match wins in file order; the preset table ships in `packages/sim-core/src/plan/synonyms.ts`.

---

## 2. Contract 2 — run config

JSON, versioned, `config_version: "1.0"`. Every field has a preset default; a designer edits only `scenario`, `population` and `overrides`. Values cite brief §5 unless noted.

(owner 2026-10-22, D1–D10, step 2) The **programme** defaults of §2.1–§2.5 come from the library (§11.5), which `resolveConfig(partial, library = LIBRARY)` reads: `dwell_per_visit`, `intermediate.*`, `lunch`, `visitor`, `hybrid`, `meeting`, `desk`, `elevator.office` / `elevator.residential` (interval and benchmark bands), `occupancy.k_meas` / `office_reshape` / `desk_policy`, and `profiles` per preset. Physical parameters (`speed`, `kladek`, `density`, `los`, `stair`, `door`, `lanes`, `elevator.boarding`, `wait_factor`, `vertical`, `encounter`) stay in `config.ts`. They do not depend on the programme. The resolved config is **deep-equal** to today's for every preset and partial, so every `config.hash` is unchanged (gate `library.office_unchanged`). No config field is added.

### 2.1 `parameters`

| field | default | source |
|---|---|---|
| `speed.free_mean_mps` / `free_sd_mps` / `clip` | 1.34 / 0.26 / [0.5, 2.2] | S1 |
| `speed.age_sex_modifier[]` | decade-sex means 0.94–1.43 ÷ 1.34 (**D**); default class "mixed" = 1.0 | S2 |
| `speed.impaired_stair_mps` | 0.33 ± 0.16 | S7 |
| `kladek.v0` / `gamma` / `rho_jam` | 1.34 / 1.913 / 5.4 → 0.606 m/s at ρ = 2 (**D**) | S4 S5 |
| `density.corridor_cap` / `stair_cap` / `stair_admit` | 5.4 / 3.4 (field; lab 2.9 rejected, **A**) / 2.0 (stair entry admitted up to ⌊2.0 × area⌋: flow ρ × v(ρ) of the S6 stair factors peaks at ρ = 2, 0.864 P/s on a 1.2 m stair; `stair_cap` stays the never-exceed bound, **D**) | S5 S9 S6 |
| `los.walkway` [m²/p] | A ≥ 12 · B 3.7–12 (**D**) · C 2.2–3.7 · D 1.4–2.2 (**D**) · E 0.6–1.4 · F < 0.6 | S6 |
| `los.stair` [m²/p] | A ≥ 1.9 · B 1.6–1.9 (**D**) · C 1.1–1.6 · D 0.7–1.1 (**D**) · E 0.5–0.7 · F < 0.5 | S6 |
| `stair.free_mps` (along slope) | 0.48 (sd 0.16) | S7 |
| `stair.los_factor` | horizontal v_LOS ÷ 0.53: A 1.00 · B 0.95 · C 0.91 · D 0.83 · E 0.75 · F linear to 0 at cap (**D**) | S6 |
| `door.rate_p_per_m_s` | 2.25; 2.0 if `mobility_impaired_share ≥ 0.05` (**D**); 2.2 if `leaf_into_path`; hard ceiling 3.1 | S8 |
| `lanes.widths_m` | 1: 0.5–0.7 · 2: 0.8–1.1 · 3: 1.2–1.4 | S9 |
| `elevator.office` | `interval_s` 25 (midpoint of 20–30, **D**), wait target 0.5–0.6 × interval, up-peak 7 %/5 min, lunch 3–5 % each way | S10 S11 |
| `elevator.residential` | `interval_s` 60 (**D** from < 50–70), AWT 25–42 s, two-way 5–8 %/5 min | S12 |
| `elevator.boarding` | board 1.2 s, alight 1.0 s, door 2 s open / 3 s close | S12 |
| `vertical.stair_share` | up +1: 0.50 (S10) · +2: 0.20 (**A**) · ≥ +3: 0 (**A**) · down −1: 0.60 · −2: 0.30 · ≤ −3: 0 (**A**); impaired → always lift (**A**) | S10 |
| `encounter.r_m` / `T_s` / `facing_deg` | 1.5 / 20 / 60 (facing **A**) | S41 S42 S38 |
| `encounter.p_recruit` | v1 0.0 (candidates counted only) · v2 0.10 (**A**) | S44 S45 |
| `dwell_per_visit` | wc 155 s (female × 1.22, T17; Tabak's configured 2 min agrees, S20 p. 201) · meeting 60 min modal (T15) · cafe-kitchen 166 s (one drink visit: 2:46 ± 2:24, S20 Table 9.6 p. 123) · print-aux 60 s (Tabak's configured value, S20 p. 201) · reception 90 s · parcel-room 120 s · amenity 45 min · lobby 0 (reception, parcel-room, amenity, lobby **A**) (owner 2026-10-18) | T17 T15 S20 |
| `intermediate.per_day` | wc 2.8 (sd 1.14, S20 Table 9.5 p. 122) · cafe-kitchen 3.8 drink trips only (sd 1.37, S20 Table 9.6 p. 123; breaks are taken at the desk and make no trip, as in Tabak's validation building, S20 pp. 59, 198–200) · print-aux 1.5 (**A**: Tabak's 3.96, S20 p. 122, judged dated for a 2020s office). Self-reported by Dutch office workers c. 2006–08; transfer to Vancouver **A**; calibrated on café / wc occupancy (owner 2026-10-18) | S20 |
| `intermediate.min_gap` | wc 60 min · print-aux 5 min between two trips of one actor; otherwise wc and print-aux keep the constant-rate timer (Tabak's probabilistic method: start times spread over the day with a minimum interval, S20 pp. 58, 81; config `mindistance`, p. 201, read as minutes, **A**) (owner 2026-10-18) | S20 |
| `intermediate.cafe_urge` | cafe-kitchen trips follow a time-since-last-drink urge instead of the constant rate: the urge rises with the time since the actor's last café visit, or since its arrival for the first visit of the day, so the first visit comes soon after arrival (S20 §5.4.1 pp. 51–57; first-occurrence curve above the subsequent one, p. 135; fits Tables 9.13–9.19 pp. 135–138); context suppresses it — no café visit starts during concentrated work or a meeting (negative offsets, S20 Tables 9.9–9.11 pp. 130–132); expected visits per 8 present hours = `per_day.cafe-kitchen` (**D**). Exact functional shape **A** (coding agent's choice, recorded in decisions.md) (owner 2026-10-18) | S20 |
| `lunch` | office occupants (anchors open-plan, cellular): takes lunch with p = 0.90 per day (90.5 %, S20 Table 9.7 p. 126) · start N(12:15, 25 min) truncated to 11:30–13:30 (**A**; inside Tabak's 11:00–14:00 window, S20 p. 201, and bounded by the USDA ERS 2024 time-use eating peak 12:00–12:59) · duration N(28 min, 10 min) (27:42 ± 10:04, S20 Table 9.6 p. 123; truncation **A**) · location desk 0.45 · cafe-kitchen 0.30 · out of building 0.25 (**A**, bounded by press-level surveys Dalhousie 2017 and OfficeTeam 2018) · p = 0 turns lunch off · "desk" for an occupant without a desk or touchdown seat = its perch, no event (§9, **A**, 2026-10-20). Replaces the presence-curve noon dip (§8) (owner 2026-10-18) | S20, **A** |
| `visitor.wait_s` | after the reception check-in a visitor waits U(120, 300) s at a lobby seat or standing point (a `waiting-area` zone where drawn) until the host has walked down to collect it; then both walk to the host's meeting room or desk (§9). Creates one host trip per visit (**A**; no source found) (owner 2026-10-18) | **A** |
| `hybrid` (switch: `scenario.hybrid`, §2.4) | optional hybrid-work scenario for office anchors, default **off** (pre-hybrid: `k_meas` 0.41 / 0.68, S15; day multipliers `office_reshape` Mon × 1.05 · Fri × 0.85 · Tue–Thu × 1.0, T14). On: `k_meas` 0.34 average / 0.60 peak; day multiplier of `scenario.weekday`, in place of `office_reshape.mon/fri`: Mon × 0.95 (**A**) · Tue × 1.18 · Wed × 1.15 · Thu × 1.05 (**A**) · Fri × 0.63 (Kastle 2025 badge first entries, ratio to the weekly mean; the five average 0.99, so they sit on the weekly-mean `k_meas` 0.34) (US vendor data Kastle 2025–26, CBRE 2023, Spacewell 2026; transfer to Vancouver **A**) (owner 2026-10-18) | Kastle, CBRE, Spacewell; **A** |
| `desk.hot_desk_score` | read only with `occupancy.desk_policy` "hot-desk" (§2.5, §8): preference score of a free desk = closeness to the exterior plate boundary (window proxy: plan.json carries no glazing data, **A**; plate boundary = room edges facing outside the plate: the level's rooms rasterised at 0.5 m, gaps ≤ 2 m between them closed, the outside flooded from beyond the plan border, **A**; an exterior notch or lightwell narrower than 2 m therefore counts as inside; replaces the 2026-10-20 reading "room edges not shared with another room", which on ARCH540 took ≈ 400 m of edges facing digitising gaps against ≈ 156 m of real perimeter, builder's measurement, decisions.md row "Desk-policy build `7cdc0d1` recorded") + distance from circulation (distance to the nearest room with `is_circulation` on the level, §1.2; farther scores higher; the term is 0 on a level with none, **A**) + seeded noise (`generator` stream, §5, **D**). Score = `w_window` 1.0 × window + `w_quiet` 0.5 × quiet, each term min–max normalised to [0, 1] over the anchor room's `assigned` desks; noise Gumbel with scale `noise_scale` 0.25, so the choice among free desks is logit (a full-range window advantage ≈ e⁴ ≈ 55 × the odds) (**A**, coding agent's choice, `7cdc0d1`) (owner 2026-10-20) | **A** |
| `meeting` | 60 min, 3–7 people, 1 random 09:00–11:30 + 1 fixed 14:00 | S16 |

### 2.2 `profiles[]` — one per role
`{ role: "occupant"|"visitor"|"staff", share: number, mobility: {impaired_share: number}, speed_class: string, presence: {own:number, other:number, aux:number, out:number}, access: AccessClass, host_required: boolean }`. Office defaults: occupant presence researcher .85/.01/.02/.02, manager .72/.01/.02/.15, secretary .63/.03/.02/.10 (S16; DOE research-office transfer, **A**); visitor `host_required: true`, access `public` until a reception event grants `invited`; staff access `staff`. `impaired_share` default 0.0 (**A**).

### 2.3 `preset: "office"|"residential"|"mixed-use"`
- office: S13 S15 S16 S10 — density 20 m²/p, k_meas 0.41 / 0.68, presence curve, meeting rule, elevator.office.
- residential: S12 S18 T10 — Schedule G, CoV bedroom rule, elevator.residential, corridors hold no stationary targets (**A**), expected chance ≈ 0 in corridors (brief residential note).
- mixed-use: both + entrance arrival shares (**A**): street 0.6 · parkade-elevator 0.3 · loading 0.1 (**A**).

(owner 2026-10-22, D1–D10, step 2) `preset` keeps its three values and the values above. It now names a library **preset record** (§11.5) `{ entries: EntryId[], profiles_from: EntryId | "office+unit-invited", elevator: "office"|"residential", entrance_share?: Val map }`:
- office → `[office]`, profiles from office, elevator office.
- residential → `[residential]`, profiles from residential (today's single resident profile), elevator residential.
- mixed-use → `[office, residential]`, profiles **exactly as today** (`presets.ts:18`: office profiles, units take `invited` from their anchor tag), elevator office, entrance shares street 0.6 · parkade-elevator 0.3 · loading 0.1 (**A**).

Populations per programme replace this in step 4 (D7). Step 2 only moves the values.

(owner 2026-10-22, D1–D10, step 3) **Run-config block `residential`.** It appears in the resolved config **only** when the preset record's `entries` include `residential`, that is for the `residential` and `mixed-use` presets. It is **absent for the office preset**, so the office `resolveConfig` and `configHash` are unchanged (the rule-13 pattern; decisions.md row "Step-1 gate-author commits" build risk). Its values come from the library Vals through `resolveConfig` (§2.6 rule 1), so they can be overridden and they are covered by `config.hash`.

`residential: { start_at_home: boolean (default true), activities: {[id]: {per_unit_day: number, dwell_s: number, profile: {weekday: number[24], weekend: number[24]}, …}}, visitors: {…}, couriers: {…} }` (§9 table). Every leaf is the library value. A rate of 0 turns that activity off.
- **Legacy-equivalent setting**: `start_at_home: false` with every activity, visitor and courier rate at 0. It reproduces the step-2 population and agenda exactly, and §13 uses it.
- **Parcel-room visit dwell (A)**: 60 s (30–180 s; research Assump), in `activities.parcel-pickup.dwell_s`. The legacy `parameters.dwell_per_visit` values `parcel-room` 120 s and `amenity` 45 min stay as they are, so the office hash holds. No residential trip reads them; they stay until an owner decision retires them.
- **Mixed-use**: office profiles stay exactly as today. Units now make the residential activities (audit M3).
- **Reserved, not built**: designer-chosen behaviour scenarios (owner 2026-10-24, decisions.md row "no race / ethnicity variable"): household / gathering types, schedule profiles, personal-space preference and facility needs. The name `residential.scenarios` is reserved and is rejected if stated (`E_CONFIG_RESERVED`) until its own spec. **Standing rule:** no person attribute names race, ethnicity or culture. Diversity enters only as designer-chosen scenarios, worded by behaviour ("evening gatherings", "larger household").

### 2.4 `scenario`
`{ day_type: "weekday"|"saturday"|"sunday", weekday: "mon"|"tue"|"wed"|"thu"|"fri" (default "wed"), window: {start_s, end_s} (seconds from 00:00, default 25200–68400 = 07:00–19:00), occupancy_fraction: number (default 1.0; the [OBS] surge sweep multiplies it), levels_in_run: string[] (ground + N typical), arrival_share: {[entrance_id]: number} (overrides plan defaults, must sum to 1), population_surge: number (default 1.0), hybrid: boolean (default false) }`.

- `weekday` (owner 2026-10-18): the day of a `day_type` "weekday" run; ignored on saturday / sunday. It selects the office day multiplier (§8): pre-hybrid `office_reshape.mon/fri` (Tue–Thu × 1.0), with `hybrid` on the §2.1 `hybrid` multipliers. Default "wed" (**A**): a Tue–Thu default leaves every pre-hybrid run as it was before `weekday` existed (× 1.0), and Wednesday is the midweek day whose hybrid multiplier (1.15) is sourced; choose "tue" for the hybrid peak day, "fri" for the low day.
- `hybrid` (owner 2026-10-18): on = the §2.1 `hybrid` scenario for office anchors (office preset; the office rooms of mixed-use; ignored for residential anchors): `k_meas` 0.34 / 0.60 and the hybrid day multiplier of `weekday`. Being part of the scenario, a hybrid side and a non-hybrid side are refused by A/B, and so are two sides with different `weekday` (§13 P6 `ab.requires_same_scenario`).
- **Stress-test scenario hook** (owner 2026-10-23, fidelity dial; owner: "stress-test scenario earlier"). A stress scenario is a **named overlay on existing run-config fields only** (`ui/src/scenario/stress.ts`, table `STRESS`, values **A**), applied with the same merge as the robustness `variantConfig` (`ab/robustness.ts:60`). No new behaviour model and no new contract-2 field: `surge` → `scenario.population_surge` (multiplies every population, `scenarioFactor`, `population/occupancy.ts:37`; arrivals scale with it); `trips_x` → every `parameters.intermediate.per_day` entry × `trips_x` (rounded to 1e-6, as `variantConfig`); optional `occupancy_fraction` → `scenario.occupancy_fraction`. Preset (**A**): "Busy day" = `surge` 1.3, `trips_x` 1.3 (the robustness upper trip factor). A stress run has its own `config.hash`, so its own run set, cache entries and stages (§11.6). A/B pairs only sides with the same overlay: `ab.requires_same_scenario` already refuses a different `population_surge`; the UI applies one overlay to both sides, so `trips_x` can never differ between them (**A**). Results carry the chip "stress scenario (A): ‹overlay›". **Rare event — not in this amendment (open, owner):** a rare event from an existing kind (e.g. an all-hands `meeting`) can be a `population.events[]` entry (`events/types.ts:24`), but its `participants` are actor ids, which a generated population does not know before the run; a role-based participant selector would be a contract-2 addition, so it waits for the owner. Spontaneity statistics wait for Layer 1; the AI part for Layer 2.

### 2.5 `occupancy` (§8)
`{ density_source: "necb2020" (T9), schedules: { [tag]: { weekday: number[24], saturday: number[24], sunday: number[24] } } (NECB A/C/B/G/H defaults, T9; DOE office alternate T7), office_reshape: {peak_hours: [14,16], mon: 1.05, fri: 0.85} (T14; `mon` / `fri` applied by `scenario.weekday`, §8; `peak_hours` not built in v1, deferred to P7 calibration), k_meas: {default: 0.41, peak: 0.68} (S15) | {cellular: 0.55, open: 0.8} (T14 alternative) | {default: 0.34, peak: 0.60} (hybrid alternative with its day multipliers, selected by `scenario.hybrid`, §2.4, §2.1 `hybrid`), k_user: {[room_id]: number} (default 1.0), desk_policy: "assigned"|"hot-desk" (default "assigned"; which desk an office-anchor occupant takes, §8, §2.1 `desk.hot_desk_score`; owner 2026-10-20), ceiling_source: "ashrae62.1" (T5), import?: { format: "energyplus", peak_people_per_m2, fractions: number[24] | number[8760] } }`.

### 2.6 Run control
`{ seed: uint32 (req), dt_s: 0.1, duration_s: number (default = window length), record_every_steps: 5 (= 0.5 s frames, **D**), batch_frames: 20, keyframe_every_s: 60, snapshot_every_s: 3600 (= hourly rounds, S37), snapshot_offset_s: 450 (minute 07:30 = midpoint of the 00–15 circuit, **D**), event_manager: "v1"|"v2" (default "v1"), headless: boolean, density_cell_m: 1.0 (**A**), walk_cell_m: 0.25..0.5 (default 0.5), vga_cell_m: 1.0 }`.

Config hash = SHA-256 of the canonical JSON (sorted keys, no whitespace) of the resolved run config **with `run.seed` left out**, so runs of one config over N seeds share a hash; stored in the run record as `config.hash`, with the seed in its own field `seed` (§4) (owner 2026-10-18, question (j) option 1). The `gaze` block (§2.7) is also left out (owner 2026-10-20, gaze): gaze is read-only and changes no byte of the log (§11.1), so a gaze parameter must not split run sets or invalidate cached runs (unlike `occupancy.desk_policy`, which changes the log and so rehashed every config); the gaze output carries its own `gaze_hash` = SHA-256 of the canonical JSON of the resolved `gaze` block, and adding the block with its defaults changes no existing `config.hash`.

(owner 2026-10-22, D1–D10, step 2) **Library hash.** `library_hash` = SHA-256 of the canonical JSON (§2.6 canonicalisation) of the whole library. `LIBRARY_HASH` is the built-in library's hash. It is **left out of `config.hash`, `plan.hash`, `walkHash` and the run record (§4)**, and no field is added to any of them, so every existing hash and run-record byte holds (gate `library.office_unchanged`). Run identity stays complete under two rules:
1. A library other than the built-in one can enter a run **only** through `resolveConfig` and `loadPlan`. Every value it changes there lands in the resolved config or the loaded plan, so `config.hash` / `plan.hash` change with it.
2. Values the sim reads straight from the library (schedule letters, ceilings, the legacy synonym view, purpose map) are always the **built-in** library's. That library is compiled into sim-core, so `build_hash` covers it. `createSim` takes no library argument.

`library_hash` is carried by the diagnosis output header `{plan_hash, config_hash, library_hash}`, by the robustness cache key, and by the UI footer "Programme library ‹version› · ‹hash 8›". Reserved for later: when a user-edited library may drive the sim directly, its hash joins the resolved config as `library_hash`, written **only when it differs from the built-in one**, so default configs keep their hash (the §1.3 rule 10 / 13 pattern).

### 2.7 `gaze` (owner 2026-10-20, gaze)

Read only by the gaze pass (§11.1). Row ids (C1, W3, H5 …) are those of the gaze research note (`docs/research/gaze-research.md` §1 and §H), which carries the sources and classes; S-beh(ind) = indirect behavioural evidence.

| field | default | source |
|---|---|---|
| `gaze.enabled` | false; the gaze view turns it on for the runs it shows (quick-look seed, run set, A/B sides) | **A** |
| `gaze.sample_s` | 0.5 = every recorded frame (§2.6); must be a multiple of `dt × record_every_steps` and ≤ 0.5 (≥ 2 Hz) | C9, **A** |
| `gaze.eye_m` | standing / walking 1.60 · seated 1.20 | C1 C2 (ANSUR II + **A** seat and shoe) |
| `gaze.ceiling_m` · `furniture_top_m` | 2.7 · 0.75 (the default obstacle `height_m`, §1.2) | **A** |
| `gaze.max_m` | 30 | C7 (**A**, legibility-anchored) |
| `gaze.az_step_deg` · `elev_window_deg` | 2 (fan offsets −cut … +cut, weights ∝ exp(−o² / 2σ_h²) normalised over the fan) · [−40, +35] (elevation normal truncated to the window and renormalised) | C9 **A** · C6 |
| `gaze.head_pitch_deg` | 0 (sens. −5 to 0), added to the walk and stand elevation centres | H1 H2, S-beh(ind) |
| `gaze.walk` (states 1–2) | centre: the route point `lead_s` 1.0 s (sens. 0.5–1.0) ahead · eye elevation −10°, σ_v 8° · σ_h 15° · cut ±60° | W1 W2 W3 C4 |
| `gaze.stand` (states 3, 7) | centre: frame heading · elevation −10°, σ_v 8° · σ_h 30° · cut ±60° · `phone_down` 0.3 | T1–T3, all **A** |
| `gaze.seat` (state 6) | `p_task` 0.8 (own worksurface / screen; deposits nothing beyond it) · look-up: elevation 0°, σ_v 8°, σ_h 30°, cut ±60°; ray-cast like every viewer, its downward part ends on a desk / furniture top only where it crosses that footprint at its `height_m` (§11.1; owner 2026-10-21, gaze; seated geometric) · in a `meeting` room all mass stays in the room | D1–D3 M1 M2, **A** |
| `gaze.seek` | horizon scan: elevation 0° (no head pitch added), σ_v 8°, σ_h 30°, cut ±60° · `duration_s` 1.5 (sens. 1–3) · `p_regular` 0.1 · `entry_m` 5 · `final_m` 10 · `branch_degree` 3 | H3–H8 (Derived + **A**) |
| `gaze.body` | r 0.25 m · height 1.70 (states 1–3, 7), 1.30 (state 6) | W5 **A**; heights as the 3D view's capsules |
| `gaze.near_m` · `in_view_deg` | 4 (people near / far) · ±100 (E "in view") | W5 (Fotios 2015) · C3 |
| `gaze.floor_cell_m` · `face_chunk_m` · `z_bin_m` · `u_bin_m` · `zone_cell_m` · `target_z_m` | 0.5 · 2 · 0.1 · 0.25 · 0.5 · 1.20 (desk head, seated zone user) | mockup `docs/research/gaze-mockup-compute2.mjs`, D4; **A** |

### 2.8 Fidelity — a UI run control, not a run-config field (owner 2026-10-23, fidelity dial)

**What the dial is.** `fidelity: "draft" | "standard" | "thorough"` (default `"standard"`) is a UI setting (`ui/src/fidelity/levels.ts`, table `FIDELITY`). It chooses **how much is computed**, never how a person behaves. It is **not** a contract-2 field and is **not** in `config.hash`, `plan.hash`, `gaze_hash`, `library_hash` or the run record (§4): each seed's run config is the same at every level, so every seed's log is the same at every level (§5), and a level only decides how many seeds, which extra jobs, and which wording (§11.6).

**Qualifying rule for a knob.** A knob may sit on the dial only if changing it leaves every seed's frames + events byte-identical. Otherwise a "stage" would be a different experiment, not a noisier estimate of the same one, and seeds could not be reused across levels.

| knob | on the dial? | why |
|---|---|---|
| seed count (run set N) | **yes** | the only precision knob for simulated numbers; seeds are independent days (§5) |
| suggest-layouts finalist runs | **yes** | how many finals are run, not which candidates exist |
| robustness job on / off | **yes** | an extra read of the same model under the existing variants (`ROBUSTNESS`, `06ae892`) |
| gaze seeds | **yes** | gaze is read-only (§11.1); more seeds = more of the same samples |
| `run.walk_cell_m` | **no** | default 0.5 is already the coarsest allowed (§2.6, 0.25..0.5), so Draft cannot coarsen it; 0.25 changes routes, the log and `config.hash`, so a Thorough at 0.25 could not reuse Standard's seeds and would be a different model |
| `gaze.sample_s` | **no** | §2.7: a multiple of `dt × record_every_steps` (= 0.5) and ≤ 0.5, so 0.5 is the only legal value at defaults |
| `scenario.window` | **no** | a shorter day drops the lunch and afternoon peaks: it changes the quantity measured, is in `config.hash`, and A/B refuses mismatched scenarios (`ab.requires_same_scenario`) |
| suggest-layouts `max_candidates` | **no** (stays an `opts` field, default 6) | it widens the search, not the confidence; it is part of `record_hash` (§11.4.6) |

**Levels** (values **A** except Standard, which is today's defaults exactly):

| | Draft | **Standard** (= today) | Thorough |
|---|---|---|---|
| run-set seeds (diagnosis, A/B each side, tier-2 what-if) | 1 (the quick-look seed) | **5** (`DEFAULT_SEEDS`, `seedsFrom(first, 5)`) | 10 (`seedsFrom(first, 10)`) |
| stages shown | 1 | 1 → 3 → 5 | 1 → 3 → 5 → 10 |
| gaze seeds (Gaze tab, A/B gaze) | 1 | **1** (quick-look seed; more on request, as built) | 5 (first five of the seed list) |
| tier-1 re-gaze | the seeds stored | **as built** | as built |
| suggest layouts | screening only: 6 × 1 seed, no final | **6 screened + top 3 × the base seed list (5)** (§11.4.4) | 6 screened + top 3 × 10 seeds + the robustness re-rank (§11.4.6) |
| robustness (A/B panel, suggest re-rank) | off, not offered as auto | **off by default, optional job** (as built) | on: runs after the last stage |
| robustness seeds / variants | — | **`ROBUSTNESS.seeds` [1, 2, 3], `variantsFor`** | unchanged (Thorough turns it on; it never redefines it) |

The seed list of every level is a **prefix** of the next one (`seedsFrom(first, n)` = first, first + 1, …), so a level never re-runs a seed another level already ran.

**Expected wall time on ARCH540** (prose, never gate text). Measured: Chrome, 20 threads, `seedLanes()` 6, build `a695dec` (quick-look hand-over, decisions.md row "Geometry answers on plan load; 1-seed quick look"); Node rows from decisions.md rows "Measured run times", "Builds recorded" (1), "Clean robustness re-run on `c2757c3`", "Tier-2 build `2d85125` recorded". Thorough and Draft-suggest figures are **estimates (A)**: two waves of ≤ 6 lanes ≈ 2 × one wave; suggest = runs × the measured tier-2 quick look.

| | A (private offices, 92 people) | B (open-plan benching, 271 people) |
|---|---|---|
| geometry answers (all levels) | ≈ 10 s | ≈ 11 s |
| Draft, diagnosis | ≈ 3.4 min (201.8 s) | ≈ 9.4 min (565.6 s) |
| Standard, diagnosis | ≈ 3.5 min (207.0 s) | ≈ 9.5 min (567.6 s) |
| Thorough, diagnosis (10 seeds, 2 waves) | ≈ 7 min (A) | ≈ 19 min (A) |
| robustness A/B (Thorough adds) | ≈ 50 min in Node for the pair (frozen copy); in-browser run stalls (open, decisions.md row "Open owner questions after the `f9ac1eb` gate-run" (6)) | same job |
| gaze per seed | — | ≈ 6.5 min in Node |
| suggest layouts (tier-2 quick look ≈ 400 s on B) | — | Draft ≈ 6 runs ≈ 40 min (A) · Standard ≈ 18 runs ≈ 2 h (§11.4.4) · Thorough ≈ 33 runs ≈ 3.7 h + re-rank (A) |

**Honest reading:** on a machine with ≥ 5 seed lanes the five seeds already run in parallel, so Draft saves almost nothing on a single plan's diagnosis (A 202 s vs 207 s; B 566 s vs 568 s). The dial pays where runs are **sequential or multiplied**: suggest layouts (Draft ≈ ⅓ of Standard), tier-2 what-if run sets, robustness, and machines with fewer lanes. A faster Draft day needs sim-core / worker performance work (Chrome ≈ 1.6–2.7 × Node), outside this amendment.

---

## 3. Contract 3 — worker protocol

Transport-agnostic: the protocol types and codecs live in `packages/sim-core/src/protocol.ts`; the browser adapter (`packages/ui/src/worker/simWorker.ts`) and the Node test adapter (`worker_threads`) inject `{post, onMessage}`. All messages are `{ type, runId, ...payload }`.

UI → worker
- `init { plan, config }` → worker validates, builds grid/graph, replies `ready`.
- `start { headless?: boolean }` · `pause` · `step { n: integer }` (advance n sim steps while paused) · `abort`
- `speed { factor: number }` — sim-seconds per wall-second; the worker advances ⌈factor × 1/60 / dt⌉ steps per 16.7 ms tick, so **N substeps per render frame = factor / 6 at dt 0.1** (**D**).
- `seek { t_s: number }` — see §3.2.
- `snapshot { which: ("dwell"|"flow"|"density"|"occupancy")[] }` — worker copies the accumulators and transfers the copy; its own buffers stay attached.

Worker → UI
- `ready { runId, levels: [{id, origin_xy, cols, rows, cell_m}], max_actors, frame_stride }`
- `done` carries `count_lines?: CountLineOutput` (§11; owner 2026-10-22, D1–D10, step 1), headless runs included, beside the existing optional `movement` / `trajectories` / `held` payloads; the counter is a read-only observer of the first forward pass at every record tick (`n mod record_every_steps = 0`) fed `sim.frame()` and the run's `door_crossing` records, never of a seek's re-simulation. The run record (§4) and `summary.metrics` are unchanged.
- `frames { t0_s, count, buffer: Float32Array (transferred) }` — layout §3.1
- `keyframe { index, t_s, state: ArrayBuffer (transferred) }` — full serialised sim state (§3.2)
- `events { t0_s, t1_s, records: EventRecord[] }` — every `batch_frames` frames
- `snapshot { t_s, codes: Uint8Array (per actor, §10), per_space: {room_id: counts}[], queues?: {[id]: number} (absent key = 0, §10), visiting?: number[][], chatting?: number[][] (actor-id groups, §10) }` — every `snapshot_every_s` (optional fields: owner 2026-10-18, questions (d), (n))
- `accumulators { which, t_s, buffers: {name: Float32Array} }` (transferred copies)
- `progress { t_s, steps_per_wall_s }` · `seeked { t_s }` · `done { runRecord }` (§4) · `error { code, message }`
- `gaze { output: GazeOutput }` (§11.1; buffers transferred) — posted once after `done` when `config.gaze.enabled`, headless runs included; the adapter observes the run read-only at every `gaze.sample_s` tick, like the flow and trajectory recorders (owner 2026-10-20, gaze)
- `gaze_samples { store: ArrayBuffer (transferred) }` — the run's §11.2 sample store, posted once after `done` when `config.gaze.enabled` (headless included); read-only like `gaze` (owner 2026-10-20, elements)

**Analysis worker (`ui/src/analysis/gazeWorker.ts`)** (owner 2026-10-20, elements): `regaze { base_store, variant_plan, config }` → `gaze { output: GazeOutput, variant: {base_run_id, base_plan_hash, variant_hash} }`. Tier-1 re-gaze never touches the sim worker.

(owner 2026-10-23, fidelity dial) **No message added for the fidelity dial** (§2.8, §11.6): a stage is a run set of headless runs (rework A11), and `progress` messages feed the stage ETA as today.

### 3.1 Frame batch layout
`frame_stride = 2 + 6 × max_actors` floats. Frame = `[t_s, active_count, actor_0 …, actor_{M−1}]`; actor record = `[x_m, y_m, level_index, speed_mps, heading_rad, state]`; `state` codes: 0 inactive · 1 routing · 2 moving · 3 queued · 4 riding · 5 stair · 6 dwelling-sitting · 7 dwelling-standing. An inactive actor has `x = NaN`. Actor ids are dense `0..M−1`, `M = max_actors` fixed at `init` (= generator population × 1.1, **D**). Batch byte length = `count × frame_stride × 4`. Headless runs post no `frames` and no `keyframe` messages.

### 3.2 `seek` semantics (settles deferred item 2)
The UI keeps a ring buffer of the last `ring_s` = 600 s of frames (**A**) and every keyframe. **Seek inside the buffer is UI-side**: jump to the nearest recorded frame; the worker is not involved. **Seek outside the buffer**: UI sends `seek{t}`; the worker restores keyframe `k = ⌊t / keyframe_every_s⌋`, steps silently to `t` and replies `seeked`; the UI then requests frames from `t` (`step` while paused, or `start`) — the worker posts frames only while stepping or playing (owner 2026-10-18, question (p)). A keyframe holds: all actor arrays (position, FSM state, agenda cursor, current route target), the event queue, all PRNG stream states, accumulators, log cursor. Routes are not stored; A* is deterministic so recomputation is identical. Correctness rule: **frames produced after a seek are byte-identical to the continuous run** (gates P2 `keyframe.resume_equals_continuous`, P6 `replay.scrub_then_play_equals_continuous`).

---

## 4. Contract 4 — run record

`{ record_version: "1.0", run_id: uuid, plan: {id, hash}, config: {id?, hash}, seed: uint32, build_hash: string (git commit of packages/sim-core at build), engine: string (e.g. "v8-12.4"), started_at, finished_at: ISO-8601 (UI clock; never read inside the core), duration_s, steps, headless: boolean, event_manager: "v1"|"v2", levels_in_run: string[], population: {generated, arrived, departed}, summary: { metrics: {[key]: number} (one number per key for the scalar §11 metrics — `queue_wait_mean_s`, `queue_wait_p95_s`, `lift_awt_s`, `utilisation_average`, `utilisation_peak_hour`, `copresence_share`, `copresence_per_100m2`, `chance_encounters_per_person_hour`; a metric with no data is omitted; per-space, per-cell and distribution metrics live in `per_space`, the accumulators or the event log; owner 2026-10-18, questions (c), (g)), per_space: {[room_id]: {time_of_use_s, mean_occupancy, peak_occupancy, copresence_mean}}, per_role: {[role]: {travel_time_s_mean, distance_m_mean}} }, warnings: string[] }`. The run set (IndexedDB, Phase 5) refuses to aggregate records whose `build_hash` or `plan.hash` or `config.hash` differ; `seed` may differ (it is not part of `config.hash`, §2.6).

(owner 2026-10-23, fidelity dial) No field added. The run-set refusal rule (`build_hash`, `plan.hash`, `config.hash`) applies to every stage (§5 stage rule); since the fidelity level (§2.8) is not in `config.hash`, the seeds of all three levels form **one** run set.

---

## 5. Sim clock and step order

- `dt = 0.1 s` default (appendix); all timers are integer step counts; sim time `t = step × dt`.
- Step `n`: **1** fire every event due at `n` (events spawned during step `n−1` were queued for `n`, never earlier) → **2** actors in ascending id: FSM transition, route if new goal, move/queue/ride/dwell → **3** world pass: density grid for step `n+1`, encounter detector, door/queue bookkeeping → **4** record (frame if `n mod record_every_steps = 0`, events, accumulators, snapshot if due, keyframe if due).
- Steering in step `n` reads the density grid computed at the end of step `n−1` (architecture node DENS "previous step").
- **PRNG (settles deferred item 1)**: **xoshiro128\*\*** (32-bit, 4 × uint32 state), seeded by **splitmix32** from `config.seed`. Streams in fixed order `generator, arrivals, events, dwell, movement, encounter`; stream *k* takes the next four splitmix32 outputs. Float in [0,1) = `(x >>> 8) × 2⁻²⁴`; normals by Box–Muller with the cached second value stored in the stream. Each subsystem draws only from its stream, in actor-id order. Stream states are part of every keyframe.
- **Gaze draws from no stream** (owner 2026-10-20, gaze): the gaze pass (§11.1) holds no keyframed state; its one random choice, a non-visitor's seeking trigger (p = `gaze.seek.p_regular`), is a hash, not a seventh stream: `h = s(s(s(seed ⊕ 0x67617A65) ⊕ actor_id) ⊕ n)` with `s(x)` = the first output of `splitmix32(x)` (`rng.ts`), all uint32, `n` = the trigger's step; `u = (h >>> 8) × 2⁻²⁴`; seek iff `u < p`. Order-independent, so the result is the same whether gaze runs alongside the run, after it, or after a seek. Every seeking trigger fires at or after the step at which its sample or record is emitted — never retroactively — and a record emitted at step n is fed before the samples of tick n; so gaze is also the same from the §11.2 store (owner 2026-10-20, elements; clarification). Lift triggers are sample-based (lift-lobby wait start and lift exit, §11.1 (iii)); elevator `queue` records trigger nothing (owner 2026-10-21, gaze; lift-lobby trigger option d).
- Determinism rule: **same plan hash + config hash + seed + build hash ⇒ byte-identical trajectory log and event log** (frames and `EventRecord[]` compared as bytes). Guaranteed within one engine (V8 in Node and Chromium); cross-engine identity is not promised (**A**).
- **Stage rule** (owner 2026-10-23, fidelity dial; §2.8, §11.6). **Stage k is defined by seed identity, never by completion order.** With the seed list S = `seedsFrom(first, n)`, stage k (k ∈ {1, 3, 5, 10}, k ≤ n) is published when **all of S[0..k−1]** are done, whatever else has finished (the default `parallel` schedule completes seeds in machine-dependent order). Its numbers are computed by the existing `aggregate` / `pairedDifference` over **exactly those k records in seed-list order** (floating-point sums are order-dependent). Hence stage k's run records are byte-identical to a direct k-seed run set on S[0..k−1], and its mean, sd, CI and verdict classes are equal to that set's, value for value. A later stage replaces an earlier one; it never averages stage results.
- **Residential draws** (owner 2026-10-22, D1–D10, step 3).
  - Every residential trip, visitor and courier is drawn **at generation** from hashed sub-streams `s(seed ⊕ hash("res:" + activity id))`, one per activity and population. Units are taken in plan order (proposal B2, as the gaze hash).
  - The `generator` and `arrivals` draws of legacy actors are unchanged in order and count.
  - Residential dwells are constants (**A**).
  - New cross-level journeys take the §7.1 mode draw from the `movement` stream, as every journey does.
  - No stream and no keyframed state are added, so the keyframe stays **v7** (§7.1).
  - New actors (residential visitors and couriers) take ids after every legacy actor.
  - On a mixed-use plan, office actors share the run-time streams with the new actors, so their movement is not byte-identical to step 2. No fixture is mixed-use and no gate requires it.
- The core contains no `Math.random`, `Date.now`, `performance.now`, `setTimeout` (lint gate, P2).

---

## 6. Sim-core package rules, public API, worker boundary

`packages/sim-core`: pure TypeScript, ES2022, no DOM types in `tsconfig` (`lib: ["ES2022"]`), no React, no I/O; tested with vitest in Node. Public API (`src/index.ts`):

- `loadPlan(json: unknown): Plan | LoaderError[]`
- `buildSpatial(plan, config): { grids: WalkGrid[], graph: RoomGraph, links: VerticalLinks }`
- `staticMetrics(plan, spatial): StaticMetrics`
- `createSim(plan, config): Sim` where `Sim = { step(n?: number): void, t: number, frame(): Float32Array, events: EventRecord[], accumulators: Accumulators, snapshot(): Snapshot, keyframe(): ArrayBuffer, restore(buf): void, runRecord(): RunRecord }`
- `protocol`: message types + `encodeFrame / decodeFrame`
- `vga(grid1m): Float32Array` and `graphDepth(graph)` (used by the analysis worker)
- gaze (owner 2026-10-20, gaze; §11.1): `gazeSamples(sim): GazeSample[]` (read-only), `createGaze(plan, config): { observe(t_s, samples), event(rec: EventRecord), result(): GazeOutput }`, `encodeGaze(out): Uint8Array` (canonical bytes: fixed field order, Float64 little-endian)
- elements and variants (owner 2026-10-20, elements; §11.2): `resolveElement(o): Element` · `walkHash(plan): string` · `applyVariant(plan, variant): Plan | LoaderError[]` · `classifyVariant(base, variant): { tier: 0|1|2|3, sim_tier: 0|1|2, reasons: string[] }` · `encodeSampleStore(samples, events, header): Uint8Array` / `decodeSampleStore(buf)` (`sim-core/src/metrics/gazeStore.ts`)
- plan edits (owner 2026-10-22, tier 2; §1.3 rule 12, §11.2):
  - `applyVariant(plan, variant, stated?: unknown): Plan | LoaderError[]` — unchanged for element-only variants (`stated` ignored). A variant with any plan edit needs `stated` with `hashOf(loadPlan(stated)) = variant.base.plan_hash`, else `E_VARIANT_STATED`.
  - `applyEditsStated(stated, edits): unknown | LoaderError[]` — the edited stated file (canonical JSON, §2.6 canonicalisation) before loading; the What-if exports exactly these bytes as the applied `plan.json`.
  - `populationHash(plan, config): { hash: string, anchors: {room: string, P: number}[] }` — `hash` = SHA-256 of the canonical JSON of the generated population for `config.run.seed` (per actor in id order: role, anchor, arrive_s, entrance, agenda target ids and dwell, depart, host); `anchors` = the anchor rooms in generator order with their §8 population P. Read-only; creates its own streams (§5); adds no state to the sim.
  - Files: `sim-core/src/plan/planEdits.ts` (ops, derived rules, validation), `src/plan/variant.ts` (dispatch), `src/geom.ts` (polygon difference / union / split by a line, vertex insertion), `src/population/populationHash.ts`, `src/index.ts`.
- thresholds, exits and counting lines (owner 2026-10-22, D1–D10, step 1; §1.2, §1.3 rule 13, §11):
  - `resolveThreshold(d): Threshold` (kind, walk, sight properties as an element, crossing speed and length) · `isGrade(level): boolean` · `isExit(entrance): boolean`
  - `exitPoints(plan, spatial, level): {exit: string, threshold: string, point: Pt}[]` — the §11 egress targets
  - `createCountLines(plan): { observe(t_s, frame: Float32Array), event(rec: EventRecord), result(): CountLineOutput }` (read-only; no stream, no clock) and `countLineBuffers(out)`
  - Files: `sim-core/src/plan/thresholds.ts`, `src/metrics/countLines.ts`, edits to `src/plan/{schema,loader,variant,planEdits}.ts`, `src/spatial/{grid,graph}.ts`, `src/actor/route.ts`, `src/movement/{doors,stairs}.ts`, `src/metrics/{gaze*,design}.ts`, `src/index.ts`, `src/protocol.ts`.
- layout generator (owner 2026-10-22, suggest layouts; §11.4). Pure; no import from `record/`, `sim.ts`, `metrics/` or any run data (it may import the pure, run-independent `src/hash` and `src/programmes/*`; owner 2026-10-22, suggest layouts; clarification):
  - `layoutKits: readonly Kit[]` (`src/layout/kits.ts`): pure data, one or more kits per `ProgrammeTag` (§11.4.2); from step 2 they live in the library entries (§11.5, field `kits`) with the same values.
  - `generateLayouts(stated: PlanFile, space: SpaceRef, opts?: { max_candidates?: int, replace_drawn?: boolean }) → { candidates: LayoutCandidate[], places_required: int, places_fit: int, notes: string[] }` (`src/layout/generate.ts`; clearance tests in `src/layout/clearance.ts`)
  - `furnishBaseline(stated: PlanFile, space: SpaceRef) → Edit[]` = `generateLayouts(stated, space).candidates[0].edits` (§11.4.3)
  - `layoutNotDrawn(plan: Plan, roomId: string) → boolean` (§11.4.1)
  - `SpaceRef = { kind: "room", id }` now; `{ kind: "zone", id }` from step 3 (programme zones, D2)
  - `LayoutCandidate = { id: string, space: SpaceRef, tag: ProgrammeTag, kit: string, variant: { orientation: "long"|"short", anchor_edge: int, option: int }, edits: Edit[], places: { desk: int, seat: int, counter: int }, aisles: Rect[], keep_clear: KeepClear[], assumed: string[] }`; `Rect = { level, polygon: [x,y][4], class: "primary"|"secondary"|"egress", width_m }`; `KeepClear = { level, polygon, reason: "door"|"swing"|"counter"|"window", source_id }`. The rectangles are output data, so the clearance gate checks them geometrically and the UI draws them.
  - ui (`ui/src/whatif/suggest/{run,rank,record,SuggestPanel}.ts(x)`): `rankCandidates(scored: ScoredCandidate[], opts) → Ranked[]` (pure; §11.4.5) · `runSuggest(base, space, opts)` (the Jobs driver; §11.4.4).
- programme library (owner 2026-10-22, D1–D10, step 2; §11.5):
  - `LIBRARY: ProgrammeLibrary` · `LIBRARY_HASH: string` · `validateLibrary(lib): LibraryError[]`
  - `resolveLabel(label, ctx: {planSynonyms, level, levelAnchors: {office: n, residential: n}}, lib?): {tag, rule: "plan"|"single"|"context"|"majority"|"legacy", senses: Sense[]}`
  - `labelReport(stated, lib?): W_SYNONYM_AMBIGUOUS[]` (pure; beside the plan)
  - `programmesOf(plan, config): EntryId[]`
  - `resolveConfig(partial, lib?)` · `loadPlan(json, lib?)` (optional last argument; the default is `LIBRARY`)
  - Files: `sim-core/src/programmes/{types,library,office,residential,retailFood,shared,service,validate,labels}.ts`; edits to `src/plan/{synonyms,schema,loader}.ts`, `src/population/{presets,schedules,occupancy}.ts`, `src/config.ts`, `src/metrics/purpose.ts`, `src/index.ts`.
  - The UI imports `LIBRARY` from `@behavior-sim/sim-core`, as it already imports `resolveConfig` (`ab/robustness.ts:11`) and `matchLabel` (`whatif/templates.ts:11`). That is analysis code, not the sim worker. The worker-adapter boundary below is unchanged.

Worker adapter boundary: `packages/ui/src/worker/simWorker.ts` imports only `createSim`, `loadPlan`, `protocol`; it owns the wall clock, `speed`, batching and transfer. Nothing in `sim-core` references `self`, `postMessage` or `window`. The massing tool (Phase 8) consumes `sim-core` through the same adapter.

---

## 7. Walk grid v1 and VGA grid

- Walk grid per level: square cells, `walk_cell_m` ∈ [0.25, 0.5] (default 0.5; fixtures use 0.25 where a 1 m door must be resolved). A cell is walkable iff its centre is inside a room polygon and outside every **blocking polygon element** (`walk = "blocks"`, §1.2) — the legacy rule, unchanged for polygons. **Blocking segment elements** join the edge-crossing test of rule 2 as boundaries that no door opens: a grid edge (incl. a diagonal) that intersects a blocking segment is removed, inside one room or across rooms. Polygon edges are *not* added to the crossing test (that would change every P2–P6 log). Grid-build warning `W_ELEMENT_NO_CELL` for a blocking polygon that contains no walk-cell centre (too thin for the grid: draw it as a segment). Passable elements are ignored. The string-pulled route and every move step never cross a blocking segment. (owner 2026-10-20, elements) 8-connected; a diagonal move is blocked if either orthogonal neighbour is blocked. An edge may cross a room boundary only where the crossing point is within ε + half a cell of a door segment **that joins the room of the edge's start cell and the room of its end cell** (the door's `rooms` pair, §1.3 rules 2 and 6); a door of any other room does not open the boundary (rule 2; owner 2026-10-20, spec OK, decisions.md row "Walk-grid crossing rule: the door must join the two rooms"). **Generalised** (owner 2026-10-22, D1–D10, step 1): read "door segment" as "passable threshold segment" (door, opening, steps, ramp, §1.2); the same join rule applies; glazed and half thresholds never open the boundary. Doors keep their capacity bucket and swing; an opening has no cap; steps and ramp add their crossing hold (§1.2). The room graph's edges are the passable thresholds plus link stops.
- Routing: A* on the grid (octile heuristic), then **string pulling** (funnel over the cell corridor) so the path is a polyline; path length = polyline length. Route cache keyed by `(level, from_cell, to_cell)`; cleared when a door's `access_controlled` state or room `bookable` status changes.
- Vertical links are graph nodes: stair edge cost = `length_m / stair.free_mps`; elevator edge cost = expected wait (0.55 × interval, **D**) + door cycle + `travel_s_per_level × |Δ|`.
- Density grid: separate, `density_cell_m` = 1.0; ρ at an actor = actors in the 3 × 3 block ÷ walkable area of the block [P/m²] (**D**).
- VGA: separate **1.0 m grid**, cell centres aligned to the walk-grid origin, visibility = exact centre-to-centre segment test (`lineOfSight`, `src/spatial/grid.ts`) against room boundaries minus door segments (owner 2026-10-22, D1–D10, step 1: minus **passable** threshold segments; glazed and half thresholds block, as glazed and half segment elements already do, footprint visibility), plus the edges of blocking polygon elements and blocking segments (footprint visibility, regardless of `see_through`; eye-level VGA is deferred, **A**; owner 2026-10-20, elements) (not a Bresenham cell walk; matches the depthmapX fixture, decisions.md 2026-10-17 depthmapX row); integration computed as depthmapX "Visual Integration [HH]" (global, radius n). Runs in `packages/ui/src/analysis/vgaWorker.ts` (analysis worker), never in the sim worker. The fixture `fixtures/syntax/office-floor.depthmapx.csv` is exported from depthmapX at exactly 1.0 m spacing with the same origin (assumption confirmed in decisions.md).

---

### 7.1 Vertical choice correction (owner 2026-10-24; implementation requested 2026-10-25)

This Phase 6 amendment implements the recorded first-arriving-car and floor-dependent stair-choice decisions. It retains the simple wait model, existing physical parameters, access rules and frame/event schemas. It adds neither a dispatch simulation nor a character system.

**Elevator banks.** No new plan field or proximity tolerance. For a journey from level A to B, two elevator links are interchangeable iff their A stops belong to the same loaded `stop.room`, both serve B, and their B stops belong to the same loaded `stop.room`. This is a destination-specific bank: a car that does not serve B cannot board that rider. Separate lobby rooms remain separate banks, even when their points are close. A one-link bank retains today's behaviour. For departure from a typical floor to outside, candidates have stops in the same departure room; no destination in the model is invented. Promoted entrance counts, stated arrival shares and per-entrance arrival releases remain unchanged (§1.3 rule 4); example links already representing whole banks must not acquire extra cars or have their intervals divided again.

Eligible riders share FIFO order `(q_join, actor.id)` across the bank. The first due eligible car boards up to its own `car_capacity`; excess riders keep their original join time. If several cars become due in one world pass, process scheduled arrival time ascending, breaking exact ties by plan link/stop order. Each car retains its own headway draws, interval, capacity and travel timings. Queue events use the existing `link:level` key of the **actual boarding car**. Snapshot waiting counts count a rider exactly once, under its route's representative stop until boarding, rather than duplicating a bank queue at every car. The actual boarded-car identity survives restore. A rider finishes at that car's actual destination stop and then follows a valid grid path onward; shared cached routes must not be mutated for other riders. Boarding remains the existing lumped service operation.

**Stair versus elevator.** For a new cross-level journey, read `vertical.stair_share.up` or `.down` for the number of represented levels traversed: `1`, `2`, or `3+`. Sort distinct represented elevations numerically (equal elevations share a rank); use the absolute difference of origin and destination ranks, independent of `levels[]` array order. Equal-elevation journeys consume no stair-choice draw. Floors omitted between supplied levels are not inferred from names or guessed heights; this represented-level limitation must accompany multi-level results.

An actor with `impaired: true` and `impaired_always_lift: true` never uses a stair or steps threshold. Contract 2 additionally permits `population.actors[].always_lift?: boolean` (default false; left absent when omitted; included in `config.hash` when stated), imposing the same prohibition without labelling the actor impaired. No new generated fraction or profile default is introduced; later characters may set this actor property. If no accessible lift route exists, the existing no-route warning/removal rule applies, never a stair fallback.

For other cross-level journeys, one uniform draw from the existing seeded `movement` stream chooses stairs iff below the configured share; shares 0 and 1 choose without a draw. Search a route restricted to the chosen vertical mode; if unavailable, use the existing unrestricted accessible route search. Thus a stair-only building remains usable by an actor without the prohibition. Static graph-distance queries remain minimum-cost queries without draws. Retain the journey's mode through recomputation/seek; draw again only for a genuinely new journey/goal, never each step or intermediate floor. Route-cache identity includes the vertical restriction and existing access/destination keys.

**State and compatibility.** Chosen journey mode and boarded-car identity are checkpoint state, in new numeric actor fields or existing unambiguous queue fields. Keyframe version becomes **7**; versions 2–6 are explicitly rejected. Frame stride/state codes, worker messages and event/run-record shapes stay unchanged. Restore before boarding, during a ride and after alighting must equal continuous execution byte for byte. This supersedes the earlier v6 literal in §1.2's steps note without changing its behaviour.

The correction intentionally changes some simulation outputs. The gate author owns necessary updates to `p4-determinism.test.ts`'s version assertion, `fixtures/thresholds/legacy-pins.json`, `fixtures/programmes/pins.json` and their canonical run/diagnosis snapshots. Plan/config/walk hashes remain pinned unchanged when no `always_lift` property is added. Rebaseline only runs and downstream diagnoses demonstrably affected by vertical choice; preserve other values and tolerances. New hand-calculated gates are authored before the build. Byte-pin refresh follows an independent gate-author audit of the corrected build, records old/new values and the named behavioural reason, and is committed/recorded before final gate-run; wholesale snapshot replacement is not a gate.

## 8. Occupancy model (brief §5, §2b)

`N_r(h) = A_r × ρ_tag × s_tag,d(h) × k_meas × k_user` — area [m²] × NECB 2020 Table A-8.4.3.3 peak density [p/m²] (T9) × hourly fraction for day type d (NECB A office · C lobby/retail/conference · B dining · G residential · H 24/7; T9; DOE T7 alternate) × one measured-vs-design factor (default 0.41 average / 0.68 peak, S15; alternative Duarte 0.55 cellular / 0.8 open, T14) × designer override.

- **Anchor rooms** (open-plan, cellular, unit) set the population: `P = Σ_anchor ⌊A_r × ρ_tag × k_meas × k_user⌋`, each actor assigned a target (office desks: desk assignment below); present at hour h = `P × s(h)`. **Office day multiplier** `m_d` (day `d` = `scenario.weekday`, §2.4; `day_type` "weekday" only, else 1): pre-hybrid Duarte Mon × 1.05, Fri × 0.85, Tue–Thu × 1.0 (T14); with `scenario.hybrid` on, the §2.1 `hybrid` multipliers Mon 0.95 · Tue 1.18 · Wed 1.15 · Thu 1.05 · Fri 0.63 instead (owner 2026-10-18). `m_d` scales attendance, so for office anchors it multiplies `k_meas` in P — `P_d = Σ_anchor ⌊A_r × ρ_tag × k_meas × m_d × k_user⌋` — and not s(h): the expected present count `P × s(h) × m_d` is the same, and present never exceeds the generated population (s(h) × 1.18 would pass 1 at s = 0.9) (**D**). Duarte's 14–16 h peak re-shape (`office_reshape.peak_hours`) is not built in v1 (deferred to P7 calibration, decisions.md 2026-10-17 carry-overs). Units: 2 + (bedrooms − 1), studio 1 (T10), Schedule G (T9; S18 agrees).
- **Desk assignment** (office anchors; owner 2026-10-18): a desk target is assigned only to an actor who is present; never two actors on one desk. When more actors are present than desks, the overflow takes touchdown seats and each such actor is logged "no desk". **Which desk** (owner 2026-10-20, `occupancy.desk_policy`, §2.5): `"assigned"` (default; "present" above = comes in that day under this policy) — each office-anchor occupant who comes in that day gets its own desk of its anchor room, drawn at random for the simulated day (seeded, `generator` stream, §5, **D**), and keeps it all day, from its first arrival to its last departure, absences included; when an anchor room has more such occupants than desks, the desks go to the occupants with the longest total presence that day (ties: lower actor id) and the rest take the overflow chain (touchdown seats, then a perch), each of their presence intervals logged "no desk" (**A**, coding agent's choice, `7cdc0d1`). The perch lattice avoids blocking elements only (`walk = "blocks"`); passable elements are ignored (owner 2026-10-20, elements). `"hot-desk"` — occupants choose in order of arrival, each taking the free desk with the highest §2.1 `desk.hot_desk_score`, so early arrivals get the preferred desks; the desk is held for the presence interval as built (**D**). Under both policies the pool order is unchanged (the anchor room's `assigned` desks, then touchdown seats, as built) and only the choice within a pool changes; the choice is made at generation, when presence intervals are known, so it adds no keyframed state (**D**). (Before 2026-10-20 the spec fixed no order; the build gave each arrival the lowest free desk in drawing order, `population/generator.ts` `deskAssignment`, which filled desks in tracing order.)
- **Office noon dip replaced by the lunch rule** (owner 2026-10-18): the office schedule's noon dip (NECB A 0.5 at hours 12 and 13; T7 DOE when selected) is removed — those hours take the value of the adjacent hours (0.9 in NECB A, **D**) — and lunch is the §2.1 `lunch` rule, so nothing is counted twice. Desk and cafe-kitchen lunchers stay present; out-of-building lunchers leave and return (below). Expected office present at clock time t (**D**): `P × s(h) × (1 − 0.90 × 0.25 × F_out(t))`, F_out(t) = P(lunch start ≤ t < start + duration) under the §2.1 lunch distributions (≈ 0.22 at 12:00, 0.43 at 12:30, 0.24 at 13:00, so ≈ 5 %, 10 %, 5 % of office occupants out).
- **Arrivals / departures (D)**: Δ = P × (s(h+1) − s(h)) per hour; Δ > 0 → arrivals as a Poisson process through entrances by `arrival_share`; Δ < 0 → departures. An out-of-building luncher departs through an entrance and returns through one by `arrival_share` after its lunch (§9); this replaces the departures-then-returns of the old noon dip. Elevator-kind entrances release in car batches (§1.3 rule 4).
- **Transient rooms** (wc, cafe-kitchen, print-aux, reception, lobby, meeting, amenity, parcel-room) are **not** seeded from density × schedule: trips from the anchor population (intermediate activities §2.1, S19 S20; lunch §2.1; meetings S16; visitor waits in the lobby §2.1) populate them; expected occupancy by **Little's law** `N = λ × W` (λ = trip rate into the room, W = dwell per visit), clamped at the 62.1 ceiling `A_r / ceiling_m2_per_person` (T5) by refusing entry (actor queues or takes the next nearest feasible room). Density × schedule is only a sanity band; a warning is raised when the simulated mean leaves ± 50 % of it (**A**).
- Capacity ceilings (T5): meeting 1.9 · break 3.7 · cafeteria 0.9 · lobby 9.3 · reception 3.1 m²/p; office 18.6.
- **Import**: EnergyPlus convention — `peak_people_per_m2` + 24-value fractions per day type, or an 8760 CSV, as ClimateStudio / Honeybee / OpenStudio emit (T1–T4). The default is shown beside every edited value (ClimateStudio pattern).
- NBC/VBBL occupant-load tables are never read (decisions.md).
- **Residents start at home** (owner 2026-10-22, D1–D10, step 3; decisions.md row "Test residential plan `ca4d47c` recorded").
  - With `residential.start_at_home` true (the default), a `unit`-anchor resident whose first presence interval begins at the window start is placed at t = 0 **at its unit target**, dwelling. It has no arrival frame at an entrance, no arrival `door_crossing` and no entrance queue.
  - Its `entrance` is still drawn from the `arrivals` stream exactly as today, and is used for its first return. So the draw sequence and the arrival-share split are unchanged.
  - Departures and returns follow the existing presence intervals from NECB Schedule G (T9; S18). The 07–09 h drop gives the morning down-peak; RM-24 [s] describes it, but no RM-24 value is used.
  - Office anchors and scripted actors are unchanged. At-home residents count as present, so `population.anchor_present_matches_formula` holds.
- (owner 2026-10-22, D1–D10, step 2) ρ_tag, the schedule letter per tag (`SCHEDULE_OF_TAG`, `other` and `parcel-room` on A as today) and the 62.1 ceilings are read from the library's space records (§11.5). The values are unchanged.

---

## 9. Event layer v1 and v2 (one Event-manager node, `config.event_manager`)

Common structure ([CF] §3.4): `Event { id, kind, participants: actor_id[] (1..n), space_query: {tag, capacity ≥ n, free: true, nearest_to: actor|room}, window: {t_start, t_end} | trigger, preconditions, procedure (ordered activities with durations), postconditions, alternative?, priority }`. Boundary rule (brief §5): movement never changes a target; the event layer never sets a position; an unreachable target (access class, closed door, full room) is an unmet precondition.

**v1 — planned-event subset** (S19 S20 S34 S16): per-role skeleton activities with fixed windows from the presence curve (S16); meetings as shared slots (§2.1) that wait for all participants; intermediate activities (wc, cafe-kitchen, print-aux) drawn probabilistically per actor per day in free windows; location = **nearest feasible space by graph distance** (S19) — feasible = tag matches, access allowed, `free` (bookable room not held, occupancy < capacity). Trip timing (owner 2026-10-18): wc and print-aux at a constant rate with the §2.1 `intermediate.min_gap`; cafe-kitchen by the §2.1 `intermediate.cafe_urge` rule (time since the last visit, first visit soon after arrival, suppressed during concentrated work or a meeting). **Lunch** (§2.1 `lunch`): one draw per office occupant per day — whether, start, duration, location; lunch is an intermediate activity (S20 Table 5.1 p. 50), so the conflict rule below applies to it; at the desk = sitting at the actor's own desk or touchdown seat; an occupant with neither (a perch, §8 overflow) eats at its perch and no lunch event is planned, so it is not held for the lunch slot and its intermediate trips still apply (**A**, defect fix 2026-10-20 `7cdc0d1`: a placeless lunch event ran wherever the actor stood and left it there); cafe-kitchen = the nearest feasible cafe-kitchen; out of building = departure, then return after the lunch (§8). **Visitor wait** (§2.1 `visitor.wait_s`): reception check-in → the visitor waits at a lobby seat or standing point → the host walks from its current location to the visitor, timed so it arrives at the end of the drawn wait (a host route longer than the wait stretches it, **D**) → both walk to the host's meeting room or desk; host and visitor are participants of one visit event. Lunch and the visitor wait are drawn for generated actors (§8); a scripted `population.actors` agenda (§2) is followed as written (a scripted visitor is not collected by a host), while intermediate trips still apply to a scripted actor with an `anchor` unless its `trips` is false or `intermediate.per_day` is emptied, as since Phase 3 (`events/manager.ts` trip rule) (**D**). Conflict rule: a skeleton event always wins; an overlapping intermediate activity is **dropped** (P3 gate). Rule-triggered spontaneous events fire at step n+1. The detector only *classifies*; the `ENC → EVM` edge is inactive (`p_recruit` = 0, candidates counted). (owner 2026-10-22, D1–D10, step 2) The v1 trip set (wc, cafe-kitchen, print-aux, lunch, meetings, visitor wait) is the office entry's `activities` with `read_by` ∋ `sim` (§11.5). The trip rule (`events/manager.ts`) is unchanged in step 2. The audit M3 fix (a population makes only its own activities' trips) is step 3.

**Residential activities** (owner 2026-10-22, D1–D10, step 3, D6: trips outside the unit only).

**Trip gate (audit M3).** A population makes only the trips in its own library activity list. Office trips are unchanged for office anchors. `unit` anchors make no office trip.

Activity table: library `residential.when.activities`. Rates are per unit per day unless stated, with the class and read status of `research-residential-mixed-use.md` §1. Hour-band profiles and every dwell are **A**.

| id | destination | rate | dwell | profile, weekday (weekend) | rule |
|---|---|---|---|---|---|
| parcel-pickup | parcel-room | 0.20 (derived, RM-1 [v], RM-3 [v]) | 60 s | 07–09 10 %, 09–17 20 %, 17–20 50 %, 20–23 20 % (same) | if nobody of the unit is home, chained to the next return (a stop on the way in) |
| mail-check | parcel-room, or a stated mail zone | 0.5 (A, RM-6 [s]) | 30 s | as parcel | merged with a parcel pickup by the same resident within 60 min |
| garbage | garbage-room | 3 / week (derived, RM-7 [v] volume + A litres per trip) | 60 s | 07–09 30 %, 17–21 50 %, 21–23 20 % | — |
| laundry | laundry | 1.5 sessions / week (derived, RM-8 [v]; ratio input RM-9 [s]) | 3 visits × 180 s | session start 18–22 100 % (09–18 100 %) | **return trip**: load at t → home → move at t + 180 s + washer 1800 s (A, RM-10 [s]) → home → collect at move-end + dryer 2700 s → home; the span fits one home interval |
| gym | amenity | 0.12 (derived, RM-5 [v] + A share) | 2700 s | 06–09 50 %, 17–21 50 % (09–18 100 %) | — |
| amenity-lounge | amenity | 0.05 (A) | 3600 s | 18–23 100 % (12–23 100 %) | — |
| bike | bike-room | 0.25 (A, RM-11 [s], RM-12 [s]) | 90 s | — | always chained to a departure or return of the unit's residents, chosen uniformly |
| social-visitor | host unit (invited) | 0.08 visitors (A, RM-13 [s]) | 7200 s | 12–17 30 %, 17–22 70 % (11–22 uniform) | arrives from `street`, only while a host is home |
| service-visitor | host unit (invited) | 0.05 (A) | 3600 s | 09–17 100 % | as social |
| food-courier | point 0.6 m outside the unit door, corridor side | 0.08 (A) | 180 s | 11–14 30 %, 17–21 70 % | from `street`; never enters the unit |
| parcel-courier | parcel-room | 0.12 visits (derived, RM-3 [v]) | 300 s | 09–18 60 %, 18–21 30 %, 07–09 + 21–22 10 % (blend, RM-1 vs RM-3 conflict) | from `loading`, else `street` |

**Generation rule (D).** All draws come from the §5 residential sub-streams. For each unit u and activity a:
1. Draw K ~ Poisson(r_a × W_a), where W_a is the profile share inside the run window.
2. Draw K times from the profile restricted to the window (uniform within the hour).
3. Pick the executor: a resident of u who is home at t, chosen uniformly.
4. If nobody of u is home at t:
   - chain the trip if the activity has a chaining rule;
   - otherwise move it to the nearest instant (ties: the earlier) at which a resident of u is home and the activity's span fits before that resident's next departure;
   - if nothing fits, drop the trip and count it in the generation report as `W_TRIP_DROPPED {activity, unit}`.
5. Visitors and couriers are new actors whose arrival and departure follow the table. A visitor's time must lie inside a host-home interval, by the same rule.

Placed trips join the resident's agenda before the run and fit its home intervals, so the conflict rule never drops them. Residential visits and courier calls are agenda legs of their own actors and **never generator `events`**: a residential plan's `events` list stays `[]`.

**Destination at run time.** The destination is the nearest feasible space by graph distance, as above. Feasible now means:
- the space has the activity's destination tag; it may be a room **or a programme zone**;
- `admits` holds (§1.4);
- occupancy is below capacity.

The distance to a zone is the graph distance to its room plus the grid path from the room entry to the zone's first place. Ties go to rooms before zones, then the lower id (**A**).

A plan with no space of a destination tag drops that activity with `W_NO_DESTINATION {activity}`, once per run. Trip legs: unit target → a place of the destination (`placesOf`, §1.2) → dwell → unit target. Cross-level legs use §7.1 (lift bank, stair share by floors).

`dwell` records gain `zone?` when the space is a zone. The key is omitted otherwise, so legacy logs keep every byte.

**v2 — scheduler** (S17; toggle; built after Phase 7): each candidate event has a priority and a priority function; one event per actor at a time; a **greedy set-partitioning scheduler** selects the highest-priority non-overlapping set and re-runs after every completed procedure step; running event **+50 %** (`config.v2.running_boost = 0.5`, unvalidated); unmet precondition → postpone; only `emergency` diverts; interrupts, alternative plans ([CF] §3.4), dynamic room status ([APM] §IV B). A detector candidate becomes an **unplanned event admitted with `p_recruit`**; refused proximity stays co-presence. Verified by same-seed toggle A/B delta + tier 3 (brief §3).

---

## 10. Encounter detector (world pass, spatial hash of 1.5 m cells per level)

For every pair (a, b) with |p_a − p_b| ≤ `r_m` on the same level, in (id_a < id_b) order:
1. **Planned**: both are participants of the same active event.
2. **Chance**: else if both stationary (state 6 or 7), neither Queued (3) nor Riding/Stair (4, 5), not in a common event, mutually facing (|angle(heading_a, p_b − p_a)| ≤ 60° and symmetric; seated heading = target `heading_deg`, standing heading = last movement heading), and the pair's contact timer reaches `T_s` = 20 s (timer resets when any condition fails for > 1 step).
3. **Co-presence**: every other pair within `r_m` — passing events (one or both moving) and stationary pairs that fail facing or duration.
4. **Recruitment candidate** (S44 S45): a moving actor passing a stationary actor within 1.5 m with line of sight (exact segment test between the two positions, `lineOfSight`, `src/spatial/grid.ts`, as §7 VGA: no wall, no obstacle; owner 2026-10-18, question (e); through passable thresholds, blocked by glazed and half ones, owner 2026-10-22, D1–D10, step 1) is recorded as `candidate`; admitted with `p_recruit` (v1 0, v2 0.10 **A**) → chance (v2 unplanned event).

`EventRecord` kinds: `encounter {kind: planned|chance|copresence|candidate, a, b, t0, t1, cell, level, posture_a, posture_b}`, `door_crossing {door, actor, t, dir}`, `queue {service_point|door|elevator, actor, t_join, t_served}`, `dwell {actor, room, target?, t0, t1, posture}`, `occupancy {room, t, n}` (at snapshot ticks), `event {event_id, kind, participants, t0, t1, space, interrupted?: boolean}`. (owner 2026-10-22, D1–D10, step 1) `door_crossing.door` is the id of any passable threshold; `queue {door}` records and snapshot `queues` door keys exist for `kind = "door"` only. No record kind or field is added.

**Observer codes per snapshot** (every `snapshot_every_s`, at `snapshot_offset_s`): per actor one of `sitting · standing · walking · interacting` (S37; interacting = currently in a planned/chance/co-presence pair with both stationary, **D**); plus `visiting` = standing actor ≤ 1.5 m from a sitting actor at a `desk` target, group ≤ 3; `chatting` = all sitting, ≥ 2 within 1.5 m (S38). Queue length at every service point, door and elevator stop is recorded at the same tick, in the snapshot `queues` map; a service point, door or stop absent from the map has queue length 0 (owner 2026-10-18, question (d)).

---

## 11. Metric definitions

C = calibrated against tier 2 (compare pair exists) · B = literature benchmark only · desc = descriptive · F = face-validated only.

| metric | formula | unit | status |
|---|---|---|---|
| Area schedule | Σ area per tag, per level | m² | desc |
| Room → core walk distance | grid path length from room centroid to nearest stair / elevator stop | m | desc |
| Desk-to-desk distance distribution | pairwise grid path lengths between desks; share ≤ 18 m (daily) / ≤ 34 m (weekly) | m, % | B (S43) |
| Circulation ratio | Σ area(is_circulation) / Σ area(all) | — | desc |
| VGA integration | depthmapX HH on 1 m grid | — | B, plausibility only (S38 S43) |
| Residential static | units per core; corridor length per unit = Σ corridor length / units; unit door → nearest elevator stop path length | —, m, m | desc (**A**) |
| Queue wait | mean and p95 of `t_served − t_join` per door / stair / lift / service point | s | C (peak-hour queue length only) |
| Throughput | door crossings per 10-min window ÷ width | p/s/m | C (hourly main door) |
| Line flow (owner 2026-10-22, D1–D10, step 1) | per counting line (every passable threshold + every `count_lines[]` entry), crossings per 1-min bin by direction; flow = (+ and −) per minute; per metre = flow ÷ line length (`width_m` for a threshold). Method below | p/min, p/min/m | C (hourly main door = one threshold line); else desc |
| Egress travel distance (owner 2026-10-20, item 8; generalised owner 2026-10-22, D1–D10, step 1, D4) | walk-grid route length from each dwell place (every `targets[]` point) to the nearest exit point on its level (`exitPoints`, below) | m | desc vs NBC / VBBL 3.4.2.5 |
| Travel time, distance per role | per completed route: Σ dt in states 1–5; polyline length | s, m | B (S31 S36), tier-1 gate |
| Utilisation | (occupied desk-minutes / desk-minutes) for average and peak-hour | % | B vs 41 / 68 (S15) |
| LOS class per cell | Fruin band of 1/ρ. v1: **live** LOS per cell from the frame on screen (ρ by the §7 3 × 3 rule; lift riders and stair users excluded). The time-weighted mode over the window needs a time-resolved LOS accumulator in sim-core, later (owner 2026-10-18, question (q)) | A–F | B (S6) |
| 5-min peak lobby / lift demand | max over 5-min windows of arrivals at lift stops ÷ P | % | B (S10 S12) |
| **Co-presence per space per snapshot** (headline) | at each snapshot: people interacting ÷ people present; interacting per 100 m². In the P6 Q4 design view (collaboration) the co-presence share is not the headline: it carries a "depends on desk pitch vs the 1.5 m radius" chip and no verdict (owner 2026-10-20, decisions.md row "Owner decisions after the P6 visual review loop" (1)) | %, p/100 m² | C vs rounds; B vs 30 %, 5.06 / 2.43 / 1.13 (S37) |
| Posture-code shares | sitting / standing / walking / interacting ÷ present, per space per snapshot | pp | C |
| Occupancy per space per round | n present at snapshot | p | C |
| Time-of-use per space | Σ t with n ≥ 1 ÷ window | % | B ([CF] Table 5) |
| Dwell distribution per programme | histogram of `dwell` durations per tag | s | B / F |
| Route share | crossings per corridor segment / vertical link ÷ total trips | % | F (sensitivity gate P4) |
| Chance encounters | count per person-hour; secondary. The P6 Q4 design headline is planned + chance encounters outside WC rooms per person-hour (owner 2026-10-20, decisions.md row "Owner decisions after the P6 visual review loop" (1)) | /p·h | F |
| Interruptions (v2) | count, location, delay caused | —, cell, s | F (S31) |
| Lift AWT | mean elevator wait (`t_served − t_join` of elevator `queue` records), `summary.metrics.lift_awt_s`; reported for any preset with elevator waits (owner 2026-10-18, question (g)) | s | B vs 25–42, residential (S12) |

**Counting lines** (owner 2026-10-22, D1–D10, step 1). Computed only from what a run already records, so no log byte changes. *Threshold lines*: from the `door_crossing` records (exact, including the arrival record an entrance emits; + = `dir` `"ab"`, − = `"ba"`). Frame chords at 0.5 s can cut a door jamb, so frames are not used for thresholds. *Drawn lines*: from the recorded frames (§3.1, Float32, every record tick). For each actor and each pair of consecutive recorded frames in which it is active (x not NaN) on the line's level in both: side(p) = L if cross(q₂ − q₁, p − q₁) > 0, else R (a point on the line counts as R). A crossing is a side change whose chord meets the closed segment [q₁, q₂]; L→R is +, R→L is −. An actor that changes level or becomes inactive between the two frames is not counted. `CountLineOutput { lines: [{id, level, kind: "threshold"|"drawn", length_m, bin_s: 60, plus: Uint32Array, minus: Uint32Array}] }`, bins from run start. Displayed as p/min and p/min/m per line and window. A count sheet (P7) may name any line id; the main door is one threshold line, so `compare.hourly_main_door_within_30pct` is unchanged.

**Egress exit points** (owner 2026-10-22, D1–D10, step 1, D4). An exit is an exit stair (`vertical_links[].exit`) **or** an entrance with resolved `exit` true. Exit points on a level: every passable threshold of a room holding an exit stair's stop on that level, plus the outside threshold of every exit entrance on that level. Each point is the threshold midpoint, else 0.3 m off it on either side when the midpoint's walk cell is blocked (the `exitDoors` rule as built, `metrics/design.ts`). The egress verdict card ranks **desks** where the level has desks (as built, so ARCH540 A / B, which have no street exit, keep their cards), and **all dwell places** where it has none (so `residential-floor` gets an egress row). The per-place distances for every target are shown in the egress table and ringed on the plan (**A**; the step-2 library names each programme's dwell places).

(owner 2026-10-22, D1–D10, step 2) **Dwell places for egress.** The egress card's origins are the library's `egress_origins` per entry (§11.5). Office = `desk` targets, so the ARCH540 A / B egress cards and the `egress.street_exits_counted` pins hold. Residential = all dwell places, as step 1 built it. **Purpose labels.** The exported `PURPOSES`, `PURPOSE`, `PURPOSE_LABEL` and `purposeOfTag` stay the legacy (office) tables, byte-equal, and are built from the office entry's `purpose_label` and the space records. Programme wording comes from the new accessor `purposeLabel(code, entryIds)`, which the trail legend calls with `programmesOf(plan)`. With `[office]` it returns `PURPOSE_LABEL` verbatim. With `[residential]` code `desk` reads "to home" (**A**). The codes and indices never change.

(owner 2026-10-22, D1–D10, step 3; owner 2026-10-24, decisions.md row "Owner answers 2026-10-24" (3)) **Residential egress origins.** The residential `egress_origins` = **unit entry doors** + **the farthest point of each shared room**.
- **Unit entry door.** For each `unit`, take every passable threshold joining it to a non-unit room. The origin is the threshold midpoint, or 0.3 m off it toward the unit when the midpoint's walk cell is blocked (the `exitPoints` rule).
- **Shared room.** For each room or programme zone tagged `parcel-room`, `laundry`, `garbage-room`, `bike-room`, `storage` or `amenity`, the origin is the walkable cell centre whose route to the nearest exit point on its level is longest (ties: lower x, then lower y).
- An origin on a level with no exit point is listed **"no exit on this level"** with no distance. It is never 0 and never dropped.
- Office keeps `["desk"]`, so the ARCH540 egress keys hold.

**Lift waits by population** (desc; benchmark S12 25–42 s for residents). These come from the elevator `queue` records, grouped by the actor's population and hour. They are read-only.

**Lobby flows by population.** Threshold and count-line flows are split into resident, visitor and courier from `door_crossing` records joined to the actor's population. They are read-only.

v1 scope (owner 2026-10-18, question (f); as built on `4ee3eb2`, P6 parts revisable in the P6 rework). Scalar rows are `summary.metrics` keys built in sim-core in P5 (§4). The P6 UI draws from the log, snapshots and accumulators: dwell per programme (p25–p75 bar with median, not a histogram), door use per 30 min, queue peak per 5 min, live LOS. Built in **P7** for the compare gates: posture-code shares per space per snapshot (`compare.posture_shares_within_10pp`), hourly main-door count (`compare.hourly_main_door_within_30pct`), peak-hour queue length from the snapshot `queues` (`compare.peak_queue_within_2`); occupancy per space per round is already the snapshot `per_space`. **Not built in v1** (definitions kept): 5-min peak lobby / lift demand; route share as a run metric (the P4 gate `sensitivity.move_cafe_shifts_flow` computes it in the test); throughput per 10-min window per door; the time-weighted LOS mode.

### 11.1 Gaze maps: G (gaze heat with wall heights) and E (exposure) (owner 2026-10-20, gaze)

Owner, verbatim: "Build the gaze feature as two separate maps (gaze heat with wall heights, and exposure) plus first-person view. Research sign-seeking gaze height first so the height bands get a proper confidence label." Uses: signage / wayfinding / feature walls (G); privacy and exposure, visibility of shared spaces (E). Parameters §2.7. Reference method: the approved mockup `docs/research/gaze-mockup-compute2.mjs` (non-normative where it differs from this section), adjusted by research §H and by the rules below.

**Contract (read-only).** Pure sim-core, `sim-core/src/metrics/gaze.ts` (no stream, no clock, no DOM). Input per sample tick (a frame tick, step 4 of §5) and per active actor on a level in `levels_in_run`: `GazeSample { id, x, y, level, heading_rad, state }` as in the §3.1 frame record, plus `role` (generator, static), `lead_xy` (states 1–2: the point `walk.lead_s` × speed ahead on the actor's current route polyline; the position when the route is done) and `remaining_m` (route length left to the current goal), read by `gazeSamples(sim)` without writing sim state; plus the run's `door_crossing` and elevator `queue` records. Computing gaze changes no byte of frames, events, keyframes or the run record, and not `config.hash` (§2.6). Same samples + events + plan + `gaze` block ⇒ byte-identical `encodeGaze` output. Output, not part of the run record: `GazeOutput { gaze_version: "1.0", run: {plan_hash, config_hash, seed, build_hash}, gaze_hash, sample_s, levels: [{ id, person_s: {walk, seek, stand, seat, meeting}, G, E, checks }] }`.

**Viewers.** States 1–2 walk (seek while a seeking window is open), 3 and 7 stand, 6 seat (meeting in a `meeting` room); 0, 4, 5 are not sampled. Each sample is `sample_s` person-s of mass: seat → `task` × `p_task`, the rest to the look-up kernel; stand → `phone` × `phone_down`, the rest to the kernel; meeting → `meeting` (all). Azimuth centre: walk and seek = direction to `lead_xy` (frame heading when it is within 0.15 m); stand = frame heading; seat = the `heading_deg` of the seat's target (the target point within 0.3 m of the sample) when the plan file states it, else the direction to the nearest edge point of a **blocking** element within 1.0 m in the same room (owner 2026-10-20, elements), else the loader default; "stated" is read from the raw plan JSON or a loader flag (builder's choice) (mockup rule, **A**; gaze only, the §10 encounter facing is unchanged). With no target within 0.3 m, the frame heading.

**First hit, exact elevation integration (D).** Per fan ray, in distance order up to `max_m`: wall faces (room boundaries minus door segments, the §7 `lineOfSight` geometry; doors open full height, **A**; owner 2026-10-22, D1–D10, step 1: minus **every** threshold segment; door, opening, steps and ramp open full height; a glazed or half threshold is treated exactly as a segment element with its resolved §1.2 properties, `walk` blocks), elements (§1.2; owner 2026-10-20, elements): polygon prisms from `bottom_m` to `height_m` (side, top, and underside when `bottom_m` > 0) and segment planes from `bottom_m` to `height_m` — where a ray's elevation interval crosses an element, the part at heights with τ = 0 ends there (deposited on the element), the part with τ = 1 continues unchanged, and a perforated element deposits (1 − t) of the crossing mass and passes t onward, keeping its elevation interval (deterministic fractional pass-through, closed form, no sampling, **D**); glazed parts deposit nothing (**A**); per sample, all buckets still sum to `sample_s` — and other sampled actors' bodies (cylinders, §2.7; own body excluded). Elevation e from eye height h is at z = h + r·tan e at horizontal distance r. The ray's elevation mass is split in closed form (truncated-normal Φ differences; no elevation sampling) to the first surface each e meets: floor (z = 0; the elevation interval is split further at floor-cell boundaries along the ray, each part to its cell), ceiling (z = `ceiling_m`; per room), obstacle (side or top; per obstacle), body (`people_near` if r < `near_m`, else `people_far`), wall face (its 0.1 m height bin; movers also by 0.25 m along-face bin), or `void` (beyond `max_m`). Seated look-up mass is ray-cast by the same rule (owner 2026-10-21, gaze; seated geometric): a ray below horizontal ends on an element's side or top only where it crosses that element's footprint at heights up to its `height_m` (default `furniture_top_m` 0.75), else it continues to the floor, walls or `void`; bodies and elements (pods, screens 1.2 m) block as for other viewers. Bucket: mass ending on the seated viewer's own desk — the hit element whose footprint's nearest point is within 1.0 m of the viewer (the heading rule's radius) — goes to `worksurface` only (not also to its `obstacles` entry); any other element to its `obstacles` entry (furniture). The `p_task` share is unchanged (`task`, no ray). Per sample, all buckets sum to `sample_s` (§12).

**Seeking (§H H3–H8, horizon scan only).** Triggers per walking actor, each at a step n (used by the §5 hash): (i) entry — the actor's first sample of the run within ε + 0.5 m of an entrance door midpoint or link stop; its window lasts until `entry_m` have been walked (summed sample-to-sample) and at least `duration_s`; (ii) branch — a `door_crossing` record into a room whose room-graph degree (doors + link stops; owner 2026-10-22, D1–D10, step 1: passable thresholds + link stops) ≥ `branch_degree`, n = its `t` / dt; (iii) lift — (a) lobby: the first sample of each lift wait, i.e. a sample with state 3 and `lift_wait` true whose previous sample of that actor lacked either (or the actor's first sample); `lift_wait` (optional `GazeSample` boolean, absent = false, read by `gazeSamples` without writing sim state) is true iff the actor is held in an elevator's queue (its hold kind is the elevator wait, the hold that later yields its elevator `queue` record), wherever it stands; (b) exit: the first sample after the actor leaves state 4 (arrival level, research H7). Elevator `queue` records fire no trigger. Both triggers are sample-based, so none fires before its sample (rule §5); the sim log is unchanged (owner 2026-10-21, gaze; lift-lobby trigger option d); (iv) final approach — the first sample of a route goal with `remaining_m` ≤ `final_m`. (ii)–(iv) open a `duration_s` window; overlaps extend a window, never stack. A sample without `lead_xy` / `remaining_m` uses the frame heading as its centre and cannot fire (iv). Who: role `visitor` on every trigger; every other actor on a trigger with u < `p_regular` (§5 hash). The sim keeps no familiarity memory, so the research's "first-trip occupant" is read as visitors only (**A**). Inside a lift-lobby window (iii a) the seeking kernel also applies to that actor's state-3 samples with `lift_wait` true (owner 2026-10-21, gaze; lift-lobby trigger option d, clarification: the queued person seeks; spec OK proxy for Yeony, row 156). Seeking changes only the kernel, never speed or route (read-only; §H's 0.8 × slowing is not applied). Aiming at a sign is deferred with sign objects (§15.5).

**Faces.** Each room-polygon edge minus door segments, cut into ⌈L / `face_chunk_m`⌉ equal chunks (≤ 2 m); a shared wall is two faces, one per room side; id `room:e{edge}.{segment}:{chunk}`; height bins of `z_bin_m` from 0 to `ceiling_m`. Facade = the face lies on the exterior plate boundary of §2.1 `desk.hot_desk_score` (geometry exact). (owner 2026-10-22, D1–D10, step 1) A glazed or half threshold gives faces as a segment element, id `th:{id}:{a|b}:{chunk}`; door, opening, steps and ramp give none. Each segment element gives two faces (one per side), id `el:{id}:{a|b}:{chunk}`, chunked as wall faces, height bins of `z_bin_m` over [`bottom_m`, min(`height_m`, `ceiling_m`)]; they join the wall (non-facade) bucket and the signage ranking. Polygon elements stay per-element in the furniture bucket (the `obstacles` record, keyed by id) (owner 2026-10-20, elements).

**G output (per level).** Look-s (person-s × kernel mass) per floor cell; per face × height bin, for all viewers and for movers; per face × along bin × height bin, movers; per room ceiling; per obstacle; totals and shares per viewer kind of floor, wall (non-facade), facade, ceiling, furniture, worksurface, people near / far, void, task, phone, meeting. Display unit look-s per m² (÷ cell, bin or footprint area). Movers = actors whose role is not `staff`: states 1–2 anywhere + states 3, 7 in rooms with `is_circulation`, access `public`, or tag `cafe-kitchen` / `print-aux` (**A**; staff excluded by owner decision 2026-10-20, gaze: "Signage ranking: exclude staff; count only walkers and visitors (and standing/queuing people who are not staff)"). Staff still count in all-viewer G totals and in E. Peak band of a face = the shortest run of contiguous height bins holding ≥ 50 % of its mover look-s (ties: the lowest). Signage ranking: non-facade faces ≥ 0.5 m long by mover look-s per m² (ties: face id); the top 5 get elevations.

**E output (per level).** Target points at `target_z_m`: each `desk` target, with means per `cellular` room and per `meeting` room (its `seat` targets); each `zone_cell_m` cell of rooms tagged `cafe-kitchen` or `amenity`. Per viewer sample and target within `max_m` (targets within 0.3 m of the viewer skipped: own seat): **in view** = |offset from the azimuth centre| ≤ `in_view_deg` and a 3D line of sight from eye to target (no wall outside a door segment (owner 2026-10-22, D1–D10, step 1: outside a threshold segment; a glazed or half threshold multiplies by its τ as an element); each element the 3D line crosses multiplies it by τ at the crossing height (so a solid or frosted crossing gives 0, glazed 1, perforated t); in view and looked toward are each × Π τ (owner 2026-10-20, elements); bodies do not block E, **A**) → + sample person-s; **looked toward** = in view × exp(−o² / 2σ_h²) × exp(−(ε − μ_v)² / 2σ_v²) (0 beyond the cut or outside `elev_window_deg`; ε = elevation of the target from the eye) × the kernel's share (walk and seek 1, stand 0.7, seat 0.2, meeting 0), so looked toward ≤ in view (**D**: research "the G kernel"; the mockup used azimuth only). Kept apart: passers (states 1–3, 7) and seated neighbours (state 6). Targets in `cellular` and `meeting` rooms count only viewers outside that room; open-plan desks count all. Zone cells count only walkers (states 1–2) outside the zone's room ("seen from routes"). Unit person-s.

**Normalisation and A/B.** Every G and E value is also given per 100 person-h of sampled presence on the level (÷ (Σ sample person-s / 360 000)). A/B shows both sides' normalised values on one shared numeric colour scale (no per-side min–max). A run set averages each element over its seeds and refuses to mix `gaze_hash`, as it does `config.hash` (§4).

**Confidence labels** (the classes of `ui/src/app/design/confidence.ts`; research §H.5 wording). A face's band carries two labels, never one: walking part — class `sourced`, "Height from measured walking eye angle; head assumed level (indirect evidence)", confidence **medium** (W3, H1, H2); seeking part — class `assumption`, "Sign-seeking height aimed at a horizon scan (no signs in the plan yet), not measured gaze", confidence **low** (H3–H8); plus the note "Overhead and above-door signs are mostly seen in seeking mode; their score depends on the visitor share and trigger assumptions." Standing and seated looks: `assumption` (T1–T3, D1–D3). Face geometry and facade flags: `geometry`. E "in view": the run's position drivers, never `geometry`; E "looked toward" from seated viewers: `assumption` (`p_task`).

**UI (P6).** Two separate maps, G and E, never merged into one score (research V3). G: floor heat and face strips on the plan; walls shaded by height bin in the 3D view; elevations of the top-5 signage faces (along × height shading, peak band bracketed, reference lines at 1.5 m wall-sign centre (CAN-ASC-2.4 draft), 2.1 m above-door exit (**A**), 2.3 m overhead / blade centre). First-person view in the 3D view: camera at a chosen agent's eye (1.60 / 1.20 m), level (head pitch 0), along its azimuth centre, horizontal FOV 90° (mockup), walls shaded by height bin, the agent's own kernel outline (± cut, μ_v ± 2σ_v) in its current mode, following the Timeline. E: per desk, room and zone cell, passers and seated neighbours shown apart. A/B side by side, per map. **Validation checks, displayed — not gates, not plan verdicts:** people share of walker look mass 15–25 % at walkway LOS A–B and 50–60 % at LOS E–F (ρ at the viewer by the §7 rule; W6); floor + furniture share of walker look mass 35–50 % (W7); visitors' seeking time ÷ walking time 1–5 % (H9; an upper bound for sign gaze until signs exist).

**Legacy equivalence (D; owner 2026-10-20, elements).** An element with only `polygon` + `height_m` is solid, blocks, use none, bottom 0 — byte-identical to the pass before elements. (owner 2026-10-22, D1–D10, step 1) A plan whose thresholds are all doors gives the same faces, ids and `encodeGaze` bytes as before thresholds.

### 11.2 What-if variants (owner 2026-10-20, elements)

**Variant file** (`*.variant.json`): `{ variant_version: "1.0", id: string, name?: string, base: { plan_id, plan_hash }, edits: Edit[] }`, `Edit` one of
- `{ op: "add", element: <§1.2 obstacles entry, new id> }`
- `{ op: "remove", id }`
- `{ op: "modify", id, set: {<§1.2 fields except id, level, geometry>}, unset?: string[] }` — the entry stays at its array position
- `{ op: "move", id, translate: [dx, dy], rotate_deg?: number, about?: [x,y] }` (default `about` = footprint centroid / segment midpoint; no level change: remove + add).

Edits apply in order; `applyVariant` refuses a base whose `plan.hash` ≠ `base.plan_hash` (`E_VARIANT_BASE`), an unknown id (`E_VARIANT_ID`), and returns the loader's errors on the result. `variant_hash` = SHA-256 of the canonical JSON (§2.6) of `{ base_plan_hash, edits }` (renaming does not rehash). The applied plan's `plan.hash` is computed as for any plan. Rooms, doors, targets, zones and service points are editable by the plan edits below (owner 2026-10-22, tier 2; replaces "Rooms, doors, targets, zones, entrances, links are not editable in a variant (a new plan instead)"); vertical links, levels and entrances are not editable (a new plan option instead).

**Plan edits** (owner 2026-10-22, tier 2). The `Edit` union gains ops that carry `kind`. The four element ops keep their shape (no `kind` = an element), so every existing `variant_hash` is unchanged. All coordinates in metres (§1.1); all ops on one level; ids of new entities are given in the edit and must be unique in their array. Plan edits apply to the stated file (§1.3 rule 12). Tier 2 changes plan construction, the What-if UI, run-set pairing and the diagnosis comparison; it changes **no sim behaviour**, loosens no §13 line or §12 tolerance, and leaves every P1–P6 log and every element-only variant (`5ac67b7`) unchanged.

| op | fields | effect |
|---|---|---|
| `modify` (room) | `kind: "room", id, set, unset?` | `set` ⊆ {`label, tag, capacity, access, is_circulation, bookable, unit, density_m2_per_person, ceiling_m2_per_person`}; never `polygon`, `level`, `id` (`E_VARIANT_EDIT`) |
| `move_edge` | `kind: "room", id, edge: int, offset_m: number` | edge `i` = vertices `i → i+1` of the stated polygon; both ends move by `offset_m` × the outward unit normal (positive grows the room). **Shared wall:** every room of the level with an edge collinear with edge `i` and overlapping it by > ε gets vertices inserted at edge `i`'s end points, and its overlapping part moves the same way (the neighbour gains or loses that strip; it keeps its id). Doors whose segment lies on edge `i` within ε translate with it |
| `carve` | `kind: "room", from: id, room: <§1.2 rooms entry, new id>` | the new room's polygon must lie inside `from` and share ≥ one boundary stretch > ε with it (against a wall); `from` becomes `from − room` and must be one simple polygon. An island (no shared boundary) needs a hole, which §1.2 polygons cannot hold → `E_VARIANT_CARVE` |
| `split` | `kind: "room", id, line: [[x1,y1],[x2,y2]], room: {id, tag?, label?, capacity?, …}` | the line must cross the polygon boundary exactly twice; the part left of the line direction becomes the new room (fields given, `tag` default = the parent's), the other keeps `id` |
| `merge` | `kind: "room", ids: [a, b]` | `a ∪ b` must be one simple polygon (they share an edge stretch > ε) → `a` keeps its id and fields; `b` and every door joining `a`–`b` are removed |
| `add` / `remove` / `modify` | `kind: "door"\|"target"\|"zone"\|"service_point", entity \| id, set?` | as the element ops, on that array. A door `modify` may set `segment` (widen / move along its wall), `swing`, `leaf_into_path`, `access_controlled`; (owner 2026-10-22, D1–D10, step 1) also the threshold `kind` and its kind-only fields (a door turned into an opening, a wall piece glazed), with `unset` for fields the new kind forbids |
| `add` / `remove` / `modify` (owner 2026-10-22, D1–D10, step 1) | `kind: "count_line", entity \| id, set?` (`segment`, `name`) | on `count_lines[]` (created when absent). `walkHash` leaves `count_lines` out, so a list of count-line edits only is `sim_tier` 1: the walks are identical, and the UI recounts by a headless re-run of the stored seeds, labelled "counted by re-run" |
| `regenerate_targets` | `kind: "room", id, capacity?: int` | removes the room's stated targets (and sets `capacity` if given), so §1.2 auto-generation fills the room at load |

**Apply order and derived rules** (owner 2026-10-22, tier 2; in `applyEditsStated`, after all edits, on the stated file):
1. A room whose polygon changed loses its stated `area_m2` (re-derived at load). Its stated `capacity` and `density_m2_per_person` are kept as stated, so §8 recomputes its population from the new area (**A**: on ARCH540, where density = area ÷ drawn desks, carving ΔA from an open-plan room removes ⌊ΔA ÷ density⌋ people; the template's "costs N desks" line uses this same rule).
2. A door lying on an edge of a changed room loses its stated `rooms` (re-derived, §1.3 rule 6); a door whose `segment` changed loses its stated `width_m`.
3. A stated target is **dropped** when no room contains it, or when the room containing it has a different `tag` from the room that contained it in the base (desks inside a carved meeting room are dropped; desks in the other half of a split open plan stay). Its stated `room` is unset. Dropped ids are listed in `W_VARIANT_TARGET_DROPPED`.
4. A zone whose centroid changes room is dropped the same way (`W_VARIANT_ZONE_DROPPED`).
5. Then `loadPlan`; its errors and warnings pass through.

The two `W_VARIANT_*_DROPPED` lists are returned **beside** the plan (in `classifyVariant(...).reasons` and the What-if's apply result), **never in `plan.warnings`**: a fresh `loadPlan` of the exported bytes cannot know what was dropped, and `plan.hash` covers `warnings`. Geometry notes: polygons are counter-clockwise as stated (§1.1; the loader keeps them as stated), so "outward normal" and edge indices are those of the stated file; vertices are inserted only where not already a vertex within ε.

**Validation** (owner 2026-10-22, tier 2; codes reuse `E_VARIANT_BASE / ID / EDIT`, `E_DUPLICATE_ID`, `E_LEVEL` and the loader's codes; new codes): `E_VARIANT_STATED` plan edit without a matching stated base · `E_VARIANT_GEOMETRY` an edited polygon not simple / < 3 vertices · `E_VARIANT_OVERLAP` two rooms of a level, at least one changed, overlap by > ε² · `E_VARIANT_CARVE` · `E_VARIANT_SPLIT` · `E_VARIANT_MERGE` · `E_VARIANT_DOOR` a door no longer within ε of a boundary joining two rooms (or a room and outside on the ground level; owner 2026-10-22, D1–D10, step 1: any threshold, per §1.3 rule 6 as generalised) · `E_VARIANT_UNREACHABLE` a new or changed room with targets, or any room reachable in the base, not reachable on the room graph from an entrance or vertical link · `E_VARIANT_REF` a dropped or removed target, zone or room that a service point, zone, entrance or scripted actor refers to.

**Walk projection.** `walkHash(plan)` = SHA-256 of the canonical JSON of the loaded plan with `obstacles[]` replaced by the **blocking** entries only, in file order, each reduced to `{level, polygon|segment}`, and `warnings` left out (owner 2026-10-22, D1–D10, step 1: and `count_lines` left out; a plan without the key projects as before) (owner 2026-10-20, elements; clarification: the projection is blocking element footprints plus the rest of the loaded geometry — rooms, walls, doors, links as loaded — never `plan.warnings`, so a passable element's `W_PASSABLE_LOW` does not change it). Everything the sim reads from elements is in it (§7, §8); file order is kept on purpose (conservative).

**Tier** (computed on the applied plan, so add-then-remove, modify and move need no special cases):
- `sim_tier` 0 if `plan.hash` equal; 1 ("sight only") if `walkHash` equal; else 2 ("movement").
- `tier` = 3 if any entry's resolved `use`/`capacity` differs between base and variant or a `use ≠ "none"` entry is added, removed or moved; else `sim_tier`. v1 handles tier 3 as its `sim_tier` with the note "use not simulated yet (Layer 1)".
- `reasons` names each changed id and field.
- Plan edits (owner 2026-10-22, tier 2): unchanged rule. Every plan edit changes the walk projection (rooms, doors, targets are in it), so it is `sim_tier` 2, including a label-only rename (conservative, kept on purpose: it is the neutral fixture); except `count_line` edits, which `walkHash` leaves out (`sim_tier` 1; owner 2026-10-22, D1–D10, step 1). `reasons` name `<array>/<id>.<field>` (`rooms/cafe.polygon`, `doors/d7.segment`, `targets/*` as added / dropped counts).

**Tier 1 — re-gaze on the recorded walks.** Premise (gated): a tier-1 variant's run is byte-identical to the base run, so gaze from the base's samples is exact, not an approximation. **Sample store** (`gazeStore.ts`): header `{store_version: "1.0", run_id, plan_hash, walk_hash, config_hash, seed, build_hash, sample_s, roles: string[], levels: string[]}` (`roles` maps the role index; `levels` maps the stored level index to the `GazeSample.level` id (owner 2026-10-20, elements; clarification)); per sample tick, the list `gazeSamples(sim)` returned, in its order, every field it returns, **at full precision** (Float64 for x, y, heading_rad, lead_xy, remaining_m, and `speed_mps` (owner 2026-10-20, elements; clarification); uint for id, level index, state, role index; a "no lead" flag) — not from the Float32 frames; hold-encoded: an actor's record is written only when any field differs bitwise from its previous record (seated actors repeat for hours); plus the `door_crossing` and elevator `queue` records the pass consumes. `decode` returns exactly the per-tick lists. Kept in UI memory for the quick-look seed and the run-set seeds of the open plan, capped by the UI constant `WHATIF_STORE_MB` = 256 per open plan (`ui/src/whatif/*`, **A**; oldest seed dropped first; not in the `gaze` block, so `gaze_hash` is unaffected). The what-if tool turns `gaze.enabled` on for the base plan's quick look and run set (as the gaze view does), so a store exists; a seed whose store was dropped is re-run headless with the variant plan (identical walks by the gate) and labelled "re-gaze by re-run". Not persisted in v1 (**A**). Determinism: same base store + same variant (`variant_hash`) + same `gaze` block ⇒ byte-identical `encodeGaze`; the base run's log, run record and store are never modified. `GazeOutput` is unchanged (`gaze_version` "1.0"; `run.plan_hash` = the applied variant plan's hash); the variant identity rides in the `regaze` reply wrapper (§3).

**Tier 2 — re-run.** The applied plan is a plan: 1-seed quick look ("no ± yet"), then the 5-seed run set, as for any plan (decisions.md row "Geometry answers on plan load; 1-seed quick look"); its run set is keyed by its own `plan.hash`, so `runset.refuses_mismatched_build_hash` already keeps it apart from the base.

**Tier 2 — run semantics** (owner 2026-10-22, tier 2). A tier-2 variant is a plan: 1-seed quick look on the base's quick-look seed ("no ± yet"), then the run set on **exactly the base run set's seed list**. Seed *s* of the variant pairs with seed *s* of the base (common random numbers: the same stream seeds, §5). Pairing level, reported on the comparison and computed with `populationHash` per seed:
- **same people** — hashes equal. Holds when no anchor room's population or target list, no entrance, no reception counter and no profile changes (e.g. a café grown into a corridor, a second coffee point carved from a non-anchor room, a door widened).
- **same headcount** — hashes differ but `anchors` (room ids, order, P) equals the base's, e.g. a target list changed: occupant ranks, presence intervals, entrances and arrivals are identical; desks (`deskAssignment`, §8) and every `generator` draw after it (visitor hosts and waits, staff) differ.
- **re-drawn** — `anchors` differs (a carve from open plan changes P): the `generator` stream diverges at the first changed room; seeds are still matched, so the paired Δ is valid but its variance is not reduced.

Actor ids are not mapped across sides; every comparison is per metric, per room or per card, never per person. **Paired difference.** For each scalar (summary metric, scorecard row, card number): Δ̄ = mean over seeds on both sides of (variant − base), CI half-width = t₀.₉₇₅,N−1 × s_Δ ÷ √N; a seed present on one side only is left out and named; N = 1 shows the sign only. **Cache keys.** The variant's runs live in the run set keyed by the applied plan's `plan.hash` (+ `config.hash`, `build_hash`), so two edit lists that produce the same applied plan share runs; the variant record (IndexedDB, keyed by `variant_hash`) stores `base_plan_hash`, the edits and an unhashed `origin?: {problem_id, template, params}`. `variant_hash` is unchanged: canonical JSON of `{base_plan_hash, edits}`; templates are expanded before hashing; their parameters are not hashed.

**Compare.** Variant vs base in the existing A/B view (base = A), same scenario, G and E on one shared numeric scale (§11.1). Tier 1 pairs the same seeds' walks, so A − B is the element's effect alone with no seed noise; the UI may show a Δ map (diverging scale) for tier 1 only. Movement metrics of a tier-1 pair are shown "unchanged (same walks)". Confidence chips as §11.1, plus `geometry` on the element properties the user set.

**UI contract** (`ui/src/whatif/*`). Palette of element presets — a UI table of property values, generic across office / residential / mixed-use (wall, half wall 1.1 m, glazed partition, frosted partition with band 0.9–1.8 m, screen 1.5 m, column, couch / sofa 0.8 m, bench, kitchen island 0.9 m, counter, shelving 1.8 m, planter 1.2 m, social / gathering table), all **A**, `name`/`category` filled from the preset. Draw a polygon or a segment on the plan, select and move / rotate / delete; property panel = the §1.2 fields (use options shown, marked "Layer 1, not simulated yet"). Tier badge on every change: tier 0 "same as base", 1 "sight only — instant re-gaze", 2 "re-run needed", 3 adds "use not simulated yet". Variants saved in IndexedDB keyed by `variant_hash`, named freely, exported / imported as `*.variant.json`, and exportable as the applied `plan.json`.

**Compare on the diagnosis** (owner 2026-10-22, tier 2). The variant's diagnosis is re-derived from its own runs (`diagnose`, as for any plan). "Test this →" shows each **base** card with base → variant numbers and a status, matched by `Problem.id` (ids embed room ids, kept by every op except `merge` / `split`; a card whose room was merged or split is matched to the room that kept the id, else shown "room replaced"):
- geometry cards (`seeds` = exact): **gone** (no card with that id), **smaller** / **larger** (score differs by ≥ 1 person-minute a day), else **unchanged**;
- simulated cards: **gone**; **smaller** / **larger** when the paired CI of the card's score (person-s a day) excludes 0; else **within noise**; quick look (N = 1): "1 seed — direction only";
- a variant card with no base id: **new** (a cost of the move, listed after the base cards).
The A/B view (base = A) stays as built.

**Preloaded moves** (owner 2026-10-22, tier 2; templates, `ui/src/whatif/templates.ts`). `MoveAction` becomes `{kind: "element", …}` (as built) · `{kind: "plan-edit", template, params}` · `{kind: "new-plan", note: "needs a new plan option (not a what-if)"}`. A template is a pure function `(stated plan, params) → Edit[]`; the user adjusts the parameters in the What-if before running; the expanded list is what is hashed and run. Defaults are **A**.

| diagnosis move (derive.ts) | template | parameters (default) | expands to |
|---|---|---|---|
| Grow the café to about N seats | `grow-room` | room; N = ⌈peak⌉; edge = the room edge shared longest with a non-circulation room (ties: lower index) | `move_edge` with offset = (N − seats) × drawn m² per seat ÷ edge length, then `modify capacity N` + `regenerate_targets` when the room's targets are stated |
| Enlarge the room (rooms over places) | `grow-room` | room; N = ⌈peak⌉ | as above |
| Turn part of a zone into 4–6 seat meeting rooms | `add-room` | tag `meeting`; 3.0 × 3.6 m; capacity 6; count 1 (user may add more) | `remove` of elements whose footprint intersects the new room, `carve` from the open-plan room under the pin against its nearest wall, `add door` 0.9 m centred on the new room's edge facing the parent |
| Add a WC near … | `add-room` | tag `wc`; 1.8 × 2.2 m; capacity 1 | as above |
| Add a second coffee point near … | `add-room` | tag `cafe-kitchen`; 2.4 × 3.0 m; capacity 4 | as above |
| Split the largest meeting room and move half toward … | `add-room` + `modify` | meeting room of ⌈capacity ÷ 2⌉ toward the side; the largest keeps ⌊capacity ÷ 2⌋ | `carve` + door + `modify capacity` |
| Keep a clear 1.5–1.8 m walkway past the counter / through the room | `clear-walkway` | width 1.6 m; from the room's busiest door to its counter (or across the room's long axis) along the base route | `remove` of every blocking element and stated target whose footprint / point lies within width ÷ 2 of that route |
| Widen the door / add a second opening | `widen-door`, `add-door` | +0.3 m; second opening 1.0 m on the same wall, ≥ 1.0 m from the first | door `modify segment` / door `add` |
| Add 2–3 touch-down places next to each room | `add-places` | 3 shared `seat` targets per room, in the adjacent non-circulation room, 0.8 m from the shared wall | target `add` × 3 |
| Merge two of the small rooms into one | `merge-rooms` | the two adjacent over-capacity rooms with the smallest combined area | `merge` + `modify capacity` = the sum |
| Add a second service point | `add-service-point` | a counter target 1.2 m along the counter from the existing one | target `add` + service_point `add` (servers 1, same service time) |
| Add an exit stair · move the core · make the plate shallower · widen or add a stair · add a corridor in front of the rooms | — | — | `new-plan` |

**Generic placement rules** (owner 2026-10-22, D1–D10, step 3, D9; they replace the four paused templates).

**`MoveAction` is settled as exactly four forms:** `element`, `plan-edit {template, params}`, `new-plan`, and `suggest-layouts {space}`. **`Move.manual` is retired.** Every move that was `manual` now maps to a rule below or to `new-plan`.

Each rule is a pure function `(stated, params, ctx?) → Edit[]` built from existing ops. Sizes are **A** and are decided at the P6 review. `ctx.edgeTraffic?: number[]` is optional: for each room edge, the count of base quick-look frame chords passing within 2 m on the non-room side. The UI supplies it; without it, each rule uses its geometry fallback.

| rule (was) | parameters (default) | placement |
|---|---|---|
| **add-opening** (add-door) | room R. Kind from the library space record: a door 0.9 m for `enclosed` programmes (wc, meeting, cellular, unit, parcel-room, laundry, garbage-room, bike-room, storage), else an opening 1.2 m | **Edge**: the edge of R with the largest `edgeTraffic`; else the edge with the longest stretch shared with a circulation room (ties: lower index). **Centre**: the mean crossing point of those chords projected onto the stretch, else the stretch midpoint. **Clamp**: the threshold ends stay ≥ 0.5 m from the stretch ends and ≥ 1.0 m from any existing threshold on that wall. If it cannot fit: no edit, `W_PLACEMENT` |
| **add-places** | room R; N from the library (default 3) | **Host**: the non-circulation room that is joined to R by a passable threshold and admits the same groups as R, with the longest shared boundary (ties: lower id); if there is none, R itself. **Points**: a 0.8 m square grid with rows parallel to the shared edge, the first row 0.8 m from it; inside the host inset 0.6 m; ≥ 0.8 m from blocking elements and existing targets. **Order**: distance to the shared edge, then distance along the edge from the stretch midpoint, then x, then y. The first N become shared `seat` targets; fewer than N gives `W_TARGETS` |
| **split-space** (split-largest-meeting) | room R, capacity c | **Frame**: the §11.4.3 minimum-area rectangle. **Line**: perpendicular to the frame's long axis, placed where the part toward the users' centroid has area fraction ⌈c/2⌉ ÷ c (bisection to 1e-9 m). Users' centroid = the trip-rate-weighted centroid of the anchor targets whose population uses R's programme, else of all anchor targets on the level. **Result**: the new part gets id `<R>-b`, R's tag and capacity ⌈c/2⌉; R keeps ⌊c/2⌋. Then add-opening on the new part (geometry fallback), or onto R if the new part has no circulation edge |
| **grow-room, unstated targets** | room R, N | `move_edge` on the edge shared longest with a non-circulation room (ties: lower index). Offset = (N − places) × (area ÷ places) ÷ edge length. Targets re-derive by §1.2 at load. Stated targets keep the `regenerate_targets` path |
| **add-amenity(X)** (generalises `add-room`) | programme X; size and capacity from library entry X. Office: `ADD_ROOM` verbatim. Residential (**A**): parcel-room 3.0 × 4.0 m cap 2 · laundry 3.0 × 4.0 cap 2 · garbage-room 2.4 × 3.0 cap 1 · bike-room 3.0 × 6.0 cap 2 · amenity 6.0 × 8.0 cap 20 | Office: as today. Residential: carve from the `storage`, `other` or `amenity` room on the level nearest the users' centroid, against its nearest wall; if there is none, `new-plan` |

**UI contract, plan edits** (owner 2026-10-22, tier 2; `ui/src/whatif/*`). A **Plan** tool group beside the element palette: select a room → edge handles (drag along the normal, snap 0.05 m; live Δ area, Δ seats / desks and Δ population by derived rule 1 above); **Add room** (draw a rectangle against a wall → `carve`; tag dropdown of §1.4 tags, label, capacity); **Split** (draw a line); **Merge** (pick two); **Door** (click a shared wall → 0.9 m door; drag its ends to widen; delete); **Programme** panel (tag, label, capacity, bookable, access); **Places** (add / remove target points, regenerate). Errors (`E_VARIANT_*`, loader) shown inline on the offending entity; Run is disabled while any error stands. Tier badge 2 "re-run needed" with the pairing level once known. Each tier-2 run is a job in the Jobs panel: "What-if ‹name›: quick look (1 seed)", then "run set (N seeds)", with progress from `progress` messages and ETA = remaining sim-s ÷ (measured sim-s per wall-s), the run-set ETA = remaining seeds × the quick look's wall time. The diagnosis page shows the variant's statuses on the cards (above), the base outline dashed under the edited plan, and "Export applied plan.json" (the `applyEditsStated` bytes).

**Suggested layouts as variants** (owner 2026-10-22, suggest layouts; §11.4):
- **No new edit op.** A layout candidate's `edits` use only existing ops: element `add` (and `remove` with `replace_drawn`), target `add` / `remove` / `modify`, service_point `modify` (`queue_zone` unset only, so its default strip follows the moved counter). `variant_hash` and every existing hash rule apply unchanged.
- **Target `modify` may set `point` and `heading_deg`** (clarification of "as the element ops" above). The café and reception kits move an existing counter target this way, because remove + add would raise `E_VARIANT_REF` on its service point.
- **Tier.** Every candidate is `sim_tier` 2. Generated furniture elements carry `use` (`seat` with `capacity`, `counter`, `gathering`), so by the tier rule above a candidate is `tier` 3 iff it adds an element with `use ≠ "none"` (café, meeting, lounge and reception kits; badge "re-run needed · use not simulated yet (Layer 1)"), else `tier` 2 (benching and desk-room kits, desks only). Behaviour comes from the generated **targets**; elements block walk and sight (§7, §11.1).
- **`MoveAction`** gains `{ kind: "suggest-layouts", space: SpaceRef }`: shown on any card whose `rooms[]` include a room flagged "layout not drawn" (§11.4.1), and on the room's context menu in the Plan tools. It opens the Suggest panel; it is not an edit list. This is a fourth form beside the three above and beside the `Move.manual` interim (decisions.md row "Tier-2 build `2d85125` recorded"); the step-3 spec settles all four together. (owner 2026-10-22, D1–D10, step 3) Settled: four forms; `Move.manual` retired (§11.2 "Generic placement rules").
- **Variant record `origin`** (unhashed, as above) gains `{ suggest: { space, candidate_id, kit, rank, record_hash } }`.

### 11.3 Own plans: import, thresholds on screen, Rhino analyzer (owner 2026-10-22, D1–D10, step 1; R14 part 1)

**Plan format document.** `docs/plan-format.md` (written by the builder) is the user guide to contract 1: every field of §1.2 with type, unit, req / opt and default; a minimal valid plan; one example per threshold kind, a two-grade level and a count line; and the error-code table (every loader code with a one-line fix). §1 is normative; the document may not add or contradict a rule.

**Import entry** (`ui/src/import/*`). "Open plan…" beside the plan picker: a file input (`.json`). The text is parsed (failure → `E_JSON` with line and column; a UI code, not a loader code), then `loadPlan`. On any error: the list `code · <array>/<id>.<field> · message` is shown, and the open plan does not change. On success, with warnings shown and not blocking, the plan opens as any plan: `rawPlan` = the parsed file (§1.3 rule 12), geometry answers and the 1-seed quick look (decisions.md row "Geometry answers on plan load"), What-if and diagnosis. Imported plans are kept in IndexedDB keyed by `plan.hash` (**A**). "Export plan.json" writes the stated file as canonical JSON (§2.6); reloading it gives the same `plan.hash`.

**On screen.** 2D: door as today; opening as a gap with a dashed line; glazed as a thin double line; half as a dotted line with its height; steps and ramp hatched with an arrow up; count lines as labelled lines with p/min. 3D: half walls to `height_m`, glazed translucent, openings empty. Card and chart wording uses the kind's noun (door, opening, steps, ramp; "line" for a drawn line), so an all-door plan reads as before.

**Rhino analyzer** (`tools/rhino/plan_analyzer.py` + pure-Python `tools/rhino/thresholds.py`, standard library only, no `rhinoscriptsyntax`, so it is testable outside Rhino). Layers per level, beside the existing ones: `Openings`, `Glazed`, `HalfWalls` (object user text `height_m`), `Steps`, `Ramps` (user text `rise_m`, optional `length_m`), `Walls` (wall centre lines or faces), `CountLines`; a level whose layer has user text `grade=true` gets `grade: true` (the `GROUND` set keeps giving `"ground"`). Output: Doors layer → entries with **no** `kind` (as today); each other layer → its kind. **Opening inference**: when the level has a `Walls` layer, every maximal stretch of boundary shared by two room curves that lies within ε of no wall curve and no threshold line, and is longer than 0.3 m (**A**), is emitted as `kind: "opening"`. With no `Walls` layer nothing is inferred, so existing drawings export as before. Entrance lines on a level with `grade=true` become street entrances there, so `exit` defaults true.

### 11.4 Layout generator and suggest layouts (owner 2026-10-22, suggest layouts)

Owner, verbatim (2026-10-22, via orchestrator): "yes auto furnish sounds good but it will be based on sim simulation?" then "implement suggest layout using the simulation". Reading (orchestrator's proposal, pending the owner): the **baseline** furnish is rule-picked and never reads a run; **suggestions** are generated by the same rules and ranked by the simulation. Values are **A** unless marked; sizes and clearances are decided at the P6 review with the template defaults (§11.2).

#### 11.4.1 "Layout not drawn" flag
A room is **layout not drawn** when it has ≥ 1 target, every target in it is `auto_generated`, and no element in it has resolved `use ≠ "none"` (**A**; new). Diagnosis cards touching it add the line "places in ‹room› are a density lattice (layout not drawn)" and the `suggest-layouts` move (§11.2). Rooms with drawn targets are suggested only with `replace_drawn: true` (the user ticks "replace the drawn furniture"), which removes the room's stated targets and its `use ≠ "none"` elements; elements with `use: "none"` (columns, partitions, screens) are always kept as fixed obstacles. The flag keys on `auto_generated` and `use` only; `name` / `category` are never read (§1.2).

#### 11.4.2 Kits and clearances
All values **A**; no code width is cited until verified on the source (decisions.md row "Research done: residential / mixed-use numbers").

Clearances (`layout.clear`, one table in `src/layout/kits.ts`):
| name | value | rule |
|---|---|---|
| `aisle_secondary_m` | 1.0 | between desk rows, behind chairs, between tables |
| `aisle_primary_m` | 1.2 | the room's through-route: from each passable threshold of the room to the far end of the arrangement |
| `turning_m` | 1.5 | a 1.5 × 1.5 m clear square at every passable threshold (room side) and at every dead end of a primary aisle |
| `egress_clear_m` | 1.1 | every place reaches a passable threshold of the room through a connected union of aisle and keep-clear rectangles each ≥ 1.1 m wide; the place's chair zone is excluded |
| door keep-clear | width + 0.3 m each side × 1.5 m deep, plus the leaf sector (radius = width) on each side the door swings into | `kind "door"`; other passable kinds: the rectangle only |
| counter front | 1.5 m deep × counter length | where a counter target / service point exists |
| window band | 1.0 m from any glazed threshold to `outside`: no element with `height_m` > 1.1 m | glazed thresholds are the only windows the model has |
| fixed obstacles | blocking footprints / segments kept by 11.4.1, + 0.0 m | — |

Kits (office now; geometry in m; every place is a target with `type`, `assignment`, `heading_deg`):
| tag | kit | elements (`use`) | targets |
|---|---|---|---|
| open-plan | `bench-double`, options 1.6 / 1.4 m pitch | desk 1.6 (1.4) × 0.8, h 0.75, back-to-back pairs (`none`); optional 1.1 m screen at bench ends (capped by the window band) | `desk`, `assigned`, heading to the desk |
| open-plan | `bench-single`, 1.6 m pitch, facing the window band when one exists | as above, single rows | as above |
| cellular | `desk-room` | one desk 1.6 × 0.8 per place along the wall farthest from the door (`none`) | `desk`, `assigned` |
| meeting | `table` | table L = ⌈n/2⌉ × 0.7 + 0.3, W 1.0 (`gathering`); chair zone 0.7 | n `seat`, `shared`, facing the table axis; n = room capacity |
| cafe-kitchen | `counter-tables` | counter 0.6 deep on the anchor wall (`counter`); tables 0.8 × 0.8 with 2 / 4 chairs (`seat`, capacity) | `seat`, `shared`; an existing counter target is **moved** onto the counter (its service point follows); none is added if the base has none |
| amenity (lounge) | `sofa-group` | sofa 2.0 × 0.9 + 2 armchairs 0.8 × 0.8 + low table (`seat` / `gathering`) | `seat`, `shared` |
| reception | `reception-counter` | counter 2.0 × 0.8 facing the main threshold, 1.5 m front clear (`counter`) | the existing counter target moved |

Residential (`unit` kitchen island / sofa / bed) and retail / food kits are **defined as the library grows** (steps 3 and 4). Unit kits wait for D6 (in-suite activity later); until then a unit kit would change sight only. From step 2 the kits live in the library entries (§11.5, field `kits`) with the same values.

(owner 2026-10-22, D1–D10, step 3; stage S3) **Residential kits and zones.**
- `SpaceRef {kind: "zone"}` is live. A programme zone is furnished inside its own polygon, and the room's other elements are fixed obstacles.
- The relevant set R (§11.4.5) keeps only neighbours whose groups intersect the space's groups.
- The exposure-sensitive set is read from the library `exposure` field.
- The baseline furnish stays rule-picked. Kits whose elements hold people (`use ≠ "none"`) stay tier 3, flagged until Layer 1 (owner 2026-10-24, decisions.md row "Owner answers 2026-10-24" (4)).
- Unit kits wait for D6.
- All values below are **A**.

| tag | kit | elements (`use`) | targets |
|---|---|---|---|
| parcel-room | `parcel-shelves` | shelving 0.45 deep, h 1.8, along the walls away from the door (`none`) | `equipment`, shared, 0.8 m in front of each 1.2 m shelf run |
| laundry | `laundry-bank` | washer / dryer pairs 0.7 × 0.7, h 0.9 (stacked h 1.8, capped by the window band), on the anchor wall; folding table 1.8 × 0.75 (`none`) | `equipment`, one per pair, 0.8 m in front |
| garbage-room | `bins` | carts 0.8 × 1.0, one per stream (3), with a 1.5 m pull-out clear (`none`) | `equipment`, one per stream |
| bike-room | `bike-racks` | vertical racks at 0.6 m pitch, 1.2 m deep, with a 1.5 m aisle (`none`) | `equipment`, one per 4 racks |
| amenity (gym) | `gym-floor` | machines 2.0 × 0.9 in rows, 1.0 m apart (`none`) | `equipment`, one per machine |
| amenity (lounge) | `sofa-group` | moves from the office entry to the residential entry; values and order unchanged | as above |

#### 11.4.3 Generation (deterministic enumeration, no random draw)
1. Frame: the room's minimum-area bounding rectangle (ties: the edge with the lower index). **Main threshold** = the room's widest passable threshold (ties: lower id).
2. **Places required** `n_req` = the room's resolved `capacity` (stated or §1.2 default; meeting = seats). Every candidate of a space has the **same** place count `n = min(n_req, places_fit)`, `places_fit` = the largest count any variant fits; variants fitting fewer are dropped. So no candidate wins by having fewer desks (P is density-derived, §8, and "no desk" overflow is not a scored card). `n < n_req` is reported "fits n of n_req places".
3. Enumeration order (canonical): kit (table order) × orientation (`long` = rows parallel to the frame's long side, then `short`) × anchor edge (the edge farthest from the main threshold first, then the others by descending distance, ties lower index) × kit option. Packing: greedy rows from the anchor edge inward in the frame; an item is kept only when it lies fully inside the polygon and clear of every keep-clear and fixed obstacle; the aisle rectangles are laid as the rows are placed; the first `n` places in packing order are kept.
4. A variant is **valid** iff the §11.4.2 checks hold and `applyEditsStated` + `loadPlan` return no error. Invalid variants are dropped; duplicates by applied `plan.hash` collapse to the first.
5. Output: the first `max_candidates` valid variants (default **6**, **A**), candidate ids `lay-<space>-<k>`, new entity ids `lay-<space>-<k>-<n>`. **Candidate 0 is the canonical variant**; `furnishBaseline` returns its edits.
6. **Baseline furnish is an action, not a loader default.** "Furnish by rule" (per room, or "all layout-not-drawn rooms") applies the `furnishBaseline` edits to the stated file as a tier-2 variant labelled "furnished by rule (assumed)". The §1.2 lattice at load is unchanged, so `loader.targets_autogenerated_from_density` and every `plan.hash` / log pin hold. The baseline never reads a run.

#### 11.4.4 Suggest-layouts run
- Input: the base plan with its run set (base quick-look seed + base seed list, §11.2 tier-2 run semantics), one space, `opts`.
- **Screening**: every candidate, 1 seed = the base quick-look seed. **Final**: the top 3 by §11.4.5 (on the 1-seed scores) on exactly the base run set's seed list. Base runs are reused, never re-run; candidate runs are cached by applied `plan.hash` (+ `config.hash`, `build_hash`), so a repeated suggestion re-uses them.
- **Jobs**: "Suggest layouts ‹room›: screening (k × 1 seed)", then "final (3 × N seeds)", cancelable; ETA = remaining runs × the base quick look's measured wall time, shown before the start. On ARCH540 B (≈ 400 s per tier-2 quick look, decisions.md row "Tier-2 build `2d85125` recorded"), 6 candidates + 3 × 4 further seeds ≈ 18 runs ≈ 2 h. A cancelled job shows what finished, labelled "screened on 1 seed".
- Gaze is on for these runs (as for any §11.2 what-if), so E is available.

#### 11.4.5 Ranking (a pure function of the numbers)
- **Relevant set R** = the space ∪ the rooms one passable threshold away on the room graph (same level; plus the far side of a vertical-link stop in the space). A diagnosis problem is relevant iff any `rooms[].id` ∈ R, or its `pin` lies in a room of R, or any `desks[]` point lies in R. Variant-only ("new") relevant cards count.
- Per candidate c and seed s: `S(c,s)` = Σ relevant quantified scores [person-s a day]; `U(c)` = the count of relevant unquantified cards; code failure = any relevant `code: true` card.
- **Order**: (1) no code failure before code failure; (2) `round(mean_s S / 60)` ascending; (3) `U` ascending; (4) for exposure-sensitive spaces (open-plan, cellular, wc; residential unit from step 3), the mean over the space's targets of the §11.1 E "in view" passer share, rounded to 0.01, ascending; (5) candidate index ascending (canonical order). Confidence is shown, not ranked on (all candidates share the same model inputs).
- **Noise is shown and never reorders**: per card, the paired Δ (candidate − base) of `S` with the §11.2 paired 95 % CI; between rank 1 and rank 2, the paired CI of `S(1) − S(2)`; if it contains 0 the header says "Top two within noise: choose on design grounds". N = 1: "1 seed — direction only".

#### 11.4.6 Result UI and honesty
- Header label **"Simulation-ranked suggestion"**; never auto-applied; "Ignore" closes and changes nothing.
- Top 3 cards: a thumbnail of R from the applied plan (base outline dashed), the places count, the kit and variant in words ("double benches N–S, 1.6 m pitch"), Δ person-min a day ± CI vs base, **improved / worsened** = the §11.2 card statuses restricted to R (gone / smaller / larger / within noise / new), aisles and keep-clear drawn on hover.
- **Ranking basis** line: "people affected × time lost, problems in ‹room› and next-door rooms, N seeds; then exposure".
- **Depends on**: kit sizes and clearances (**A**), the diagnosis trip rates (`derive.ts` with each source / assumption flag; from step 2 the library Vals, §11.5), desk policy, preset, and "seat attraction and grouping not simulated yet (Layer 1)": until Layer 1 the ranking sees movement, crowding, queues and exposure only.
- **Robustness**: "not tested" by default; an optional job re-ranks the top 3 under the existing robustness perturbations (speed × 0.9 / 1.1, trips × 0.7 / 1.3) on the quick-look seed: "winner holds" / "winner depends on ‹assumption›".
- **"Use this layout"** creates a variant whose `edits` are exactly the candidate's, with `origin.suggest` set, opened in the What-if as an ordinary editable tier-2 variant.
- **Suggestion record** (IndexedDB, keyed by `record_hash` = SHA-256 of the canonical JSON (§2.6) of `{ suggest_version: "1.0", base_plan_hash, config_hash, build_hash, seeds, space, opts }`): the candidates (id, `variant_hash`, applied `plan_hash`, per-seed `S`, `U`, exposure), the ranked ids, the assumption list.

#### 11.4.7 Determinism
Same stated plan + space + opts ⇒ `generateLayouts` canonical-JSON bytes equal; the candidates of a space do not change when another room changes, unless R or the space's thresholds change. Same base run set + config + seeds + build ⇒ identical candidate runs (§5), identical scores and an identical ranking (`rankCandidates` is pure; ties end at the candidate index), so the suggestion record bytes are equal.

### 11.5 Programme library (owner 2026-10-22, D1–D10, step 2; R14 part 2)

**What step 2 is.** The programme library becomes the single home of programme values: who uses a space, what they do there, when, and how the tool judges it. The sim, `resolveConfig`, the loader, the diagnosis, thresholds, purpose labels, robustness variants and UI wording all read it. Office is entry 1, holding today's values exactly. Residential, retail / food, shared and service get **skeleton** records: today's values where the sim already uses them (unit, parcel-room, amenity, lobby, corridor, stair, retail, loading …), plus new records labelled **A** or with RM- / T- ids, which **nothing in the sim reads** (steps 3 and 4 use them). **Step 2 changes no byte of any current fixture's run**: not office, and not `residential-floor`, whose step-1 log pin (`thresholds.legacy_plans_unchanged`) stays until step 3.

**Where it lives.** `packages/sim-core/src/programmes/*`: pure data and types, with no I/O, no clock and no randomness, exported from `index.ts`. It is versioned by `library_version: "1.0"` and identified by `LIBRARY_HASH` (§2.6). Any change to a value is a code change. It is reviewed like spec text (a changed value with `read_by` ∋ `sim` changes logs, so it needs an owner decision as a §2.1 default does).

**Value and provenance.** Every number in the library is a `Val`. No bare number is allowed anywhere (gate `library.provenance_on_every_value`):
`Val = { v: number | [number, number] | number[], unit: string (req), prov: "sourced"|"derived"|"assumption" (req), ref?: string, read?: "v"|"s", note?: string }`.
- `sourced`: `ref` (req) is a brief id with page or table (`S20 Table 9.5 p. 122`, `T9`), or an `RM-n` id with `read: "v"`. A value read only in a search summary (`read: "s"`) is **never** `sourced` (decisions.md row "Research done: residential / mixed-use numbers"). It is `assumption` with the RM id kept in `ref`.
- `derived`: `ref` (req) states the derivation and its inputs (e.g. "RM-1 [v] 0.18–0.29 parcels/unit/day ÷ 1.2 per pickup (A)").
- `assumption`: `ref` is optional. This is the **A** of the spec.
- `read_by: ("sim"|"config"|"loader"|"diagnosis"|"ui"|"robustness")[]` (req on every record): who reads it today. `[]` = skeleton, read by nothing.
- `legacy: true` (opt, on records): the record holds a value that exists today (the 18 tag records, the 17 legacy patterns, today's profiles, the §2.1 programme values, the `THRESHOLDS` entries, the nine robustness variants, the diagnosis-only office rates). Only a `legacy` record may have `read_by` ∋ `sim`, `config` or `loader` in step 2 (`L_READ_BY`). So no new or [s] value can drive a run, and `library.office_unchanged` proves the legacy values are today's.

**Library.** `ProgrammeLibrary = { library_version: "1.0", sources: {id, cite, read?}[] (the S / T / RM ids used), entries: ProgrammeEntry[] (order office, residential, retail-food, shared, service; ids unique), presets: {office, residential, "mixed-use"} (§2.3), generic: { thresholds: {[key]: ThresholdRecord}, robustness: VariantRecord[] } }`.

**Programme entry.** `ProgrammeEntry = { id: "office"|"residential"|"retail-food"|"shared"|"service", name: string, status: "active"|"skeleton", who, what_where, when, who_may_enter, judge, decision_points? }`. Every record below carries `read_by`.

| part | fields (type · unit · req/opt · rule) |
|---|---|
| **who** | `populations: { id, role: "occupant"\|"visitor"\|"staff"\|"resident"\|"customer"\|"courier", from: "anchor"\|"street"\|"lane"\|"reception", anchor_tags: ProgrammeTag[], profile: §2.2 Profile with every number a Val, read_by }[]` (req). Office: today's occupant / visitor / staff profiles (S16 / **A**). Residential: today's resident profile. Customers, couriers, visitors: skeleton `read_by: []` |
| **what_where** | `spaces: SpaceRecord[]` (req): `{ tag: ProgrammeTag \| null, step2_tag: ProgrammeTag (req when tag is null; the tag the label resolves to in step 2), name, synonyms: {pattern: string (case-insensitive regex on the trimmed label), legacy_index?: integer}[], role: "anchor"\|"transient"\|"circulation", access: AccessClass, circulation: boolean, bookable: boolean, target_type: TargetType \| null, density_m2_per_person: Val (T9), ceiling_m2_per_person?: Val (T5 / A), schedule: "A"\|"B"\|"C"\|"G"\|"H", dwell_per_visit?: Val, exposure: "sensitive"\|"wanted"\|"neutral" (reserved: read by nothing until step 3), read_by }`. Each of the 18 §1.4 tags is owned by exactly one entry: office = open-plan, cellular, meeting, cafe-kitchen, print-aux, wc, reception · residential = unit, parcel-room, amenity · retail-food = retail · shared = lobby, elevator-lobby, corridor, stair, parkade-lobby, other · service = loading |
| **when** | `activities: { id, to: ProgrammeTag \| space name, per_day?: Val, per_unit_day?: Val, per_m2_h?: Val, timing: "constant-rate"\|"urge"\|"window"\|"meeting"\|"lunch"\|"visit", min_gap_s?: Val, params?: {[k]: Val}, read_by }[]`. Office: wc 2.8 / min_gap 3600 s · cafe-kitchen 3.8, urge (first_mean 3600 s, shape 3) · print-aux 1.5 / 300 s · lunch (p 0.9, start, duration, location 0.45 / 0.30 / 0.25) · meetings (S16) · visitor wait U(120, 300) s · hybrid / day multipliers · desk score, all §2.1 values with their §2.1 labels. Plus the diagnosis-only rates, `read_by: ["diagnosis"]`: `meeting_visits_per_day` 1 (**A**), `other_visits_per_day` 1 (**A**), `core_walks_base` 2 (arrive + leave, **D**). Residential: skeleton activities (below) |
| **who_may_enter** | `null` (req, reserved: D3 access groups, step 3). `validateLibrary` rejects any other value in step 2 (`L_RESERVED`). Admission stays the §1.4 `AccessClass` of the space record |
| **judge** | `nouns: {anchor, anchors, place, places, day}` (req; office "desk", "desks", "place", "places", "working day"; residential "unit", "units", "home", "homes", "day") · `questions: {id, text}[]` (office = `design/model.ts` QUESTIONS verbatim) · `benchmarks: {key, value: Val, applies_to: metric key, read_by}[]` (office: utilisation_peak 0.68 S15, copresence 0.30 S37 (withdrawn as a finding, as today), lift_wait_interval 0.6 S10 S11, cafe_seats 1.0; residential: lift_awt 42 s S12) · `moves: {id, problem_kind, text, template?: string, params?: {[k]: Val}, read_by}[]` (office = today's `derive.ts` move texts and `ADD_ROOM` meeting / wc / cafe-kitchen sizes verbatim; others `[]` until step 3, D9) · `egress_origins: TargetType[] \| "all"` (office `["desk"]`; residential `"all"`) · `purpose_label: {[purpose code]: string}` · `assumed: VariantRecord ids` |
| **decision_points** | **reserved, absent in step 2** (`L_RESERVED` if present). Decisions.md row "Owner direction 2026-10-22: rate-anchored AI choices" leaves room here for Layer 1. Each future record `{id: e.g. "lift-or-stair", "seat-choice", "lunch-location", "stop-and-talk", "route", rule: the spec rule that fills it today (§2.1 `vertical.stair_share`, §2.1 `lunch.location` …), rates: Val paths}`. Rates stay library Vals and are calibration targets. A decision point (rule today, model later) chooses **at** a moment and never sets a rate. Nothing reads or builds it in step 2 |

**Generic part.** `generic.thresholds` = today's `ui/src/app/design/thresholds.ts` `THRESHOLDS`: every key, `value` (as a Val), `unit`, `meaning` and `source` string verbatim (`plainSource` shows them to users). Per-programme benchmarks are referenced from the entries' `benchmarks`. `thresholds.ts` becomes a view that rebuilds `THRESHOLDS` deep-equal to today's. `liftInterval` reads the preset record's `elevator`. `generic.robustness` = one ordered list of `VariantRecord { id, assumption, label, applies_to: EntryId | "all", read_by }`, today's nine in today's order: trips ×0.7 / ×1.3 (office) · lunch out 0.15 / 0.35 (office) · radius 1.2 / 1.8 (all) · speed ×0.9 / ×1.1 (all) · desk-other (office). `ab/robustness.ts` takes the records whose `applies_to` is `"all"` or in `programmesOf(plan A) ∪ programmesOf(plan B)`, in list order. ARCH540 A / B therefore keep exactly the nine. `residential-floor` gets the four "all" variants (fixes U8). `variantConfig` is unchanged.

**`programmesOf(plan, config)`** = the entries owning an anchor tag of a room on `levels_in_run` (all levels when empty), in library order, ∪ the preset record's `entries`. An office plan gives `[office]`, `residential-floor` gives `[residential]`, mixed-use gives `[office, residential]`.

**Skeleton records (D8; values for steps 3–4, `read_by: []`, shown in a read-only library panel only).** Each value is copied with the class and read status of `research-residential-mixed-use.md` §1. Its rule: `sourced` only for [v] reads, [s] → `assumption` with the RM id in `ref`.
- residential activities (per unit per day unless stated): parcel pickup 0.20 (derived, RM-1 [v], RM-3 [v]) · mail check 0.5 (A, RM-6 [s]) · garbage 3 / week (derived, RM-7 [v] volume + A litres per trip) · shared laundry 1.5 sessions / week × 3 visits (derived, RM-8 [v], RM-9 [s]) · gym 0.12, dwell 45 min (derived, RM-5 [v] + A share) · amenity lounge 0.05, dwell 60 min (A) · bike room 0.25, dwell 90 s (A, RM-11 [s], RM-12 [s]) · social visitors 0.08, dwell 2 h (A, RM-13 [s]) · service visitors 0.05 (A) · food couriers 0.08, dwell 3 min (A) · parcel couriers 0.12 visits (derived, RM-3 [v]), dwell 5 min (A), time of day blend 60 / 30 / 10 % (A; RM-1 vs RM-3 conflict, both extremes in `assumed`) · parcel-room dwell 60 s (A). Today's `dwell_per_visit` parcel-room 120 s and amenity 45 min stay in the active space records unchanged. Step 3 decides between them and these.
- residential spaces (skeleton, `step2_tag` "other"): laundry, garbage / recycling, bike room, storage / lockers, mail room (today "mail room" → parcel-room stays as the active synonym).
- retail-food: shop occupancy NECB 30 m²/p × C × k 0.5 (T9 + A) · shop dwell 10 min (A) · grocery dwell 23.6 min (A, RM-14 [s]) · café takeaway share 0.65 (derived, RM-15 [v], RM-16 [s]) · café dwell takeaway 4 min / dine-in 25 min (A / derived) · café peak arrivals 0.3 /m²/h (derived, T9 + A k) · café staff 3 (A, RM-19 [s]) · shop staff 1 per 75 m² (A) · group size mean 2.4 (A, RM-18 [s]). Space "public café" (`step2_tag` "other").
- shared: lobby / lift peaks keep S12. CIBSE 5–7 % / 5 min (A, RM-23 [s]). Residential daily lift profile (A, RM-24 [s]).
- service: deliveries per shop 1.5 / day (A, RM-20 [s]) · per restaurant 1 / day (A, RM-21 [s]) · garbage collection weekly / bi-weekly (sourced convention, RM-7 [v]) · Vancouver collection hours (A, RM-22 [s]) · staging 15 min (A) · move-in / out 0.5 / unit / year (A). Space "staff / management office" (`step2_tag` "other").

**Synonyms and collisions.** Each space record lists its patterns. The **legacy list** consists of the active patterns carrying `legacy_index`, in that order. It reproduces `PRESET_SYNONYMS` exactly: the same 17 pattern strings, tags and order. No legacy pattern is edited in step 2. The numbered-suffix allowance (`[ -]?\d+[A-Z]?`, "Retail 1", "CRU-2") applies only to skeleton patterns until steps 3–4 activate them (**A**), so no current label changes meaning. **Senses**: the entries whose patterns match a label, each giving its step-2 tag. A **collision** is ≥ 2 senses (active or skeleton) for one label. Resolver `resolveLabel`, in order:
1. **plan**: a plan-level `synonyms` match → that tag. No warning.
2. **single**: one sense → its tag. No warning.
3. **context**: count, on the room's level, rooms whose tag (stated, or from a non-colliding label) is an office anchor (open-plan, cellular) = O, or `unit` = R. If O > 0 and R = 0 → the office sense. If R > 0 and O = 0 → the first non-office sense in library entry order (residential, retail-food, shared, service).
4. **majority**: O > 0 and R > 0 → the side with more rooms. A tie goes to rule 5.
5. **legacy**: no anchors on the level, or a tie → the legacy sense = `matchLabel(label)`. This is today's answer, so a plan without context resolves exactly as before.

Rules 2–5 on a collision raise `W_SYNONYM_AMBIGUOUS {room, label, senses: [{entry, tag, step2_tag}], chosen, rule}`, in `labelReport` only (§1.3 rule 14). The UI lists them on plan load and import: "‹label› read as ‹space› (‹rule›); other meaning: ‹…›". It offers the senses once per label per plan. The pick is written as a plan-level entry `"^‹escaped label›$": tag`, after which rule 1 applies and the warning is gone. The step-2 senses of the three named labels are:

| label | office sense | other senses (step-2 tag) | office context | residential context | no anchors on the level |
|---|---|---|---|---|---|
| Lounge | cafe-kitchen | residential amenity (amenity) | cafe-kitchen | amenity | cafe-kitchen (legacy) |
| Office | open-plan | service staff / management office (other) | open-plan | other | open-plan (legacy) |
| Café | cafe-kitchen | retail-food public café (other) | cafe-kitchen | other | cafe-kitchen (legacy) |

None of the current fixtures changes. `office-floor` "Café" sits on L00, which has no anchors, so it resolves by rule 5 (legacy). `office-floor-cafe-moved` "Café" sits on L01 beside Workstations and Private Office, so it resolves by rule 3 (office context). Both give cafe-kitchen, with the warning beside the plan. `planEdits.ts` and `ui/src/whatif/templates.ts` keep `matchLabel` (legacy sense) for their dropped-target `tagOf`. The applied file is then loaded by `loadPlan` with `resolveLabel`. They differ only for a colliding label on a residential-context level, which no fixture has. Step 3 aligns them (**A**). ARCH540 labels have stated tags. `residential-floor` has no colliding label. On a residential level the "Lounge", "Office" and "Café" rows remove the office trips and office workers of audit M1 / #1. That change is on purpose and touches no fixture.

**Diagnosis, thresholds, wording.** `diagnosis/derive.ts` `tripRate(config, kind, lib = LIBRARY)`: for a rate the sim reads (`intermediate.per_day`, `lunch`), the **resolved run config** value. That is what the run did, and it equals the library value unless overridden. Its provenance text comes from the library Val, and "run config" is shown when the value was overridden. For every other rate (`meeting_visits_per_day`, `other_visits_per_day`, `core_walks_base`) it uses the library value of the plan's programme (`programmesOf`; office on ARCH540). `MEETING_VISITS_PER_DAY`, `OTHER_VISITS_PER_DAY` and the literal `2` leave `derive.ts`. Card wording uses the entry's `nouns`, `questions`, `purpose_label` and `moves`. `anchorNoun` keeps its rule (units only when every anchor is a unit, else desks), now read from `nouns`. A plan with anchors of two entries reads "desks and units" (**A**). The office strings are verbatim, so ARCH540 and `office-floor` cards are byte-equal (gate). `Glossary.tsx` "per working day" reads `nouns.day`.

**Step-3 library changes** (owner 2026-10-22, D1–D10, step 3).
- **Residential entry** `status: "active"`. Its activities, its visitor and courier populations, its new spaces, `who_may_enter`, `moves`, `questions` and `problems` gain `read_by` ∋ `sim` / `config` / `diagnosis`.
- **`L_READ_BY` restated.** A record may be read by `sim`, `config` or `loader` iff it is `legacy: true` or its entry is `active`. An active record may hold `assumption` values, shown as **A**. A `read "s"` value stays `assumption` and never appears as a literal or a tolerance in a gate.
- **`who_may_enter`** is no longer reserved: `{ extra_groups: {[tag]: AccessGroup[]}, population_groups: {[population id]: AccessGroup[]} }` (§1.4). `decision_points` stays reserved.
- **Tags**: 22 (the 18 of step 2 + `laundry`, `garbage-room`, `bike-room`, `storage`, all owned by the residential entry). Space records gain `place_m2`, `enclosed` and, for the new tags, `groups`.
- **`generic.robustness`** gains six variants after today's nine, `applies_to "residential"`:
  - parcels × 0.6 / × 1.6 (pickups and couriers; 0.15 / 0.40 of 0.25 parcels);
  - courier timing day-heavy (RM-1: 09–18 90 %, 18–21 5 %, rest 5 %) / evening-heavy (RM-3: 42 % / 34 % / 24 %);
  - laundry 1.0 / 2.5 sessions per week.

  ARCH540 A / B still select exactly the nine.
- **`judge.problems: ProblemType[]`** per entry (§11.5.1). Office lists exactly today's kinds.

#### 11.5.1 Generic diagnosis problems and moves (owner 2026-10-22, D1–D10, step 3)

The ranking rule is unchanged: people affected × time lost, then confidence. Today's card `kind` values stay, and each maps to one problem type. A programme's cards come only from the types in its `judge.problems`, so no new card kind can appear on an office plan.

| problem type | today's kinds | measured (per population; `admits` applied; library rates) | residential reading | moves (library `moves`, worded per programme) |
|---|---|---|---|---|
| overfull | `cafe`, `rooms` | peak people vs places and the ceiling, any destination room or zone | amenity crowding; parcel room at 17–19 h | grow-room · add-places · add-amenity(X) near the users · suggest-layouts |
| far | `amenity`, `core` | walk time from each population's home places to the destinations it uses × trip rate | garbage, laundry (× 3 visits), bike, amenity, parcel: "‹room› is ‹m› from the lifts: ‹n› homes walk it about ‹k› times a week" | add-amenity(X) near … · new-plan |
| through-dwell | new `through-dwell` | frame chords of actors whose goal lies elsewhere crossing a destination room or zone | courier route through the lobby seating | element screen · add-opening · clear-walkway |
| exposed | new `exposed` | §11.1 E "in view" passer person-s at `sensitive` places; `wanted` places report the opposite sign, with no verdict | privacy of unit entries seen from lobby / corridor routes | screen / glazed or frosted element · add-opening |
| pinch | `held`, `queue` | held-in-crowd cells; `queue` at any threshold, counter or lift stop; line flow by population | lobby 17–19 h: residents + couriers + parcel pickups per hour | widen-door · add-opening · clear-walkway · add-service-point |
| egress | `egress` | §11 origins of the entry | unit entry doors, farthest points of shared rooms; "no exit on this level" | new-plan |
| vertical-wait | new `vertical-wait` | lift wait by population and hour vs the entry's benchmark (§7.1 banks) | AM down-peak 07–09 h and 17–19 h vs S12 25–42 s | new-plan |
| encounter | new `encounter` | encounter records per person-day by space | neighbour encounters in corridors, lobby, amenity: **descriptive, no verdict** (no residential benchmark) | none |

**Wording** comes from `nouns`, `purpose_label` and the move texts of `programmesOf(plan)`. Residential cards never say "desk", "desks" or "working day". Residential move texts are new library records (**A**). Office strings are verbatim.

### 11.6 Fidelity dial, progressive refinement and the confidence meter (owner 2026-10-23, fidelity dial)

Owner, verbatim (2026-10-23): "add confidence level in the tool. Speed <-> Accuracy. When the simulation gets longer - draft version of it - show it first with the low confidence later - update the result with the in-depth result with the higher confidence". Decision: "Yes: build the speed ↔ accuracy dial (Draft / Standard / Thorough) with progressive refinement and a confidence meter right after suggest layouts; spontaneity statistics with Layer 1, AI part in Layer 2, stress-test scenario earlier." Levels and knobs: §2.8; stage rule: §5.

**Progressive refinement.** Every simulated result (diagnosis cards, A/B scorecard rows, tier-2 what-if statuses, suggest-layouts ranks, gaze maps) is shown at stage 1 and updated **in place** at each later stage of the chosen level, with the stage named ("1 day", "3 days", "5 days", "10 days"). Geometry answers are exact and carry no stage. The CI is the existing formula at every stage: `t₀.₉₇₅,k−1 × s_k ÷ √k` for a run set, the §11.2 paired CI for a difference; k = 1 has no CI (NaN, as built) and shows the sign only.

**The CI is not required to narrow monotonically.** The sample sd s_k is re-estimated at each stage and can grow (three seeds that happen to agree give a small s₃; a fourth and fifth that differ raise s₅), so the half-width can widen between stages even though t and √k favour narrowing. The tool reports the formula's value honestly; a widening is shown as it is, never smoothed.

**Unstable flag.** Per result, the direction class at each reached stage: d_k = 0 when the mean (or paired Δ̄) is inside the materiality band or 0, else its sign. (Band: A/B rows use the existing `material()` band of `ab/scorecard.ts`, owner 2026-10-20 item 2 — 1 s or 5 %, shares 2 pp; diagnosis, what-if and suggest card scores use 1 person-minute a day, the §11.2 geometry-card band, **A**.) A result is **unstable** when two **consecutive reached stages** have d_j ≠ 0, d_k ≠ 0 and d_j ≠ d_k (the direction flipped). The flag is sticky for that run set and names the stages ("changed direction between 3 and 5 days"). For suggest layouts the flag is on the header when rank 1 changes between consecutive stages. Gaze has no verdicts (§11.1), so no unstable flag; its stage and seed count are shown.

**Decision-grade wording.** "Clearly better" / "clearly worse" (and on cards "clearly smaller / larger") is shown only when all hold: (1) the stage reached has k ≥ 5 (level ≥ Standard); (2) the 95 % CI lies wholly on one side of 0 **and its end nearest 0 is itself outside the materiality band** (stricter than today's "clear" = CI excludes 0); (3) not unstable. This is an added qualifier: today's verdict classes (`rowVerdict`: better / worse / ≈ same / = same; card statuses gone / smaller / larger / within noise / new) are **unchanged** at every stage ≥ 5, so Standard shows exactly today's classes plus "clearly" where (1)–(3) hold.

**Draft labels.** Below k = 5 every simulated number carries the label "no ± yet · Draft · 1 day · direction only" (k = 1; the owner's "no ± yet" of decisions.md row "Geometry answers on plan load; 1-seed quick look" is kept, the Draft text is added) or "Draft · 3 days · provisional" (k = 3), and no "clearly" wording. The quick look of a Standard or Thorough run carries the same labels until stage 5.

**Confidence meter** (per result; no numeric score, the parts are always shown beside it). Three parts:
1. **fidelity reached**: stage k of the level's target ("3 of 5 days");
2. **confidence class**: the existing `confidence.ts` class, weakest wins (`RANK`: geometry < sourced < assumption < artefact);
3. **robustness**: holds / depends on ‹assumption› / not tested (`ab/robustness.ts`; "not tested" when the job did not run).

Meter = the weakest of three ordinal parts, levels Low / Medium / High (**A**):

| part | High | Medium | Low |
|---|---|---|---|
| fidelity | k ≥ 5 and not unstable | — | k < 5, or unstable |
| class | geometry, sourced | assumption | — (artefact: no meter, greyed as today) |
| robustness | holds | not tested | depends |

Geometry results are High with no stage. So a sourced, robust, 5-day Standard result is High; any assumption-driven result is at most Medium; a "depends" result is Low with the assumption named. Robustness is off by default at Standard, so a simulated result reaches High only after the optional robustness job has run.

**Applies to.** Diagnosis (cards and statuses), A/B (scorecard rows; robustness panel), Gaze (stages and seed count; no verdict), What-if (tier 2 run sets; tier 1 re-gaze is exact on the stored seeds and shows their count), Suggest layouts (screening = stage 1; finals refine 3 → 5 → 10 on the finalists; ranking §11.4.5 recomputed at each stage, noise rule unchanged). The level selector sits in the run bar; changing it never discards runs.

**Jobs panel.** Each job shows its level and stage: "Diagnosis ‹plan› · Standard · 3 of 5 days", "Suggest layouts ‹room› · Thorough · final 5 of 10 days", "Robustness · Thorough · 4 of 9 variants". ETA = the remaining seeds of the target × the measured per-seed wall time (as built); raising the level on a finished set queues only the missing seeds.

**Caching.** A new **per-seed store** in IndexedDB, keyed `plan.hash | config.hash | build_hash | seed`, holds per seed everything a stage needs to rebuild its results: the `RunRecord` (for `aggregate` / `pairedDifference`) **and** the headless run's observer outputs that the diagnosis `DesignModel` is built from (flow, held, snapshots, count lines; the `HeadlessRun` outputs `seedSet.ts` consumes). A stage, a level or a later session assembles its run set from these entries, so a stage never re-runs an earlier seed and Thorough reuses Standard's five. The existing whole-set cache (`cacheKey(…, seeds.join(','), …)`, `runset/cache.ts:22`; it saves `{model, findings, summary, flow, duration}`, `App.tsx:273`, not per-seed records) keeps serving the instant full-set restore as today; it cannot be split into seeds, so the per-seed store is filled by new runs only. Gaze stores and outputs add `gaze_hash`; robustness results add `library_hash` and the variant id (§2.6); suggestion records keep `record_hash` (§11.4.6), whose `seeds` field is the level's seed list. The fidelity level itself is never part of a cache key: no knob it sets changes a seed's bytes.

---

## 12. Tolerances (the "tol" in every gate)

| quantity | tol | source |
|---|---|---|
| Speeds (free, Kladek, stair) | ± 10 % | appendix default |
| Single-actor travel time | ± dt (= 0.1 s) per gate | build process P2 |
| Door throughput | within the reported band 2.0–2.25 p/s/m (≈ configured rate − 11 %, **D**) | S8 |
| Elevator mean wait | 0.55 × interval ± 0.05 × interval → [0.50, 0.60] | S10 S12 |
| Arrival share / histogram | ± 10 % per bin, N ≥ 1000 arrivals | appendix default |
| VGA integration | ± 5 % per cell vs depthmapX | appendix default |
| Occupancy model vs formula | ± 10 % of Σ N_r(h) | **A** |
| Little's law check | ± 20 % | **D** from throughput default |
| Tier 2: occupancy per space per round | ± 20 % or ± 2 persons, whichever is larger | brief §5 |
| Tier 2: posture / co-presence shares | ± 10 pp | brief §5 |
| Tier 2: hourly main-door count | ± 30 % | brief §5 |
| Tier 2: peak-hour queue length | ± 2 | brief §5 |
| Replay / determinism | byte-identical (0 tolerance) | appendix |
| Rendered position vs log | ≤ 0.5 px | **A** |
| Gaze flat-wall shares (each 0.1 m bin, floor, ceiling) vs closed form (owner 2026-10-20, gaze); seated desk / floor / wall-bin / ceiling shares (owner 2026-10-21, gaze; seated geometric) | ≤ 1e-4 absolute share of sample mass | **D**: the elevation split is exact (§11.1); the tol covers Φ / erf approximations |
| Gaze mass conservation, seated task mass (owner 2026-10-20, gaze; task, owner 2026-10-21) | ≤ 1e-9 relative | **D**: float64 accumulation |
| Gaze output; run log and `config.hash` with gaze on (owner 2026-10-20, gaze) | byte-identical / equal | §5, §2.6 |
| Element gaze: frosted band and element shadow vs closed form (owner 2026-10-20, elements) | ≤ 1e-4 absolute share of sample mass | **D**, as the flat-wall row |
| Element gaze: perforated transmission, mass conservation (owner 2026-10-20, elements) | ≤ 1e-9 relative | **D** float64 |
| Tier-1 identity: run log, re-gaze vs fresh gaze, store round trip (owner 2026-10-20, elements) | byte-identical | §5 |
| Plan-edit geometry: applied coordinates vs hand-computed fixture (owner 2026-10-22, tier 2) | ≤ 1e-9 m absolute | **D** float64 on axis-aligned fixtures |
| Tier-2 identity: export → reload, variant run vs fresh run of the exported plan, neutral edit vs base (owner 2026-10-22, tier 2) | byte-identical; paired Δ = 0 exactly | §5 |
| Paired-difference CI vs hand calculation (owner 2026-10-22, tier 2) | ≤ 1e-12 relative | **D** float64 |
| Legacy plans after thresholds: `plan.hash`, `walkHash`, frames + events, `encodeGaze` vs pre-change pins (owner 2026-10-22, D1–D10, step 1) | byte-identical / equal (0) | §5 |
| Threshold sight vs the equivalent element plan (owner 2026-10-22, D1–D10, step 1) | ≤ 1e-4 absolute share of sample mass (G); ≤ 1e-9 relative (E) | as the element rows |
| Steps / ramp single-actor crossing time (owner 2026-10-22, D1–D10, step 1) | ± dt | build process P2 |
| Opening flow vs the same pinch with no threshold (owner 2026-10-22, D1–D10, step 1) | ± 10 % | appendix default (speeds) |
| Egress route length vs hand calculation, line-of-sight fixture (owner 2026-10-22, D1–D10, step 1) | ≤ 1e-6 m | **D** string-pulled path = straight segment |
| Count-line crossings vs hand count; p/min and p/min/m (owner 2026-10-22, D1–D10, step 1) | exact; ≤ 1e-12 relative | **D** integers, float64 division |
| Programme library, office unchanged: `plan.hash`, `walkHash`, resolved config and `config.hash`, frames + events, run record, diagnosis output, `THRESHOLDS`, robustness variants vs pre-build pins (owner 2026-10-22, D1–D10, step 2) | byte-identical / deep-equal (0) | §5 |
| Diagnosis card score after a library trip-rate change vs the rate ratio (owner 2026-10-22, D1–D10, step 2) | ≤ 1e-9 relative; unaffected cards exact | **D** float64 |
| Layout geometry: containment, overlap, aisle width, keep-clear (owner 2026-10-22, suggest layouts) | ≤ 1e-9 m / m² | **D** exact arithmetic on rectangles |
| Layout generator and suggestion record bytes, ranking order, "use this layout" edit list (owner 2026-10-22, suggest layouts) | exact | §5 |
| Suggest ranking: paired Δ and CI vs hand values (owner 2026-10-22, suggest layouts) | ≤ 1e-12 relative | **D** float64, as `runset.paired_difference_ci` |
| Fidelity levels: resolved config and `config.hash` at every level vs no level set; Standard constants vs today's (owner 2026-10-23, fidelity dial) | deep-equal / equal (0) | §5, §2.6 |
| Stage k vs a direct k-seed run set: run records; mean, sd, CI, verdict class (owner 2026-10-23, fidelity dial) | byte-identical; equal (0) | §5 |
| Stage CI vs the formula `t₀.₉₇₅,k−1 × s ÷ √k` (and the §11.2 paired CI) (owner 2026-10-23, fidelity dial) | ≤ 1e-12 relative | **D** float64, as `runset.paired_difference_ci` |
| Unstable flag, decision-grade wording, Draft labels on fixtures (owner 2026-10-23, fidelity dial) | exact | **D** |
| Office pins after step 3: `plan.hash`, `walkHash`, office `resolveConfig` / `configHash`, frames + events, run record, `encodeGaze`, diagnosis output except the re-pinned move actions (owner 2026-10-22, D1–D10, step 3) | byte-identical / deep-equal (0) | §5 |
| Access admission vs the legacy ladder (step 3) | exact | **D** |
| Generated residential trips vs Σ r × W, per activity with expected count ≥ 1000 (step 3) | ± 10 % | appendix default (as arrival share) |
| Completed trips vs generated trips not cut by the window end (step 3) | exact | **D** |
| Parcel-room mean occupancy vs Σ λ × W (step 3) | ± 20 % | Little's-law row above |
| Laundry visit gaps (step 3) | ± dt | build process P2 |
| Placement-rule geometry vs hand values (step 3) | ≤ 1e-9 m | as the plan-edit row |
| Residential egress vs hand values, line-of-sight origins (step 3) | ≤ 1e-6 m | as the step-1 egress row |

---

## 13. Test gates per phase

> Addendum 2026-10-16 (decisions.md): Phase 4 gates also include the applicable subset of the **RiMEA 4.1.1** verification tests (e.g. free-speed maintenance, fundamental-diagram, corridor/door flow, stair flow, route choice around obstacles); the exact subset and tolerances are listed under P4 below. Reference implementation for Phase 4: CrowdSim Web (Apache-2.0).

**Gate authority and authorship (2026-10-17).** This section is the only source of gate lines; the phase nodes in `02-build-process.mermaid` are summaries. A gate line not written here is not a gate. From Phase 5 on, the **test agent** writes the gate tests from this section at phase start (gate-author mode), commits them, and records the commit in `docs/04-decisions.md`; the coding agent then builds against them and may not edit those files. At gate-run, the test agent checks that the gate files are unchanged since that commit (`git diff <gate-commit> -- <gate files>` empty). Gate lines too vague to test are sent back to the owner before any code is written. Phase 4 transition: its gate tests were written by the coding agent; the test agent audits them line by line against this section before running them.


Fixtures (`fixtures/plans/`): `two-rooms-one-door`, `two-levels-one-stair`, `office-floor`, `residential-floor`, `corridor-pinch` (README), plus **new**: `typical-floor-no-entrance` (one typical office level, 2 elevators, 1 exit stair, no street door), `no-entrance` (one ground room, no door to outside, no link → must be rejected), `office-floor-cafe-moved` (office-floor with the café and the L01 meeting room swapped across levels — a same-level move cannot both gain and lose flow on this single-spine plan; metadata names the corridor segments expected to gain / lose flow), `doorframe-near-wall` (rooms A and B share a wall with no door; door dC of A–C ends 0.03 m from it; P1 `grid.walls_impassable_except_door_segments`, gate author `66838da`, owner 2026-10-20), `fixtures/syntax/office-floor.depthmapx.csv`, `fixtures/logs/synthetic-3-actor.json` (hand-written frames for the classifier). Each fixture carries `meta` with hand-computed expected values. Test files are `packages/sim-core/test/p{N}-*.test.ts` unless stated.

**P1 — plan model + static metrics** (runs in Node)
- `loader.rejects_entity_without_level` (`E_LEVEL`) · `loader.rejects_plan_without_entrance_or_vertical_link` (`no-entrance` → `E_NO_ENTRANCE`)
- `loader.typical_floor_promotes_elevator_and_stair_to_entrances` (`typical-floor-no-entrance`: 3 entrances, kinds elevator×2 + stair, shares sum to 1 ± 1e-6)
- `loader.derives_door_rooms_by_containment` · `loader.synonym_table_maps_labels` ("Workstations" → open-plan) · `loader.unknown_label_becomes_other_with_warning`
- `loader.targets_autogenerated_from_density` (open-plan 200 m², no targets → 10 desks, `auto_generated`)
- `graph.two_rooms_one_door_has_one_edge` · `grid.connects_through_door_only` (BFS reaches room B; with the door removed it does not)
- `grid.walls_impassable_except_door_segments` (every grid edge crossing a boundary is within ε + cell/2 of a door segment that joins the rooms of the edge's two cells, §7 rule 2; owner 2026-10-20)
- `levels.stair_links_located_points` (`two-levels-one-stair`: one link edge; both stops inside rooms on their levels)
- `metrics.circulation_ratio_equals_hand_calc` (|Δ| ≤ 1e-6 of `meta.circulation_ratio`) · `metrics.residential_static_equals_hand_calc` (± 1 %)

**P2 — single actor + recorder + worker**
- `single_actor.straight_corridor_time` (`speed.free_sd = 0`: steps × dt = dist / 1.34 ± dt)
- `single_actor.two_level_time` (= horiz / 1.34 + stair_len / 0.48 ± dt; `two-levels-one-stair`)
- `path.never_crosses_wall` (no frame-to-frame segment intersects a non-door boundary; level changes only at a link stop) — the [OBS] §6 "abnormal shortcut" test
- `arrival.actor_spawns_at_entrance` (first active frame within ε of the entrance door midpoint)
- `determinism.same_seed_byte_identical_log` (two runs, `Buffer.compare = 0` on frames + events) · `determinism.different_seed_differs`
- `keyframe.resume_equals_continuous` (restore at 60 s, step to 120 s ≡ continuous)
- `worker.node_log_equals_worker_frames` (`packages/ui/test/p2-worker.test.ts`, `worker_threads` transport, byte-equal)
- `lint.no_math_random_or_date_now_in_core` (eslint `no-restricted-properties` + a grep test over `src/`)

**P3 — population & events** (constant speed, no steering; office-floor + residential-floor)
- `events.meeting_waits_for_all_participants` (3 participants, one 60 s late → event `t0` = arrival of the last)
- `events.spontaneous_chat_dropped_when_meeting_has_priority` (no `event` record of kind `chat` overlapping the meeting for that actor)
- `events.spontaneous_event_fires_next_step` (spawned at n, `t0 = (n+1) × dt`)
- `arrivals.split_across_entrances_matches_share` (N = 1000, ± 10 % per entrance)
- `access.visitor_never_enters_private` (no frame of a visitor inside rooms with `access ∈ {occupant, staff}` without invitation)
- `events.full_bookable_room_goes_next_nearest_free` · `mobility.wheelchair_never_via_stair`
- `population.anchor_present_matches_formula` (present at h = Σ N_r(h) ± 10 %) · `population.transient_room_little_law` (mean wc occupancy = λ × W ± 20 %)
- `population.residential_units_cov_rule` (2-bed unit → 3 actors)

**P4 — crowd & vertical** (`corridor-pinch`, `office-floor`)
- `kladek.speed_at_2_per_m2` (mean speed at ρ = 2 ± 0.1 = 0.61 ± 10 %) · `density.corridor_never_exceeds_5_4` · `stair.density_never_exceeds_3_4` · `stair.overloaded_flow_holds_at_peak` (`two-levels-one-stair`, 80 climbers: while full, flow = 2 × 0.48 × 0.75 × 1.2 = 0.864 P/s ± 10 %; all 80 reach the top)
- `door.throughput_1m_100_actors` (1 m door, 100 actors queued → measured ∈ [2.0, 2.25] p/s)
- `stair.speed_along_slope` (single actor 0.48 ± 10 %) · `stair.los_factor_applied` (at LOS E, 0.75 × 0.48 ± 10 %)
- `elevator.mean_wait_fraction_of_interval` (Poisson arrivals below capacity, 1000 riders → mean wait = 0.55 ± 0.025 × interval; tighter than the §12 band [0.50, 0.60] so the gate separates the headway-spread model from fixed headway ≈ 0.51, owner 2026-10-17)
- `queue.reception_matches_queueing_theory` (office-floor `sp-reception` at `meta.reception_load`: Poisson λ = 1/90 s, exp 45 s, 1 server ⇒ ρ = 0.5; time-average queue length over 64 runs × 4 h (900 s warm-up dropped) = M/M/1 Lq = ρ²/(1 − ρ) = 0.5 ± 20 %, and Lq = λ·Wq from `queue` records ± 20 % (§12 Little tolerance); FIFO and one server, **D**)
- `sensitivity.move_cafe_shifts_flow` (`office-floor-cafe-moved`: route share on `meta.gain_segment` rises ≥ 20 % relative, on `meta.lose_segment` falls ≥ 20 %)
- `encounter.classifier_planned_chance_copresence` (`synthetic-3-actor`: exactly 1 planned, 1 chance at t = 20 s, 1 co-presence) · `encounter.queued_and_riding_excluded` · `encounter.facing_required` · `encounter.recruitment_candidate_counted`
- `snapshot.observer_codes_match_hand_labels` (`synthetic-3-actor` at the snapshot tick: codes, visiting, chatting)
- `los.class_per_cell_matches_bands` (lookup against the §2.1 table)
- RiMEA 4.1.1 subset (`p4-rimea.test.ts`; selected by the coding agent at Phase 4 start, written here and **approved by the owner 2026-10-17**):
  - `rimea.test1_corridor_speed` (2 × 40 m corridor, 1.33 m/s: transit ∈ [26, 34] s and = 40 / 1.33 ± dt)
  - `rimea.test2_test3_stair_up_and_down` (2 m wide, 10 m along slope, `stair.free_sd_mps = 0`: up and down each = 10 / 0.48 ± dt)
  - `rimea.test4_fundamental_diagram` (`corridor-pinch` crowd: every density sampled ≥ 20 times has mean speed within Kladek ± 10 %; sweep reaches ρ > 3) — measured sweep, not RiMEA's 1000 m periodic corridor
  - `rimea.test6_corner` (20 persons, left-turning corner, 2 m legs, 12 m: no frame segment crosses a wall; all 20 arrive)
  - `rimea.test7_speed_distribution` (50 persons: all free speeds ∈ [0.5, 2.2]; mean = 1.34 ± 3 SE; sd ∈ (0.18, 0.34)) — configured S1 normal, not RiMEA's Weidmann age table
  - `rimea.test7b_age_sex_modifier_scales_speeds` (modifier 0.8 → each speed = clip(0.8 × base, 0.5, 2.2))
  - `rimea.test12d_bottleneck_width` (pinch width 0.8 → 1.0 → 1.2 m, 100 actors: flow strictly rises; flow / width ≤ 2.25 P/m/s)
  - Excluded, with reason: 5 premovement · 8 parameter study (documentation) · 9–11 evacuation and escape-route choice · 12a/12b goal position and bottleneck length (door model has no length) · 13 stair up ≠ down (one stair speed in v1) · 14 route choice (always shortest graph cost; documented) · 15 large crowd · 16 1D fundamental diagram

**P5 — metrics** (`packages/sim-core/test/p5-*`, `packages/ui/test/p5-runset.test.ts`)
- `vga.integration_matches_depthmapx` (|ours − depthmapX| ÷ depthmapX ≤ 1e-6 per cell; tighter than the §12 band ± 5 % so the gate catches k-normalisation off-by-ones of 0.2–0.7 %, owner 2026-10-18) · `graph.depth_equals_hand_count`
- `runset.refuses_mismatched_build_hash` (also plan / config hash) · `runset.mean_ci_over_n_seeds` (N = 5, CI = t₀.₉₇₅ × s / √N)
- `metrics.utilisation_on_synthetic_log` · `metrics.copresence_snapshot_on_synthetic_log` · `metrics.residential_lift_awt` (`summary.metrics.lift_awt_s` = mean el1 wait ∈ [30, 36] s = 0.55 × 60 ± 0.05 × 60 (§12) and ∈ [25, 42] s (§11, S12); owner 2026-10-18)

**P6 — visualisation** (`packages/ui/test/p6-*`, vitest + jsdom; Playwright for the render check)
- `replay.scrub_then_play_equals_continuous` (seek inside and outside the ring buffer; frames after seek byte-equal to the continuous run)
- `replay.rendered_position_equals_log_frame` (10 sampled frames, ≤ 0.5 px) · `ab.requires_same_scenario` · `export.csv_matches_summary_metrics`
- **Gaze** (owner 2026-10-20, gaze; §11.1; `packages/sim-core/test/p6-gaze.test.ts`, fixtures `fixtures/gaze/*` with hand-written `GazeSample` batches; default `gaze` block unless stated; tol §12):
  - `gaze.deterministic_and_read_only` (same samples + events + plan + `gaze` block computed twice ⇒ `encodeGaze` bytes equal; `office-floor`, seed 1, 1 h: frames + events with `gazeSamples` + `observe` at every frame tick ≡ without, `Buffer.compare = 0`; `config.hash` equal with no `gaze` block, the default one and a non-default one)
  - `gaze.flat_wall_height_distribution` (`flat-wall`: one walker, role `occupant`, not within ε + 0.5 m of an entrance at its first sample, `seek.p_regular` 0, eye 1.60 m, heading = azimuth centre, facing a flat wall at d = 2, 4, 8 m, room wide and deep enough that every fan ray meets that wall within `max_m`, no obstacle, no other actor: share of sample mass in each 0.1 m bin [z₀, z₁] of the wall = Σ_k w_k [F(atan((z₁ − 1.6) cos a_k / d)) − F(atan((z₀ − 1.6) cos a_k / d))], floor = Σ_k w_k F(atan(−1.6 cos a_k / d)), ceiling = Σ_k w_k [1 − F(atan((2.7 − 1.6) cos a_k / d))], with a_k, w_k the §2.7 fan (2°, ±60°, σ_h 15°) and F the N(−10°, 8°) CDF truncated to [−40°, +35°]; ≤ 1e-4 each)
  - `gaze.no_look_through_walls` (`two-rooms-wall`: rooms A and B share a wall with no door; walkers and standers in A facing it: every floor cell, face, ceiling and obstacle of B holds 0 look-s; A's face of the shared wall holds > 0)
  - `gaze.exposure_only_through_door_sightline` (`office-corridor`: a `cellular` room with desks beside a corridor of passers, no obstacles. No door between them: passer "in view" and "looked toward" = 0 at every desk. One door: the desks with passer "in view" > 0 are exactly those with a §7 `lineOfSight` from at least one passer sample within ±100° of its azimuth centre, and there is at least one)
  - `gaze.seated_downward_hits_desk_only_over_footprint` (owner 2026-10-21, gaze; seated geometric; replaces `gaze.seated_looks_never_reach_floor`. The gate-author amends `p6-gaze.test.ts` and `fixtures/gaze/seated*` (baseline 3c71c91) and the owner records that commit before the coder changes `gaze.ts`. `seated`: one state-6 viewer, role `occupant`, `seek.p_regular` 0, eye 1.20 m at the origin, its target's `heading_deg` stated as +y, no other actor; one solid blocking desk element, `bottom_m` 0, `height_m` 0.75, spanning the room wall to wall in x over y ∈ [s, s + D], s = 0.3, D ∈ {0.75, 1.5}; a flat wall at y = d, d ∈ {4, 8}; room wide enough that every fan ray meets the desk then that wall within `max_m`. With L = Σ sample person-s × (1 − p_task), a_k, w_k the §2.7 fan (2°, ±60°, σ_h 30°), c_k = cos a_k, F₀ the N(0°, 8°) CDF truncated to [−40°, +35°], e_S = atan(−1.2 c_k / s), e_D = atan(−0.45 c_k / (s + D)), e_F = atan(−1.2 c_k / d): `worksurface` ÷ L = Σ_k w_k [F₀(e_D) − F₀(e_S)]; floor ÷ L = Σ_k w_k [F₀(e_S) + max(0, F₀(e_F) − F₀(e_D))]; each 0.1 m wall bin [z₀, z₁] ÷ L = Σ_k w_k max(0, F₀(atan((z₁ − 1.2) c_k / d)) − F₀(max(atan((z₀ − 1.2) c_k / d), e_D))); ceiling ÷ L = Σ_k w_k [1 − F₀(atan(1.5 c_k / d))]; ≤ 1e-4 each. `task` = Σ sample person-s × p_task and Σ buckets = `sample_s` per sample, ≤ 1e-9 relative)
  - `gaze.mass_conserved` (`office-floor`, seed 1, 1 h: on every level, Σ of all buckets = Σ sampled person-s of states 1–3, 6, 7, ≤ 1e-9 relative)
  - The §11.1 validation checks (people, floor + furniture, seeking shares) are displayed, not gates.
- **Elements and what-if** (owner 2026-10-20, elements; §1.2, §7, §11.1, §11.2; `packages/sim-core/test/p6-elements.test.ts`, `p6-whatif.test.ts`, `packages/ui/test/p6-whatif.test.ts`; fixtures `fixtures/elements/*`, `fixtures/whatif/*`; tol §12):
  - `elements.legacy_obstacles_unchanged` (for every `fixtures/plans/*.json`: `loadPlan(file).obstacles` deep-equals `file.obstacles` (so `plan.hash` depends only on the file); `office-floor` with each obstacle restated as `see_through "solid"`, `walk "blocks"`, `use "none"`, `bottom_m 0`: frames + events (seed 1, 1 h) byte-equal the unrestated plan's, and the `encodeGaze` bytes are equal once `run.plan_hash` is set to one value on both)
  - `elements.loader_rules` (`E_ELEMENT_GEOMETRY` polygon + segment / neither; `E_ELEMENT_FIELD` band without frosted; frosted without `band_m`, perforated without `transmission`, seat without `capacity` rejected; `W_PASSABLE_LOW`)
  - `elements.walk_grid_blocks_only_blocking` (`elements-grid`: adding a passable polygon and a passable segment changes no walkable cell and no grid edge; a blocking wall-to-wall segment disconnects the two halves of its room (BFS), with a 1 m gap it does not; a blocking polygon removes exactly the cells whose centres it contains; no route polyline or frame-to-frame step crosses a blocking segment)
  - `whatif.tier_classification` (`fixtures/whatif/edit-lists.json` on `office-floor`: each list's `tier`, `sim_tier` and changed ids equal the fixture's — at least: height change on a blocking element 1; solid → glazed 1; add a passable raised screen 1; move a passable element 1; name only 1; add then remove one element 0; move a blocking element 2; blocks → passable 2; add a blocking couch 2; add a `seat` element 3; wrong base hash → `E_VARIANT_BASE`)
  - `whatif.tier1_run_identical` (every tier-1 list of the fixture: full run of the applied plan, seed 1, 1 h ⇒ frames + events `Buffer.compare = 0` with the base run)
  - `whatif.tier1_regaze_equals_fresh` (same lists: `encodeGaze` of gaze fed the decoded base store + its events with the variant plan ≡ `encodeGaze` of gaze observed alongside a fresh run of the variant plan; `decode(encode(store))` returns the per-tick `gazeSamples` lists bit-equal; base frames, events, run record and store bytes unchanged after re-gaze; same base + variant twice ⇒ equal bytes)
  - `gaze.frosted_band_blocks_exactly_band` (new fixture `fixtures/elements/frosted.json` + `.samples.json`: the `flat-wall` geometry and walker (the frozen `fixtures/gaze/*` are not edited, except `seated*` by the owner 2026-10-21 amendment) plus a frosted segment across the room at d/2, d = 4 m, wider than the fan, band [0.9, 1.8], `height_m` ≥ ceiling: the segment's two faces together hold Σ_k w_k [F(atan((1.8 − 1.6) cos a_k / 2)) − F(atan((0.9 − 1.6) cos a_k / 2))]; each wall bin and the floor / ceiling = the flat-wall value minus the part of its elevation range shadowed by the band (0 for a bin wholly shadowed); ≤ 1e-4 each)
  - `gaze.perforated_transmits_fraction` (new fixture `fixtures/elements/screen.json` + `.samples.json`: the frosted fixture's room and walker with the segment full height and one `desk` target behind it in an `open-plan` room; segment perforated t ∈ {0, 0.25, 1} and glazed: its faces hold (1 − t) × the mass reaching its plane; every bucket behind it = t × its no-element value; glazed ≡ t = 1 ≡ no element on every bucket; Σ buckets = `sample_s` per sample; E "in view" of a target behind it = t × no-element value; ≤ 1e-9 relative)
  - `ab.variant_vs_base_shared_scale` (`packages/ui`: a tier-1 variant opened against its base renders G and E with one colour-scale domain from both sides' normalised values and the tier badge text of §11.2)
- **Tier-2 what-if** (owner 2026-10-22, tier 2; §1.3 rule 12, §11.2; `packages/sim-core/test/p6-plan-edits.test.ts`, `p6-whatif-tier2.test.ts`, `packages/ui/test/p6-whatif-tier2.test.ts`; fixtures `fixtures/plan-edits/*`; tol §12):
  - `planedit.apply_exact` (`fixtures/plan-edits/edit-cases.json` on `office-floor` and a two-room-plus-corridor fixture: each valid case's `applyEditsStated` result deep-equals its expected stated file, coordinates ≤ 1e-9 m — at least: `move_edge` on a shared wall (neighbour gains the inserted vertices and the strip, the door on that wall translated), `move_edge` on an outside wall, `carve` against a wall, `split`, `merge` (joining door removed), door add / modify `segment` / remove, target add / remove, `regenerate_targets`, room `modify` (tag, capacity); stated `area_m2` and door `rooms` unset exactly as §11.2 derived rules 1–2)
  - `planedit.validation_errors` (each invalid case returns exactly its code: `E_VARIANT_STATED`, `E_VARIANT_GEOMETRY`, `E_VARIANT_OVERLAP`, `E_VARIANT_CARVE` (island; outside the parent), `E_VARIANT_SPLIT` (line crossing once or three times), `E_VARIANT_MERGE` (not adjacent), `E_VARIANT_DOOR`, `E_VARIANT_UNREACHABLE` (carved room with no door), `E_VARIANT_REF` (removing the counter of a service point), `E_VARIANT_ID`; a case that breaks a loader rule returns the loader's code)
  - `planedit.grow_room_targets_follow_section1` (`office-floor` café with no stated targets grown by `move_edge`: target count = `meta` ⌊A_new ÷ ρ_cafe⌋, all `auto_generated`, every point inside the polygon inset 0.6 m; the same with stated targets + `regenerate_targets` capacity N → N targets, or fewer with `W_TARGETS`; a `carve` from the open-plan room drops exactly the `meta` desk ids, listed in the apply result's `W_VARIANT_TARGET_DROPPED` and absent from `plan.warnings`, and `populationHash(...).anchors` of the applied plan gives that room P = `meta` ⌊A × ρ × k⌋)
  - `whatif.tier2_classification` (every plan-edit list of the fixture has `sim_tier` 2 and `reasons` naming each changed `<array>/<id>.<field>`; a label-only room rename is `sim_tier` 2; every `fixtures/whatif/edit-lists.json` list keeps its `5ac67b7` tier and `variant_hash`)
  - `whatif.tier2_run_equals_fresh_plan` (every valid case: `applyVariant(plan, v, stated)` ≡ `loadPlan(canonical bytes of applyEditsStated)` with equal `plan.hash`; those bytes reloaded and re-exported are byte-equal; full run of the applied plan, seed 1, 1 h ⇒ frames + events `Buffer.compare = 0` with a fresh run of the reloaded file)
  - `whatif.tier2_neutral_edit_zero_difference` (label-only rename of one `office-floor` room whose `tag` is stated (so the tag cannot change): `sim_tier` 2; seeds 1 and 2, 1 h: frames + events byte-equal the base's per seed; every paired Δ of `summary.metrics` = 0 with CI half-width 0; pairing "same people")
  - `whatif.tier2_pairing_reported` (seed 1: a case that changes no anchor room, entrance or reception (second coffee point carved from a non-anchor room) has `populationHash(...).hash` equal to the base's and is reported "same people"; a case that changes only an anchor room's targets has a different hash, equal `anchors` and is "same headcount"; a carve from an anchor room that lowers P has different `anchors` and is "re-drawn"; all three runs use the base run set's seed list)
  - `runset.paired_difference_ci` (`fixtures/plan-edits/paired-runs.json`, 5 base + 5 variant run records with one extra unpaired seed: Δ̄ and t₀.₉₇₅,4 × s_Δ ÷ √5 per summary metric equal the hand values ≤ 1e-12 relative; the unpaired seed is left out and named)
  - `diagnosis.move_templates_and_variant_cards` (`packages/ui`; `fixtures/plan-edits/move-templates.json`: each (problem kind, move, params) on its fixture plan expands to its expected edit list and applies with no error; "Test this →" on a template move preloads that list; every move of the `new-plan` row carries "needs a new plan option (not a what-if)" and no list; on base + variant diagnosis fixtures each base card's status is the §11.2 one (gone / smaller / larger / unchanged / within noise / 1 seed — direction only) and each variant-only card is "new")
- **Thresholds, grade levels, exits, counting lines, import** (owner 2026-10-22, D1–D10, step 1; §1.2, §1.3 rules 2, 4, 6, 13, §7, §10, §11, §11.1–§11.3; `packages/sim-core/test/p6-thresholds.test.ts`, `p6-countlines.test.ts`, `packages/ui/test/p6-import.test.ts`, `tools/rhino/test_thresholds.py`; fixtures `fixtures/thresholds/*`, `fixtures/rhino/*`; pins computed by the gate-author on the pre-build HEAD, as `fixtures/plan-edits/whatif-pins.json`; tol §12):
  - `thresholds.legacy_plans_unchanged` (every loadable `fixtures/plans/*.json` (`no-entrance` pins its error list): `plan.hash` and `walkHash` equal the pins, and no loaded door, level or entrance gains `kind` / `grade` / `exit` and no plan gains `count_lines`; `office-floor`, `residential-floor`, `typical-floor-no-entrance`, `typical-floor-single`, `arch540-a-private-offices`, `arch540-b-open-benching`, seed 1, 1 h: SHA-256 of frames + events equals the pin, and `office-floor` `encodeGaze` equals the pin; every `variant_hash` and `base.plan_hash` in `fixtures/whatif/edit-lists.json` and `fixtures/plan-edits/edit-cases.json` still resolves; tolerance 0; the `residential-floor` log pin is retired by a gate-author amendment at step 3, the others stay)
  - `thresholds.loader_rules` (`loader-cases.json`: each invalid case returns exactly its code — `E_THRESHOLD_KIND`; `E_THRESHOLD_FIELD` (access_controlled on an opening, `height_m` on a door, steps without `rise_m`); `E_DANGLING_DOOR` (one-room opening on a non-grade level); `E_GRADE`; `E_EXIT` (exit on an elevator entrance); `E_COUNT_LINE`; `E_DUPLICATE_ID` (count-line id = a threshold id); `E_REF` (entrance on a glazed threshold); valid: a one-room glazed and a one-room half threshold on a non-grade level get `rooms [a, "outside"]`, and stated fields are loaded as stated with no default written in)
  - `thresholds.walk_crossing_by_kind` (`threshold-cases.json`, one two-room plan per kind on the shared wall: BFS A → B connected for door, opening, steps, ramp and disconnected for glazed, half; every grid edge crossing a boundary is within ε + cell/2 of a passable threshold joining its two cells' rooms; room-graph edges = passable thresholds; `door_crossing` records only for passable kinds; door `queue` records only for `kind "door"`)
  - `thresholds.opening_no_cap` (`opening-pinch.json`, 100 actors queued: through a 1.0 m door flow ∈ [2.0, 2.25] p/s as P4; through a 1.0 m opening there is no door `queue` record or snapshot `queues` key, and the flow equals that of the same plan drawn as one room with a 1.0 m pinch and no threshold, ± 10 %; the opening's ends lie on walk-cell boundaries so both have the same walkable cross-section)
  - `thresholds.steps_ramp_time_and_wheelchair` (`speed.free_sd = 0`, one actor across `steps-ramp.json`: time = horiz / 1.34 + `length_m` / 0.48 ± dt over steps, with state 5 frames at the crossing point; = horiz / 1.34 + `length_m` / (1.34 × `speed_factor`) ± dt over the ramp; a wheelchair actor takes the ramp when both exist and has its destination unreachable (unmet precondition) when steps are the only link)
  - `thresholds.sight_by_kind` (`threshold-cases.json` with the `flat-wall` walker facing the shared wall and a `desk` target behind it: per floor cell, G equals that of the same geometry drawn as one room with solid full-height segment elements where the shared wall remains and, in the threshold's place, the equivalent segment element (glazed → glazed full height; half → solid to `height_m`; door / opening / steps / ramp → nothing) ≤ 1e-4, and E "in view" of the target ≤ 1e-9 relative; with a plain wall, B holds 0 look-s; VGA: B cells visible from A for passable kinds only)
  - `levels.multi_grade_loader` (`two-grade.json`, L00 `"ground"` and L01 `typical` with `grade: true`, a street entrance on each and a stair between: loads with no error; one-room passable thresholds on both levels get `"outside"`; 1000 arrivals split by `arrival_share` ± 10 % per entrance, each actor's first active frame on its entrance's level; the same file without `grade` on L01 → `E_DANGLING_DOOR`)
  - `egress.street_exits_counted` (`two-grade.json` `meta`: for every target, the route length to the nearest `exitPoints` point equals the hand value (Euclidean; every target sees its nearest exit point) ≤ 1e-6 m; with the street entrance set `exit: false` the values equal the exit-stair-only hand values; `arch540-a-private-offices` and `arch540-b-open-benching` egress keys equal their pins)
  - `countline.flow_equals_hand_count` (`countline-frames.json`, hand-written frames and lines including a diagonal line, a crossing exactly at an end point, a touch and return, a crossing back, a level change and a NaN frame: per-minute + / − counts equal `meta` exactly, and p/min, p/min/m ≤ 1e-12 relative; on `office-floor`, seed 1, 1 h, each threshold line's per-minute counts equal its `door_crossing` records by `dir`; frames + events with the counter observing ≡ without, `Buffer.compare = 0`)
  - `import.round_trip_and_errors` (`packages/ui`: every loadable `fixtures/plans/*.json` and valid `fixtures/thresholds/*.json` opened through the import entry has `plan.hash` = `loadPlan` of the file and `rawPlan` deep-equal to the parsed file, and its exported plan.json reloads to the same `plan.hash`; each `fixtures/thresholds/import-errors/*` file shows exactly its codes (`E_JSON` with line and column for unparsable text, else loader codes) with entity paths, and the open plan stays unchanged)
  - `analyzer.open_lines_become_openings` (`python -m unittest tools/rhino/test_thresholds.py`, stdlib only: `fixtures/rhino/threshold-lines.json` → `thresholds.py` emits exactly `meta.doors`: Doors-layer lines with no `kind`; Openings / Glazed / HalfWalls / Steps / Ramps lines with their kinds and user-text fields; each unwalled shared stretch > 0.3 m as `opening`; without a `Walls` layer, no inferred opening; a `grade=true` level gets `grade: true`)
- **Programme library** (owner 2026-10-22, D1–D10, step 2; §1.3 rules 9 and 14, §1.4, §2, §2.3, §2.6, §11, §11.5; `packages/sim-core/test/p6-library.test.ts`, `p6-synonyms.test.ts`, `packages/ui/test/p6-library-diagnosis.test.ts`; fixtures `fixtures/programmes/*`; pins computed by the gate-author on the HEAD recorded as the step-1 PASS, after that gate-run and before any step-2 source change, in `fixtures/programmes/pins.json`; tol §12):
  - `library.office_unchanged` (for every loadable `fixtures/plans/*.json`: `plan.hash` and `walkHash` equal the pins; for presets office, residential, mixed-use and each pinned run config: `resolveConfig` deep-equals the pinned resolved config and `configHash` equals its pin; `office-floor`, `office-floor-cafe-moved`, `typical-floor-no-entrance`, `typical-floor-single`, `arch540-a-private-offices`, `arch540-b-open-benching`, `residential-floor`, seed 1, 1 h: SHA-256 of frames + events and the canonical run record without `run_id`, `started_at`, `finished_at`, `build_hash`, `engine` equal the pins; `diagnose` output on `arch540-a-private-offices`, `arch540-b-open-benching` and `office-floor` from those seed-1 runs (cards: id, kind, text, numbers, score, moves, order) deep-equals its pin; `THRESHOLDS`, `ROBUSTNESS.variants` selected for the ARCH540 A / B pair (ids, labels, order) with each `variantConfig` output, `PURPOSE_LABEL`, `purposeOfTag` of every §1.4 tag and `ADD_ROOM` deep-equal their pins; with every numeric value on a record without `legacy: true` changed (×2, or +1 where 0), the seven runs' frames + events still equal the pins; `residential-floor` selects only the `applies_to "all"` variants; tolerance 0)
  - `synonyms.fixture_labels_reproduced` (for every distinct room `label` in `fixtures/**/*.json`: `matchLabel(label, file.synonyms)` equals its pin (`undefined` pinned as such); the library's legacy list (pattern strings, tags, order) equals the pinned `PRESET_SYNONYMS`; `resolveLabel` on each loadable fixture plan room without a stated `tag` gives the pinned tag; `W_SYNONYM_AMBIGUOUS` never appears in any `plan.warnings`)
  - `synonyms.collisions_resolved_warned_chosen` (`fixtures/programmes/collision-cases.json`: "Lounge", "Office" and "Café" each on an office-context level, a residential-context level, a level with no anchors, a mixed level with more office anchors and one with more units, and with a plan-level `synonyms` entry: the loaded tag equals the §11.5 table (majority cases: the majority side's sense; plan entry: its tag); `labelReport` raises exactly one `W_SYNONYM_AMBIGUOUS` per colliding room with the expected `senses`, `chosen` and `rule`, and none in the plan-entry case; `plan.warnings` holds no synonym warning; writing the chosen sense as a plan-level entry and reloading gives the same tag and no warning)
  - `library.schema_valid` (`validateLibrary(LIBRARY)` = []; the 18 §1.4 tags each owned by exactly one entry; entries in D8 order; `who_may_enter` null and `decision_points` absent in every entry; each `fixtures/programmes/library-invalid/*.json` returns exactly its code: `L_SCHEMA` (missing field), `L_DUP_ID`, `L_TAG_OWNER` (a tag in two entries, a §1.4 tag in none), `L_SYNONYM_REGEX` (invalid pattern), `L_RESERVED` (`who_may_enter` set; `decision_points` present), `L_READ_BY` (a record without `legacy: true` whose `read_by` holds `sim`, `config` or `loader`))
  - `library.provenance_on_every_value` (walking `LIBRARY`: every number is inside the `v` of a `Val`; every `Val` has `unit` and `prov`; `sourced` has a `ref` naming an id in `LIBRARY.sources`, and an `RM-` ref has `read "v"`; `derived` has a non-empty `ref`; every `read "s"` value has `prov` ≠ `sourced`; the RM ids used are a subset of the ids listed in `fixtures/programmes/rm-sources.json` (copied from the research note's source list); `fixtures/programmes/library-invalid/` cases for a bare number, `sourced` without `ref`, and `sourced` with `read "s"` each return `L_PROVENANCE`)
  - `diagnosis.trip_rates_from_library` (`packages/ui`, on the `library.office_unchanged` seed-1 inputs of `arch540-b-open-benching` and `office-floor`: `diagnose` with `LIBRARY` equals the pin; with a library copy where office `meeting_visits_per_day` 1 → 2 and `core_walks_base` 2 → 3 (values not in the run config), at least one card per changed value exists in the pinned output (the gate-author picks plan, level and value pairs so it does, and records them in `meta`; a meeting-room walk card and a core walk card); every card whose rate uses a changed value has score × (walksPerDay′ ÷ walksPerDay) ≤ 1e-9 relative, and its source text shows the new rate and the library provenance; every card present in both outputs whose rate is unchanged has an equal score; `tripRate` returns, for every kind, the library value or (for `intermediate.per_day`, `lunch`) the resolved-config value with the library Val's provenance)
- **Layout generator and suggest layouts** (owner 2026-10-22, suggest layouts; §11.2, §11.4; `packages/sim-core/test/p6-layout.test.ts`, `packages/ui/test/p6-suggest.test.ts`; fixtures `fixtures/layout/*`: `rooms.json` (an open-plan 12 × 8 m with one door and a glazed facade, a 0.6 m column, an L-shaped open-plan, a 3.6 × 4.8 m meeting room, a café 6 × 8 m with a counter service point, a lounge) and `scored-set.json`; tol §12):
  - `layout.clearances_exact` (`rooms.json`, every candidate of every room: every blocking footprint lies inside its room polygon and overlaps no other footprint or kept obstacle (area ≤ 1e-9 m²); every aisle rectangle has width ≥ its class minimum (1.0 / 1.2 / 1.1 m) and overlaps no blocking footprint; every door keep-clear (incl. the swing sector) and counter-front rectangle overlaps no blocking footprint; no element taller than 1.1 m within 1.0 m of a glazed outside threshold; the aisle + keep-clear union connects every generated target's access point to a passable threshold of the room (access point = the target's `point`, reached when it lies within 0.7 m, the chair zone, of the connected union of aisle and keep-clear polygons, and that union contains the midpoint of a passable threshold of the room; owner 2026-10-22, suggest layouts; clarification); walk-grid BFS from the main threshold reaches every generated target; each candidate's place count = `meta` n for that room)
  - `layout.generator_deterministic` (`rooms.json`: `generateLayouts` twice ⇒ canonical-JSON bytes equal; after a label change on another room, the candidates of each other room are byte-equal; `src/layout/*` imports only from `src/plan`, `src/geom`, `src/layout`, and the pure, run-independent `src/hash` and `src/programmes/*` (library data, §11.5), and nothing that reads run results (`src/sim.ts`, `src/record/`, run metrics, run records, design-worker outputs) is reachable from it (owner 2026-10-22, suggest layouts; clarification))
  - `layout.candidates_bounded_tier` (every room: 1 ≤ candidates ≤ `max_candidates` (6; and ≤ 2 with `max_candidates: 2`); distinct applied `plan.hash`; equal place counts; each `applyVariant` ≡ `loadPlan(applyEditsStated(...))` with no error; `sim_tier` 2; `tier` 3 iff an added element has `use ≠ "none"`, else 2; `reasons` naming each added element by id and the added targets in the §11.2 form (`targets/*` as added counts) (owner 2026-10-22, suggest layouts; clarification); a café candidate adds no service point and moves the existing counter target; a room with drawn targets yields no candidate unless `replace_drawn`)
  - `suggest.ranking_hand_order` (`scored-set.json`: 6 candidates with per-seed scores including a huge card outside R, an unquantified card, a code failure, an exposure tie-break and an exact tie: screening top 3 and the final order equal `meta`; paired Δ and CI vs base and rank 1 − rank 2 equal the hand values ≤ 1e-12 relative; same input twice ⇒ equal record bytes)
  - `suggest.use_layout_exact_edits` (`packages/ui`: "use this layout" on rank k creates a variant whose `edits` deep-equal candidate k's and whose `variant_hash` = SHA-256 of canonical `{base_plan_hash, edits}`; before the click `rawPlan` and the variant store are unchanged; the run driver screens on the base quick-look seed and runs the top 3 on exactly the base seed list)
  - `layout.baseline_rule_not_sim` (`furnishBaseline(stated, room)` deep-equals `candidates[0].edits` for every room of `rooms.json`; `furnishBaseline` takes no run, diagnosis or score argument and `src/layout/*` imports only from `src/plan`, `src/geom`, `src/layout`, `src/hash` and `src/programmes/*`, with nothing that reads run results reachable (module-graph check, as `layout.generator_deterministic`; owner 2026-10-22, suggest layouts; clarification), so it cannot read a simulation result; `loadPlan` of every `fixtures/plans/*.json` is unchanged, i.e. no furnish at load (pins as `thresholds.legacy_plans_unchanged`))
- **Fidelity dial** (owner 2026-10-23, fidelity dial; §2.8, §5 stage rule, §11.6; `packages/ui/test/p6-fidelity.test.ts`; fixtures `fixtures/fidelity/*` (hand-written per-seed metric sets, no simulation except the identity line); `runset.mean_ci_over_n_seeds` (N = 5) is unchanged; tol §12):
  - `fidelity.standard_equals_defaults` (for every preset and the ARCH540 A / B scenes: `resolveConfig` deep-equal and `configHash` equal with fidelity draft / standard / thorough and with none; `FIDELITY.standard` = {seeds `DEFAULT_SEEDS` = 5, seed list `seedsFrom(first, 5)`, gaze seeds 1, suggest `max_candidates` 6 and 3 finalists on the base seed list, robustness off}; each level's seed list is a prefix of the next)
  - `fidelity.stage_equals_direct_k_seed_runset` (`office-floor`, 1 h, seeds 1..5 run headless; their records are fed to the stage assembler (`fidelity/stages.ts`) in the order 5, 2, 4, 1, 3: stage 1 is published on seed 1's arrival and stage 3 on seed 3's, never earlier; stage 3's run records are byte-equal to a direct 3-seed run set on seeds 1–3, and its `aggregate` output equals that set's value for value)
  - `fidelity.stage_ci_equals_formula` (fixture whose s widens from stage 3 to stage 5: each stage's CI = t₀.₉₇₅,k−1 × s_k ÷ √k ≤ 1e-12 relative, k = 1 → NaN; the wider stage-5 CI is reported, not clipped)
  - `fidelity.unstable_flag_on_flipping_set` (synthetic paired set whose Δ̄ is material and negative at stages 1 and 3 and material and positive at 5: flagged "unstable" naming stages 3 and 5, no "clearly" wording; a control set with the same sign at every stage: not flagged)
  - `fidelity.decision_grade_wording_gated` (fixtures × levels: "clearly worse" appears iff k ≥ 5, the CI end nearest 0 is outside the materiality band, and not unstable; a case whose CI excludes 0 but whose near end is inside the band keeps today's "worse" class without "clearly"; today's `rowVerdict` class and card status are unchanged in every case)
  - `fidelity.draft_labels_below_standard` (every simulated number rendered at k = 1 carries "no ± yet · Draft · 1 day · direction only", at k = 3 "Draft · 3 days · provisional"; geometry answers carry none; no k < 5 output contains "clearly")
- **Vertical choice correction** (owner 2026-10-24, implementation request 2026-10-25; §7.1; `packages/sim-core/test/p6-vertical-choice.test.ts`, fixtures `fixtures/vertical-choice/*`; tests import the public core API and may control the already exposed `sim.movement.elev.next` arrival clocks for hand calculations):
  - `vertical.bank_first_available_capacity_fifo`: three riders already queued at the same origin/destination lobby pair, ids 0–2 with equal join step; cars A/B have capacities 1/2, next arrivals 20/10 s and subsequent arrivals after 30 s. B boards ids 0,1 at 10 s, A boards id 2 at 20 s, each within one dt; event keys identify B/B/A, counts 2/1, no earlier boarding. Reversed link order still boards B first. A separate subcase puts both arrivals in one dt with B's scheduled time earlier than A's; B wins despite A's plan order. Exact arrival ties use plan order.
  - `vertical.bank_destination_and_lobby_isolation`: an earlier car in another origin lobby and an earlier car not serving the requested destination board 0 of those riders; a same-origin car ending in a different destination lobby also boards 0. Eligible-car count and actual arrival point match fixture meta exactly (position tolerance plan epsilon); onward path crosses no closed wall. The sum of snapshot elevator queues equals the actual waiting rider count, with no duplication. Single-link control retains its pre-amendment frames/events byte pins.
  - `vertical.stair_share_by_floors`: on a four-level fixture with both modes available, fixed-speed actors over seeds 1–400 have stair shares within 0.08 absolute of up1 0.50, up2 0.20, down1 0.60 and down2 0.30; up3/down3 have 0 stair choices exactly. Overrides 0/1 give 0/400 and 400/400 choices exactly. Reordering `levels[]` does not change the selected mode for any seed after matching level ids. Classification uses the committed route's vertical mode before congestion can prevent travel, not completed-trip counts.
  - `vertical.always_lift_and_fallback`: `always_lift: true` and `impaired: true` with `impaired_always_lift: true` each take 0 stair/steps legs with stair-share overrides 1; without an accessible lift path they emit the existing no-route warning and still take 0 stair legs. Non-protected controls with only the non-preferred mode available reach their goal using that mode; neither fallback nor a bank switch bypasses access restrictions.
  - `vertical.choice_restore_deterministic`: a fixture using both modes and both bank cars twice at seed 42 gives byte-identical frames/events. Restore at three fixture-meta times (queued before first boarding, riding the non-first-listed car, after alighting) reproduces frames, events, snapshots and accumulator arrays exactly; resuming consumes no extra route-choice draw. Version 7 accepted, versions 2–6 rejected. Existing determinism and wait/throughput tolerances remain unchanged.
- **Housing (R14 step 3)** (owner 2026-10-22, D1–D10, step 3).
  - **References:** §1.2 zones / places, §1.3 rule 15, §1.4 access groups, §2.3 `residential`, §5, §8, §9, §11, §11.2 placement rules, §11.4 S3, §11.5, §11.5.1.
  - **Test files:** `packages/sim-core/test/p6-housing.test.ts`, `p6-access.test.ts`, `p6-placement.test.ts`, `packages/ui/test/p6-housing-diagnosis.test.ts`.
  - **Fixtures** live in `fixtures/housing/*`, not `fixtures/plans/`, and **every room in them states its `tag`**:
    - `residential-typical.json`: ≥ 40 units on 4 levels, a corridor, a two-car lift bank in one lobby (§7.1), an exit stair, parcel room, laundry, garbage room, bike room, amenity, and street + lane entrances;
    - `open-plan-no-doors.json`, `placement-cases.json`, `access-matrix.json`, `kit-rooms.json`.
  - **Pins** are the baselines recorded on decisions.md line 4 at the step-3 gate-author commit (today `fixtures/thresholds/legacy-pins.json` and `fixtures/programmes/pins.json` as of `24c4c2e`), before any step-3 source change.
  - Tolerances: §12.
  - `housing.office_unchanged`:
    - Runs: `office-floor`, `office-floor-cafe-moved`, `typical-floor-no-entrance`, `typical-floor-single`, `arch540-a-private-offices`, `arch540-b-open-benching`, seed 1, 1 h.
    - `plan.hash`, `walkHash`, SHA-256 of frames + events, the canonical run record, and `office-floor` `encodeGaze` equal the pins.
    - The office preset: `resolveConfig` deep-equals its pin with no `residential` key, and `configHash` equals its pin.
    - `diagnose` on ARCH540 A / B and `office-floor` deep-equals its pin in every field (id, kind, text, numbers, score, order, move title and effect), **except** `moves[].action` / `manual` of moves that were `manual`; those equal the template expansions in `meta`.
    - No card has a `manual` key.
    - `ADD_ROOM`, `THRESHOLDS` and the ARCH540 A / B robustness selection (the nine, in order) equal their pins.
    - Tolerance 0.
  - `access.groups_reproduce_legacy_ladder`:
    - For every loadable `fixtures/plans/*.json` and `fixtures/housing/*.json`, every room and zone × actor classes public / occupant / invited / staff, with and without an invitation: `admits` equals `room.access ≤ actor.access` or invited.
    - `access-matrix.json`: a courier is admitted to public rooms and the parcel room only; a resident is admitted to the four new residential tags and not to `staff` rooms; a stated group array admits exactly its groups.
    - `E_ACCESS_GROUP`, `E_ZONE_OUTSIDE` and `E_ZONE_PROGRAMME` cases each return their code.
  - `residential.residents_start_at_home`:
    - On `residential-floor` and `residential-typical`, seeds 1–3, every generated resident present at the window start has its first active frame at t = 0 within ε of its unit target, and no `door_crossing` before its first departure.
    - The count present at t = 0 equals the §8 allocation exactly.
    - Each actor's drawn `entrance` and `arrive_s` equal those of the same run with `start_at_home: false`.
    - Present per hour = Σ N_r(h) ± 10 %.
  - `residential.activity_rates_match_library`:
    - Generation only, on `residential-typical`, with enough seeds that each activity's expected count is ≥ 1000.
    - Per activity, generated trips + `W_TRIP_DROPPED` = Σ of the Poisson draws.
    - Generated trips ÷ Σ_u r_a × W_a × 1[u has a fitting home interval] is within ± 10 %.
    - r_a and W_a are read from the resolved config at test time; the test holds no literal research value.
    - Visitors and couriers are checked the same way.
    - A plan with no garbage room raises `W_NO_DESTINATION` and generates no garbage trip.
  - `residential.trips_complete_at_destination`:
    - `residential-typical`, seed 1, 07:00–19:00.
    - Every generated trip whose dwell would start before the window end has exactly one `dwell` record at a `placesOf` point of a destination of its tag that admits the actor.
    - A laundry session has 3 visits, with gaps = washer / dryer time + visit dwell ± dt, and the actor at its unit target between visits.
    - Food couriers never enter a unit.
    - The generator's `events` list is `[]`.
  - `residential.parcel_room_little_law`:
    - `residential-typical`, with the mail check set to 0, so only non-[s] rates enter: parcel pickups (derived, RM-1 [v]) and parcel couriers (derived, RM-3 [v]); the dwells are A.
    - The parcel room's mean occupancy over the window = Σ λ_a × W_a (λ from the generated trips, W from the config) ± 20 %.
    - Laundry is not in this line, because its rate rests on an [s] input (RM-9).
  - `zones.programme_zone_destination_in_open_room`:
    - `open-plan-no-doors.json`: a café zone (`programme cafe-kitchen`) inside an open room with no threshold between origin and zone.
    - Every café visit's dwell point lies inside the zone polygon, and `dwell.zone` = the zone id.
    - No `door_crossing` occurs between leaving the desk and the dwell.
    - A zone with stated targets uses exactly them.
    - When the zone is full, the next nearest feasible space is used.
  - `placement.generic_rules_hand_computed` (`placement-cases.json`, axis-aligned fixtures with hand values in `meta`). Cases:
    - add-opening with and without `edgeTraffic`, both clamps, and the kind and width per programme;
    - add-places: count, positions, the same-groups host filter, and `W_TARGETS`;
    - split-space: line position, area fraction, the side toward the users, new ids, capacities and the follow-up opening;
    - grow-room with unstated targets: offset and re-derived count;
    - add-amenity(X) for one office X and two residential X, plus the residential `new-plan` fallback.

    Each `Edit[]` deep-equals `meta` (coordinates ≤ 1e-9 m) and applies with no error. The same input twice gives equal bytes.
  - `diagnosis.generic_problems_worded_by_programme` (`packages/ui`, on the `residential-typical` diagnosis from seed-1 runs):
    - each residential problem type of §11.5.1 yields ≥ 1 card with its library move texts and template;
    - no residential card text contains "desk", "desks" or "working day";
    - `encounter` cards carry no verdict;
    - no person attribute or card text names race, ethnicity or culture;
    - every move's `action` is one of the four §11.2 forms.
  - `egress.residential_origins_non_empty`:
    - On `residential-floor`, the egress row is non-empty, and its origins are exactly the `meta` unit-entry-door points and shared-room farthest points.
    - L00 origins have route lengths to the street exit point equal to the hand values ≤ 1e-6 m where `meta` marks line of sight, and otherwise ≥ the Euclidean lower bound.
    - L01 origins are listed "no exit on this level" with no distance.
  - `layout.residential_kits_clearances`:
    - On `kit-rooms.json`, every candidate of every residential kit meets every `layout.clearances_exact` clause.
    - `layout.generator_deterministic` bytes on `fixtures/layout/rooms.json` are unchanged with the lounge kit moved.
  - **Gate-author amendments due with this block.** Each is recorded on line 4, and no office clause is loosened.
    1. `thresholds.legacy_plans_unchanged` and `library.office_unchanged`: the `residential-floor` frames + events pin is **kept, re-pointed** to the legacy-equivalent config (`residential.start_at_home: false`, all residential rates 0). That reproduces the pre-step-3 population, agenda and journeys, so the pinned SHA-256 must still hold. Its `plan.hash` and `walkHash` pins stay.
    2. `library.office_unchanged`:
       - re-pin the `residential` and `mixed-use` `resolveConfig` / `configHash` (they now carry the `residential` block);
       - restrict the "non-legacy values × 2" clause to the six office runs;
       - `residential-floor` selects "all + the six residential variants";
       - its `diagnose` pin takes the same `moves[].action` exception as `housing.office_unchanged`.

       `diagnosis.trip_rates_from_library` takes the same exception for its `diagnose`-equals-pin clause.
    3. `arrivals.split_across_entrances_matches_share` and `population.residential_units_cov_rule`: restrict their whole-list assertions to anchor actors (residential visitors and couriers now join `actors`). Their meaning is unchanged, and `events` stays `[]`.
    4. `library.schema_valid`: 22 tags; `who_may_enter` non-null and schema-checked; the restated `L_READ_BY`.
    5. `diagnosis.move_templates_and_variant_cards`: `move-templates.json` gains the five placement rules, and no `manual` move remains.
    6. `synonyms.fixture_labels_reproduced`: add the `fixtures/housing/*` labels to the frozen `matchLabel` pin. Their rooms state tags, so the `resolveLabel` clause does not meet them.
    7. `metrics.residential_lift_awt`: run under the same legacy-equivalent config; the [30, 36] s and [25, 42] s bands are unchanged, so it keeps testing the lift wait model alone. The with-trips lift wait is the vertical-wait card's number vs S12, displayed and not gated.

    `fidelity.standard_equals_defaults` is relational and holds unchanged.
- Human gate: **you: legible on a real plan, incl. charts?**

**P7 — validation** (`packages/ui/test/p7-compare.test.ts` on a hand-written count sheet): `compare.occupancy_per_space_per_round_within_tol`, `compare.posture_shares_within_10pp`, `compare.hourly_main_door_within_30pct`, `compare.peak_queue_within_2`; human gates **face-valid?** and **tune**.

---

## 14. Phase plan and ownership

**Phase 6 vertical correction scope (owner 2026-10-24; implementation requested 2026-10-25):** §7.1 in `sim-core/src/actor/{fsm,route}.ts`, a pure `src/actor/verticalChoice.ts` helper if needed, `src/movement/{elevator,steering}.ts`, `src/{config,sim,index}.ts`, and `src/record/keyframe.ts`; explanatory represented-level wording in `ui/src/app/*`. No new plan field, programme model or character behaviour. Spec OK → gate-author commit of `p6-vertical-choice.test.ts` and its fixtures, plus the v7 assertion amendment → recorded baseline → build → independent gate-author audit of any affected legacy byte pins → recorded pin baseline → fresh gate-run. The coder never edits these gate files or pins. UI plan/axonometric graphic integration uses the existing Phase 6 visualization scope and must continue to show real recorded results; mockup people and example metrics are not simulation evidence. The owner's legibility gate stays open.

**Scope addition, R14 step 3 (housing)** (owner 2026-10-22, D1–D10, step 3). It comes after the design phase (owner order 2026-10-23).
- **Sim-core.** New files: `src/plan/{zones,places,access}.ts` and `src/population/residential.ts` (the generation rule and sub-streams). Edits:
  - `src/plan/{schema,loader,planEdits}.ts`;
  - `src/programmes/{types,residential,office,shared,validate,library,labels}.ts`;
  - `src/population/{generator,occupancy,presets,populationHash}.ts`;
  - `src/events/manager.ts` (trip gate, zone destinations);
  - `src/actor/route.ts` (`admits`);
  - `src/metrics/design.ts` (egress origins, lift waits by population);
  - `src/config.ts` (the `residential` block and `E_CONFIG_RESERVED`);
  - `src/index.ts`.
- **UI.**
  - `ui/src/app/diagnosis/{derive,compare}.ts`: problem types; `manual` retired.
  - `ui/src/whatif/templates.ts`: the five rules; `matchLabel` aligned with `resolveLabel`.
  - `ui/src/whatif/suggest/*`: zones; R filtered by groups; this is stage S3.
  - `ui/src/app/design/*`: flows and lift waits by population.
  - `ui/src/ab/robustness.ts`: the six variants.
  - The library panel.
- **Process.** Spec OK → gate-author commit of the §13 "Housing" block, its fixtures and amendments 1–7, recorded on line 4 → build → fresh gate-run.

| phase | package · files created | owner |
|---|---|---|
| 1 Plan model + static metrics | `sim-core/src/plan/{schema,loader,synonyms,targets}.ts`, `src/spatial/{grid,graph,vertical}.ts`, `src/metrics/static.ts`, `src/index.ts`; `fixtures/plans/*.json` (7) ; `tools/rhino/plan_analyzer.py` (Rhino MCP stub: labels → tags, areas, occupant load, doors, entrance inference) | coding agent; analyzer stub: Yeony + coding agent |
| 2 Single actor + recorder + worker | `sim-core/src/{rng,clock,sim,protocol}.ts`, `src/actor/{fsm,route,dwell}.ts`, `src/record/{log,events,keyframe,runRecord}.ts`; `ui/src/worker/{simWorker,simWorker.entry,workerClient}.ts`, `ui/src/debug/DebugView.tsx`; eslint config | coding agent |
| 3 Population & events | `sim-core/src/population/{scenario,presets,occupancy,generator,schedules}.ts`, `src/events/{manager,planned,types}.ts`, `src/events/scheduler.ts` (v2, stub throwing `E_V2_NOT_BUILT` behind the toggle) | coding agent |
| 4 Crowd & vertical | `sim-core/src/movement/{steering,density,doors,stairs,elevator,service}.ts`, `src/encounter/{detector,codes}.ts` | coding agent |
| 5 Metrics | `sim-core/src/metrics/{simulated,residential}.ts`, `src/syntax/{vga,graphDepth}.ts`; `ui/src/runset/{db,aggregate}.ts`, `ui/src/analysis/{vgaWorker,vgaWorker.entry}.ts`; gate fixtures `fixtures/syntax/*` | coding agent; gate fixtures `fixtures/syntax/*`: test agent (gate-author, `8eeabbe`) |
| 6 Visualisation | `ui/src/layers/*` (incl. `{heatmap,flow,congestion,interaction,syntaxOverlay,grid,plan,actors}.ts`), `ui/src/charts/*`, `ui/src/replay/{Timeline,Replay}.tsx`, `ui/src/ab/*`, `ui/src/export/*`, `ui/src/{app,view}/*`; edits `ui/src/main.tsx`, `ui/index.html`, `ui/src/worker/simWorker.ts` (owner 2026-10-18, question (o)); audit item 7 fix only: `sim-core/src/record/keyframe.ts` (v5, served goal) and the restore path in `sim-core/src/sim.ts` / `actor/*` (decisions.md 2026-10-17). **Scope addition, owner 2026-10-18** (built during Phase 6 after the rework, before the re-asked human gate): behaviour items 1–4 + hybrid (§2.1 `intermediate.*`, `lunch`, `visitor.wait_s`, `hybrid`; §2.4 `weekday`, `hybrid`; §8 desk assignment, day multiplier, noon dip; §9) in `sim-core/src/{config,index,protocol}.ts`, `src/population/*`, `src/events/*`, `src/actor/*`, `src/sim.ts` and `src/record/keyframe.ts` (v6 only if new keyframed state forces it); a 3D browser view of the plan in `packages/ui` (files recorded by the builder); P6 rework design metrics (pure metric computation, e.g. `metrics/design.ts`) in `sim-core/src/metrics/*` (owner 2026-10-18, rework format row); real-plan fixtures `fixtures/plans/arch540-a-private-offices.json` (A, 91 desks), `arch540-b-open-benching.json` (B, 268 desks) (renamed 2026-10-20 in `3a02ed0` from `arch540-fit-b-private.json` / `arch540-fit-a-open.json`: the A / B labels were swapped against the owner's PDF; decisions.md row "ARCH540 A / B label correction"); desk policy (owner 2026-10-20: §2.5 `desk_policy`, §2.1 `desk.hot_desk_score`, §8) in `sim-core/src/{config,index}.ts` and `src/population/*` (incl. `deskScore.ts`), its UI switch `ui/src/runset/deskPolicy.tsx` with hooks in `ui/src/app/App.tsx` and `ui/src/ab/AbView.tsx` (built in `7cdc0d1`). **Scope addition, owner 2026-10-20, gaze** (§2.7, §11.1): `sim-core/src/metrics/gaze.ts` (helpers `src/metrics/gaze*.ts`), `src/config.ts` (`gaze` block; left out of `config.hash`), `src/index.ts`, `src/protocol.ts` (`gaze` message), `src/plan/schema.ts` (`obstacles[].height_m`); the read-only observer in `ui/src/worker/simWorker.ts`; G / E layers, elevations, first-person view and checks in `ui/src/layers/gaze*.ts`, `ui/src/view3d/*`, `ui/src/gaze/*` (files recorded by the builder); `height_m` 1.2 m on the ARCH540 pods, cabinets, planters and the reception screen, as the mockup (changes both plans' `plan.hash`; builder records the list); the builder measures and records the gaze pass's wall time on ARCH540 B. Gate tests `packages/sim-core/test/p6-gaze.test.ts` + `fixtures/gaze/*` are written and committed by the test agent (gate-author) and the commit recorded **before** the build (`668c7d9` predates these lines). **Scope addition, owner 2026-10-20, elements** (§1.2, §7, §11.1, §11.2), in two stages: **E1** element model + tier 1 — `sim-core/src/plan/{schema,loader,elements,variant}.ts`, `src/spatial/grid.ts` (blocking segments, blocking-only filter), `src/population/generator.ts` (perch filter), `src/metrics/gaze*.ts` (τ, segment faces), `src/metrics/gazeStore.ts`, `src/index.ts`, `src/protocol.ts` (`gaze_samples`); `ui/src/analysis/{gazeWorker,gazeWorker.entry}.ts`, `ui/src/analysis/vgaWorker.ts` (blocking filter), `ui/src/worker/simWorker.ts` (posts the store), `ui/src/whatif/*` (palette, draw / edit tool, property panel, tier badge), `ui/src/ab/*` (variant vs base, Δ map), `ui/src/runset/db.ts` (variants store); **E2** tier 2 (owner 2026-10-22, tier 2; replaces "the quick-look / run-set path for an applied variant (UI only)") — `sim-core/src/plan/{planEdits,variant}.ts`, `src/geom.ts` (polygon difference / union / split, vertex insertion), `src/population/populationHash.ts`, `src/index.ts`; `ui/src/whatif/{planTools,templates,pairing}.ts(x)`, `ui/src/whatif/{model,run,WhatIf}.tsx?` (stated-file substrate, tier-2 jobs), `ui/src/runset/aggregate.ts` (paired difference), `ui/src/app/diagnosis/{derive,compare}.ts` (`MoveAction` templates, card statuses), the Jobs panel entries. Gate tests `packages/sim-core/test/p6-plan-edits.test.ts`, `p6-whatif-tier2.test.ts`, `packages/ui/test/p6-whatif-tier2.test.ts`, fixtures `fixtures/plan-edits/*` by the test agent (gate-author), commit recorded on decisions.md line 4 before the build; the builder records the tier-2 quick-look wall time on ARCH540 B (12 h, seed 1). The builder measures and records the store size and re-gaze wall time on ARCH540 B, 12 h, seed 1. Gate tests and fixtures by the test agent (gate-author), commit recorded before the build (row "Gaze process: gate-author commit before the build"). **Scope addition, owner 2026-10-22, D1–D10, step 1 (R14 part 1: thresholds, grade levels, exits, counting lines, import, analyzer)** — sim-core `src/plan/{thresholds,schema,loader,variant,planEdits}.ts`, `src/spatial/{grid,graph}.ts`, `src/actor/route.ts`, `src/movement/{doors,stairs}.ts`, `src/metrics/{countLines,design,gaze*}.ts`, `src/index.ts`, `src/protocol.ts`; ui `ui/src/import/*` (import entry, error list), `ui/src/worker/simWorker.ts` (count-line observer on `done`), `ui/src/layers/{plan,countLines}.ts`, `ui/src/view3d/*`, `ui/src/analysis/vgaWorker.ts`, `ui/src/app/design/*` and `ui/src/app/diagnosis/*` (egress, kind nouns), `ui/src/whatif/*` (threshold kind and count-line edits); `docs/plan-format.md`; `tools/rhino/{plan_analyzer,thresholds}.py`. Gate tests `packages/sim-core/test/p6-thresholds.test.ts`, `p6-countlines.test.ts`, `packages/ui/test/p6-import.test.ts`, `tools/rhino/test_thresholds.py` and fixtures `fixtures/thresholds/*` (`loader-cases`, `threshold-cases`, `opening-pinch`, `steps-ramp`, `two-grade`, `countline-frames`, `import-errors/*`), `fixtures/rhino/*`, with the pins computed on the pre-build HEAD, by the test agent (gate-author); commit recorded on decisions.md line 4 before the build. Steps 2–4 (programme library, zones, access groups, populations; D2, D3, D6–D9) are later amendments, not this scope. **Scope addition, owner 2026-10-22, D1–D10, step 2 (R14 part 2: programme library skeleton).** Sim-core: the new `src/programmes/{types,library,office,residential,retailFood,shared,service,validate,labels}.ts`; edits to `src/plan/{synonyms,schema,loader}.ts`, `src/population/{presets,schedules,occupancy}.ts`, `src/config.ts`, `src/metrics/{purpose,design}.ts` (egress origins), `src/index.ts`. UI: `ui/src/app/design/{thresholds,model,findings}.ts`, `ui/src/app/diagnosis/derive.ts`, `ui/src/ab/robustness.ts`, `ui/src/app/Glossary.tsx`, `ui/src/import/*` and the plan-load path (the `W_SYNONYM_AMBIGUOUS` list and the one-time choice), a read-only "Programme library" panel (values with provenance; skeleton records marked "not simulated yet"). No movement, event, generator or keyframe change. The test agent (gate-author) writes the gate tests `packages/sim-core/test/p6-library.test.ts`, `p6-synonyms.test.ts`, `packages/ui/test/p6-library-diagnosis.test.ts` and the fixtures `fixtures/programmes/*` (`pins.json`, `collision-cases.json`, `library-invalid/*`, `rm-sources.json`), with pins on the step-1 PASS HEAD. The commit is recorded on decisions.md line 4 before the build. The step-1 gate files stay unchanged and must still pass. **Scope addition, owner 2026-10-22, suggest layouts (§11.4), in stages:** **S1** (after the step-1 build, because keep-clear reads threshold kinds; office tags) — sim-core `src/layout/{kits,generate,clearance}.ts`, `src/index.ts`; ui `ui/src/whatif/suggest/{run,rank,record,SuggestPanel}.ts(x)`, `ui/src/app/diagnosis/derive.ts` (the "layout not drawn" line and the `suggest-layouts` move), `ui/src/whatif/*` ("Furnish by rule", `origin.suggest`), the Jobs entries; gate tests `packages/sim-core/test/p6-layout.test.ts`, `packages/ui/test/p6-suggest.test.ts` and `fixtures/layout/*` by the test agent (gate-author), commit recorded on decisions.md line 4 before the build. **S2** (with step 2): the kits move into the library entries (§11.5), values unchanged (`layout.generator_deterministic` bytes equal). **S3** (with step 3): programme zones as spaces, residential kits, access groups in R, the exposure-sensitive set from the library `exposure` field. **S4** (with step 4): retail / food kits. Layer 1 later makes `use` live and must keep "use this layout" = the candidate's edits. **Scope addition F1, owner 2026-10-23, fidelity dial** (§2.4 stress overlay, §2.8, §5 stage rule, §11.6), after suggest layouts: `ui/src/fidelity/{levels,stages,meter,wording}.ts`, `ui/src/runset/cache.ts` (per-seed store), the run-bar level selector, Jobs-panel stage text, stage hooks in `ui/src/app/design/seedSet.ts`, `ui/src/ab/*`, `ui/src/whatif/*`, `ui/src/whatif/suggest/*`, `ui/src/gaze/*`; `ui/src/scenario/stress.ts` (overlay table + UI chip). No sim-core change. Process: spec OK → gate-author commit of `packages/ui/test/p6-fidelity.test.ts` + `fixtures/fidelity/*` recorded on decisions.md line 4 → build → fresh gate-run | coding agent; gaze and elements gate tests: test agent (gate-author); legibility gate (on the arch540 fit A / B plans, and "legible" on a variant): Yeony |
| 7 Validation & calibration | `tools/validation/count-sheet.csv` (template per brief §5), `docs/validation/{protocol,results}.md`, `ui/src/compare/*.ts` | count sheet + face-validation: Yeony; compare: analysis agent; config edits: agent proposes, Yeony approves |
| 3-v2 Scheduler (after Phase 7 "tune: yes") | `sim-core/src/events/scheduler.ts` filled in; toggle A/B test `events.v2_toggle_same_seed_delta_reported` | coding agent; face-validation: Yeony |
| 8 Product | `tools/rhino/plan_exporter.py` (GH / Rhino full exporter), massing-tool exporter, run versioning, tab integration | Yeony + coding agent |

Each phase (from Phase 5): test agent writes and commits the gate tests from §13 → coding agent builds against them without editing them → test agent runs the gate in a separate session → pass is recorded in `docs/04-decisions.md` before the next phase starts.

---

## 15. Deferred items, settled

1. **PRNG**: xoshiro128\*\* seeded by splitmix32, six named streams (§5); exact 32-bit arithmetic in JS, four-word state fits keyframes; mulberry32 rejected for its 2³² period at 8 h × 1000 actors.
2. **`seek`**: UI-side scrub inside a 600 s ring buffer; worker re-simulation from the nearest 60 s keyframe beyond it; byte-identical resume is a gate (§3.2).
3. **Coordinate convention**: metres, Rhino world XY, Z-up, string level ids, origin unchanged (§1.1).
4. **Massing-tool stack: open.** Assumed Vite/React with a ground-floor export; Phase 8's exporter is specified only as "emits plan.json per §1"; nothing in Phases 1–7 depends on it.
5. **Sign objects in plan.json: deferred to a later owner decision** (owner 2026-10-20, gaze). v1 has no `signs[]` field; seeking scans the horizon (§2.7 `gaze.seek`). The aimed seeking kernel (centre on the sign, σ_v 4°, σ_h 10°, when the sign is within the ±60° cut, its visibility catchment area and line of sight; research H3–H5, S1) and a per-sign score (research S5) come with that field.
6. **"Expected noticings": deferred to a later owner decision** (owner 2026-10-20, gaze). Use one, not both: Xie's detection probabilities (research S2: 0.38 open / 0.75 confined) or the seeking kernel's share on a sign; the probabilities already include the gaze people used (research §H.3).
7. **Element `use` semantics (tier 3): deferred to the Layer 1 spec** (owner 2026-10-20, elements; Layer 1 decision note `owner-decision-layer1-people.md`). Layer 1 decides how `seat` / `counter` / `gathering` attract, hold and group people, and how a `use` element relates to `targets[]` of type `seat` / `counter` (generate targets, or replace them). Until then `use` is stored, hashed and shown only.
8. **Threshold defaults** (owner 2026-10-22, D1–D10, step 1): half wall 1.1 m; glazed see-through full height; ramp 1:12 and `speed_factor` 0.9; steps length 1.6 × rise; the 0.3 m minimum inferred opening — all **A**, ramp speed pending Researcher B (D5). VGA stays footprint visibility, so glazed and half thresholds block it, as glazed elements do.
9. **Counting lines** (owner 2026-10-22, D1–D10, step 1): thresholds counted from `door_crossing` records, drawn lines from recorded frames by the §11 side rule; both read-only, so no log changes. Drawn lines live in `plan.json` (`count_lines[]`), outside `walkHash`, so adding one is `sim_tier` 1 and is counted by re-run.
10. **Own plans (R14) part 1** (owner 2026-10-22, D1–D10, step 1): import of a plan.json in the documented format (§11.3); DXF / IFC import stays out. Programme library, programme zones, access groups and populations (D2, D3, D6–D9) come as steps 2–4, each its own amendment (D10 order: steps 1 + 2, then 3 + 4, then R9 and Layer 1). §15.4 (massing-tool stack) stays open.
11. **Layout generator and suggest layouts** (owner 2026-10-22, suggest layouts; §11.4): the baseline furnish is the rule-picked candidate 0, an explicit action on the stated file, never a load default, and never reads a run; suggestions are ranked by the simulation and never auto-applied; the enumeration is deterministic with no random draw; all kit and clearance values **A**.
12. **Programme library, step 2** (owner 2026-10-22, D1–D10, step 2; §11.5): office is the only fully populated entry. The other four hold today's active tag records plus skeleton values (`read_by: []`). Steps 3–4 activate them (residential trips, zones, access groups D3, populations D7, generic moves D9), each through spec → gate-author → build → gate-run. Reserved and empty in step 2: `who_may_enter` (D3) and `decision_points` (Layer 1 / Layer 2, decisions.md row "Owner direction 2026-10-22: rate-anchored AI choices"). The library is code. A user-editable library and its `library_hash` in the run config are later (§2.6 rule). Legacy synonym patterns are frozen. The numbered suffix and the skeleton senses become active with their entries.
13. **Housing, step 3** (owner 2026-10-22, D1–D10, step 3).
    - **Settled by A:**
      - residents start at home;
      - trips are placed at generation, and dropped trips are reported;
      - residential dwells are constants, and the parcel visit is 60 s;
      - hour-band profiles;
      - the courier blend 60 / 30 / 10, with both extremes as robustness variants;
      - `place_m2`;
      - kit and add-amenity sizes;
      - the egress "farthest point" read as the cell with the longest route to the nearest exit (owner 2026-10-24 answer (3));
      - `Move.manual` retired.
    - **Reserved, not built:** behaviour scenarios (households, gatherings, schedules, personal space, facility needs). No race, ethnicity or culture attribute (owner 2026-10-24).
    - **Later:** in-suite activity (D6); tenant groups, retail / food populations and per-population entrances (step 4); residential encounter benchmarks (none sourced).

---

## 16. Validation plan summary (brief §5, authoritative)

Tier 1 = the P2/P4 literature gates re-run on the reference plan. Tier 2 = one observer, one office building, ≥ 3 days, 8 hourly rounds/day per brief §5 (circuit with S37/S38 codes + queue lengths, then the main door; ≈ 36 person-hours); its plan.json is the reference fixture; the sim's snapshot ticks (§2.6) are aligned to the circuit. Compare pairs: occupancy per space per round, posture-code shares, hourly main-door count, peak-hour queue length (08:00, 09:00, 12:00), tolerances §12. Tier 3 = Yeony face-validates the office 09:00 lobby and the residential 17:00–19:00 lobby + parcel room replays; residential is tier 3 only in v1. (owner 2026-10-22, D1–D10, step 3) From step 3 the residential lobby and parcel-room replay contains parcel pickups, couriers and visitors. Tuning edits run config only; "model wrong" returns to the decision maker and reopens only the affected phases.

---

## To record in decisions.md

- **Brief vs diagram conflicts, brief chosen**: (a) `02-build-process.mermaid` P5 still lists "chance encounters / person-hour" as a deliverable — spec demotes it to secondary (brief §5); (b) `fixtures/plans/README.md` states corridor-pinch throughput 0.8–1.2 p/s — spec uses 2.0–2.25 (brief §5 gate revisions); (c) appendix contract 1 has access classes `public/staff/private` — spec uses the brief's four classes `public · occupant · invited · staff`; P3 gate "visitor never enters private" is read as "rooms with access occupant or staff, without invitation"; (d) `CLAUDE.md` elevator "interval/2" → spec uses 0.5–0.6 × interval, default 0.55 (brief §5); (e) review-log loop 2 #20 stair 0.6–0.8 m/s → 0.48 (brief §5).
- **Settled by the Architect (assumptions)**: §15 items 1–3; `record_every_steps` 5; density grid 1.0 m over a 3 × 3 block; snapshot tick at minute 07:30; `travel_s_per_level` 1.5 s; elevator interval 25 s office / 60 s residential; `p_recruit` 0 (v1) / 0.10 (v2); `impaired_share` 0; `other` tag, `waiting-area` zone tag; auto-target lattice offset 0.6 m; default queue strip 1.0 × 6 m; dwell-per-visit and intermediate-trip values marked A in §2.1; mixed-use entrance shares 0.6 / 0.3 / 0.1; transient-room sanity band ± 50 %; reception peak queue k = 3 (retired 2026-10-17, see §13 P4); "interacting" = stationary pair in any encounter kind.
- **New fixtures**: `typical-floor-no-entrance`, `no-entrance`, `office-floor-cafe-moved`, `syntax/office-floor.depthmapx.csv`, `logs/synthetic-3-actor.json`.
- **Phase added**: "3-v2 Scheduler" after Phase 7 and before Phase 8 (brief §3: build v2 after the calibratable part is calibrated); Phase 3 ships `scheduler.ts` as a throwing stub so the toggle exists from the start.
- **Determinism scope**: byte-identity promised within one engine (V8) and one build; cross-engine not promised.
- **Thresholds amendment (owner 2026-10-22, D1–D10, step 1), assumptions**: §15 items 8–10; new fields kept as stated so legacy hashes hold (§1.3 rule 13); egress card keeps desks where desks exist (ARCH540 unchanged), all dwell places elsewhere; imported plans persisted in IndexedDB by `plan.hash`; analyzer gate needs Python 3 (stdlib) at gate-run; steps / ramp reuse the stair hold (keyframe v6).
- **Programme library amendment (owner 2026-10-22, D1–D10, step 2), assumptions**: §15 item 12; collision rule steps 3–5 (context by office-anchor vs unit room counts on the level; majority, ties → legacy; first non-office sense in entry order); `W_SYNONYM_AMBIGUOUS` beside the plan, never in `plan.warnings`; the one-time choice stored as a plan-level `synonyms` entry; residential "Office" / "Café" → `other` in step 2; legacy synonym patterns frozen, numbered suffix on skeleton patterns only; `library_hash` outside config, plan and run-record hashes; diagnosis takes resolved-config values for sim-read rates and library values for the rest; mixed noun "desks and units"; unit purpose label "to home"; robustness selection by `applies_to`; both parcel-room dwell values kept until step 3; `legacy: true` gates which records may reach a run; `PURPOSE_LABEL` stays the office table; `planEdits.ts` / `templates.ts` keep `matchLabel` until step 3.
- **Suggest layouts (owner 2026-10-22, suggest layouts), assumptions**: §15 item 11; the owner's "it will be based on sim simulation?" read as baseline by rule + simulation-ranked suggestions (pending the owner); baseline furnish is an action on the stated file, not a loader default; "seeded" replaced by a deterministic enumeration with no random draw; kits with `use` elements (café, meeting, lounge, reception) are `tier` 3 for now (owner question parked; alternative `use: "none"` until Layer 1); target `modify` may set `point` / `heading_deg` (clarification of §11.2); equal place counts per space; the new "layout not drawn" flag; every clearance and kit size, `max_candidates` 6 and the top 3 are **A**, no code width cited until verified; the `suggest-layouts` `MoveAction` form beside `Move.manual`, settled with step 3.
- **Housing amendment (owner 2026-10-22, D1–D10, step 3), assumptions:**
  - §15 item 13;
  - the `residential` config block is absent for office;
  - legacy `dwell_per_visit` parcel 120 s / amenity 45 min kept for the office hash;
  - zone tie rule (rooms before zones);
  - the `enclosed` list;
  - add-places host rule;
  - new problem kinds only for programmes that list them;
  - the office diagnosis change limited to `manual` → template move actions;
  - laundry kept out of the Little's-law line (orchestrator reading, row "Step-3 (housing) spec draft ready");
  - lift-wait band kept under the legacy-equivalent config.
- **Open**: massing-tool stack and ground-floor export (§15.4); Kladek gate band stated as 0.61 ± 10 % (0.55–0.67) rather than the brief's descriptive 0.6–0.7 — owner to confirm; NECB 2011 vs 2020 dwelling density check and the other research gaps remain as listed in decisions.md.
