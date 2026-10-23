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
- `synonyms: { [pattern: string]: ProgrammeTag }` (opt) — plan-level label→tag table merged *over* the preset table (§1.4)
- `levels[]`, `rooms[]`, `zones[]`, `targets[]`, `obstacles[]`, `doors[]`, `entrances[]`, `service_points[]`, `vertical_links[]` (all req; arrays may be empty where the loader rules allow)

**Every entity below carries `level: string` (req) and `id: string` (req, unique within its array).**

`levels[]`
- `id`, `name?` · `elevation_m: number` (req) · `floor_to_floor_m: number` (req if any stair link lacks `rise_m`)
- `kind: "ground"|"typical"|"parkade"|"roof"` (req) — exactly one or zero levels may be `"ground"`

`rooms[]`
- `polygon: [x,y][]` [m] (req, ≥ 3 vertices)
- `label: string` (opt, raw Rhino text) · `tag: ProgrammeTag` (req; the analyzer fills it from `label` via synonyms)
- `area_m2: number` (opt; derived from the polygon; if present must match within 2 %, else loader error)
- `capacity: integer` (opt; default ⌊area / ρ_tag⌋ from the NECB density in §8, T9)
- `access: AccessClass` (opt; default by tag, §1.4) · `is_circulation: boolean` (opt; default by tag) · `bookable: boolean` (opt; default by tag)
- `unit: { bedrooms: integer ≥ 0 }` (req when `tag = "unit"`; studio = 0 bedrooms) — population by the CoV EMG rule, §8 (T10)
- `density_m2_per_person?: number` · `ceiling_m2_per_person?: number` (opt; per-room overrides of the §8 defaults)

`zones[]` — sub-room areas events and queues refer to
- `polygon` (req) · `room: string` (opt; derived by centroid containment) · `tag: ZoneTag` (req) · `capacity: integer` (opt)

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

`entrances[]` — arrival/departure points of the run
- exactly one of `door: string` | `vertical_link: string` (req)
- `kind: "street"|"parkade-elevator"|"loading"|"elevator"|"stair"` (req) — `elevator`/`stair` kinds are only legal on a plan with no ground level (typical floor)
- `arrival_share: number` [0..1] (req; shares sum to 1 ± 1e-6 over the entrances on the levels in the run; the scenario may override)

`service_points[]`
- `target: string` (req, type `counter`) · `servers: integer ≥ 1` (req)
- `service_time: { dist: "const"|"exp"|"lognormal", mean_s: number, sd_s?: number }` (req)
- `queue_zone: string` (opt; a zone tagged `queue-line`; default: a 1.0 m-wide strip 6 m long behind the counter, **A**) · `queue_capacity: integer` (opt)

`vertical_links[]`
- `type: "stair"|"elevator"` (req)
- `stops[]: { level: string, point: [x,y], zone?: string }` (req; exactly 2 for a stair, ≥ 2 for an elevator; every `point` must lie inside a room on its level — "located on both levels". Exception (decisions.md 2026-10-17): on a plan with no `"ground"` level a stair or elevator may have **one** stop — the link continues to floors outside the plan; a one-stop stair takes `rise_m` from `stair.rise_m`, else the stop level's `floor_to_floor_m`, else `E_LINK`. On a plan with a ground level a one-stop link is still `E_LINK`)
- `stair: { rise_m?: number, length_m?: number, width_m: number }` (req for stairs; `rise_m` default = |Δelevation| of the two stops; `length_m` default = 1.6 × rise, **D**, appendix)
- `elevator: { interval_s: number, car_capacity: integer, door_open_s: 2, door_close_s: 3, board_s: 1.2, alight_s: 1.0, travel_s_per_level: 1.5 }` (req for elevators; the four timing defaults are S12; `travel_s_per_level` is **A**; `interval_s` default from preset §2.3)
- `exit: boolean` (opt, stairs only, default true) — an exit stair is a legal typical-floor entrance

### 1.3 Loader rules (every rule is a P1 test, §13)

1. Every entity has a `level` that exists in `levels[]`; else reject with `E_LEVEL`.
2. Room boundaries are impassable except along door segments. Two rooms are adjacent iff they share a boundary edge within ε; a door whose segment is on a shared edge links them.
3. **Entrance rule**: a plan must have ≥ 1 entrance **or** ≥ 1 vertical link; else reject with `E_NO_ENTRANCE`.
4. **Typical-floor rule**: if no level is `"ground"` and `entrances[]` is empty, the loader creates one entrance per elevator (`kind: "elevator"`) and per exit stair (`kind: "stair"`), arrival shares = preset stair-vs-lift share for the run (§2.3), normalised. Elevator-kind arrivals are released in batches ≤ `car_capacity` every `interval_s` (decisions.md 2026-10-16). Lobby scenes are skipped when no ground level exists.
5. Each entrance implies an `outside` graph node attached to its door or link.
6. Door `rooms` derived by containment; a door touching only one room on the ground level gets `b = "outside"`; a door touching one room on another level is `E_DANGLING_DOOR`.
7. Targets auto-generated when absent (rule in §1.2); `capacity` derived from density when absent.
8. Residential `unit` rooms are anchors with population 2 + 1 × (bedrooms − 1), studio 1 (T10).
9. A `label` with no synonym match → `tag: "other"` plus a loader warning listing the label; `other` is passable, access `occupant`, no targets (**A**).
10. **Elements kept as stated** (owner 2026-10-20, elements): the loaded plan keeps each `obstacles[]` entry **exactly as stated** (no default written into it); defaults are resolved in a derived view (`resolveElement`, `sim-core/src/plan/elements.ts`) that every reader uses. So `plan.hash` of a plan changes only when its file changes. Ids are unique within `obstacles[]` (existing rule).
11. **Element fields** (owner 2026-10-20, elements): `band_m` / `transmission` / `capacity` stated without the matching `see_through` / `use` → `E_ELEMENT_FIELD`; geometry rules `E_ELEMENT_GEOMETRY`, `E_ELEMENT_OUTSIDE` and warning `W_PASSABLE_LOW` as §1.2. Rules 10–11 are P6 gate lines (§13).
12. **The stated file is the edit substrate** (owner 2026-10-22, tier 2). A plan edit (§11.2) is applied to the plan **as stated** (the JSON the user opened, kept by the UI as `rawPlan`; rule 10 already keeps elements as stated), and the result is loaded with `loadPlan`. The loaded `Plan` is never edited for a plan edit, because it cannot tell a stated field (e.g. ARCH540 café `capacity: 22`) from a derived one (`area_m2`, default `capacity`, door `rooms`, auto targets, promoted entrances). So the applied plan equals `loadPlan` of its exported file by construction.

### 1.4 Vocabulary (brief §5; lists are A unless cited)

`ProgrammeTag` (office): `lobby reception open-plan cellular meeting cafe-kitchen print-aux wc corridor stair elevator-lobby` (meeting: S37 S38; print-aux: S16 "aux"). Residential adds `parcel-room amenity unit`. Mixed-use adds `retail parkade-lobby loading`. Spec adds `other` (**A**).

`AccessClass`: `public · occupant · invited · staff` ([APM] §III.A; four-way split **A**). Rule: an actor may enter a room iff `room.access ≤ actor.access`, or the actor holds an invitation for that room (visitor-via-reception, [APM] §IV A).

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

Synonym table shape: `{ "^(open ?plan|workstations?|office)$": "open-plan", … }` — keys are case-insensitive regular expressions matched against the trimmed label; first match wins in file order; the preset table ships in `packages/sim-core/src/plan/synonyms.ts`.

---

## 2. Contract 2 — run config

JSON, versioned, `config_version: "1.0"`. Every field has a preset default; a designer edits only `scenario`, `population` and `overrides`. Values cite brief §5 unless noted.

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

### 2.4 `scenario`
`{ day_type: "weekday"|"saturday"|"sunday", weekday: "mon"|"tue"|"wed"|"thu"|"fri" (default "wed"), window: {start_s, end_s} (seconds from 00:00, default 25200–68400 = 07:00–19:00), occupancy_fraction: number (default 1.0; the [OBS] surge sweep multiplies it), levels_in_run: string[] (ground + N typical), arrival_share: {[entrance_id]: number} (overrides plan defaults, must sum to 1), population_surge: number (default 1.0), hybrid: boolean (default false) }`.

- `weekday` (owner 2026-10-18): the day of a `day_type` "weekday" run; ignored on saturday / sunday. It selects the office day multiplier (§8): pre-hybrid `office_reshape.mon/fri` (Tue–Thu × 1.0), with `hybrid` on the §2.1 `hybrid` multipliers. Default "wed" (**A**): a Tue–Thu default leaves every pre-hybrid run as it was before `weekday` existed (× 1.0), and Wednesday is the midweek day whose hybrid multiplier (1.15) is sourced; choose "tue" for the hybrid peak day, "fri" for the low day.
- `hybrid` (owner 2026-10-18): on = the §2.1 `hybrid` scenario for office anchors (office preset; the office rooms of mixed-use; ignored for residential anchors): `k_meas` 0.34 / 0.60 and the hybrid day multiplier of `weekday`. Being part of the scenario, a hybrid side and a non-hybrid side are refused by A/B, and so are two sides with different `weekday` (§13 P6 `ab.requires_same_scenario`).

### 2.5 `occupancy` (§8)
`{ density_source: "necb2020" (T9), schedules: { [tag]: { weekday: number[24], saturday: number[24], sunday: number[24] } } (NECB A/C/B/G/H defaults, T9; DOE office alternate T7), office_reshape: {peak_hours: [14,16], mon: 1.05, fri: 0.85} (T14; `mon` / `fri` applied by `scenario.weekday`, §8; `peak_hours` not built in v1, deferred to P7 calibration), k_meas: {default: 0.41, peak: 0.68} (S15) | {cellular: 0.55, open: 0.8} (T14 alternative) | {default: 0.34, peak: 0.60} (hybrid alternative with its day multipliers, selected by `scenario.hybrid`, §2.4, §2.1 `hybrid`), k_user: {[room_id]: number} (default 1.0), desk_policy: "assigned"|"hot-desk" (default "assigned"; which desk an office-anchor occupant takes, §8, §2.1 `desk.hot_desk_score`; owner 2026-10-20), ceiling_source: "ashrae62.1" (T5), import?: { format: "energyplus", peak_people_per_m2, fractions: number[24] | number[8760] } }`.

### 2.6 Run control
`{ seed: uint32 (req), dt_s: 0.1, duration_s: number (default = window length), record_every_steps: 5 (= 0.5 s frames, **D**), batch_frames: 20, keyframe_every_s: 60, snapshot_every_s: 3600 (= hourly rounds, S37), snapshot_offset_s: 450 (minute 07:30 = midpoint of the 00–15 circuit, **D**), event_manager: "v1"|"v2" (default "v1"), headless: boolean, density_cell_m: 1.0 (**A**), walk_cell_m: 0.25..0.5 (default 0.5), vga_cell_m: 1.0 }`.

Config hash = SHA-256 of the canonical JSON (sorted keys, no whitespace) of the resolved run config **with `run.seed` left out**, so runs of one config over N seeds share a hash; stored in the run record as `config.hash`, with the seed in its own field `seed` (§4) (owner 2026-10-18, question (j) option 1). The `gaze` block (§2.7) is also left out (owner 2026-10-20, gaze): gaze is read-only and changes no byte of the log (§11.1), so a gaze parameter must not split run sets or invalidate cached runs (unlike `occupancy.desk_policy`, which changes the log and so rehashed every config); the gaze output carries its own `gaze_hash` = SHA-256 of the canonical JSON of the resolved `gaze` block, and adding the block with its defaults changes no existing `config.hash`.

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
- `frames { t0_s, count, buffer: Float32Array (transferred) }` — layout §3.1
- `keyframe { index, t_s, state: ArrayBuffer (transferred) }` — full serialised sim state (§3.2)
- `events { t0_s, t1_s, records: EventRecord[] }` — every `batch_frames` frames
- `snapshot { t_s, codes: Uint8Array (per actor, §10), per_space: {room_id: counts}[], queues?: {[id]: number} (absent key = 0, §10), visiting?: number[][], chatting?: number[][] (actor-id groups, §10) }` — every `snapshot_every_s` (optional fields: owner 2026-10-18, questions (d), (n))
- `accumulators { which, t_s, buffers: {name: Float32Array} }` (transferred copies)
- `progress { t_s, steps_per_wall_s }` · `seeked { t_s }` · `done { runRecord }` (§4) · `error { code, message }`
- `gaze { output: GazeOutput }` (§11.1; buffers transferred) — posted once after `done` when `config.gaze.enabled`, headless runs included; the adapter observes the run read-only at every `gaze.sample_s` tick, like the flow and trajectory recorders (owner 2026-10-20, gaze)
- `gaze_samples { store: ArrayBuffer (transferred) }` — the run's §11.2 sample store, posted once after `done` when `config.gaze.enabled` (headless included); read-only like `gaze` (owner 2026-10-20, elements)

**Analysis worker (`ui/src/analysis/gazeWorker.ts`)** (owner 2026-10-20, elements): `regaze { base_store, variant_plan, config }` → `gaze { output: GazeOutput, variant: {base_run_id, base_plan_hash, variant_hash} }`. Tier-1 re-gaze never touches the sim worker.

### 3.1 Frame batch layout
`frame_stride = 2 + 6 × max_actors` floats. Frame = `[t_s, active_count, actor_0 …, actor_{M−1}]`; actor record = `[x_m, y_m, level_index, speed_mps, heading_rad, state]`; `state` codes: 0 inactive · 1 routing · 2 moving · 3 queued · 4 riding · 5 stair · 6 dwelling-sitting · 7 dwelling-standing. An inactive actor has `x = NaN`. Actor ids are dense `0..M−1`, `M = max_actors` fixed at `init` (= generator population × 1.1, **D**). Batch byte length = `count × frame_stride × 4`. Headless runs post no `frames` and no `keyframe` messages.

### 3.2 `seek` semantics (settles deferred item 2)
The UI keeps a ring buffer of the last `ring_s` = 600 s of frames (**A**) and every keyframe. **Seek inside the buffer is UI-side**: jump to the nearest recorded frame; the worker is not involved. **Seek outside the buffer**: UI sends `seek{t}`; the worker restores keyframe `k = ⌊t / keyframe_every_s⌋`, steps silently to `t` and replies `seeked`; the UI then requests frames from `t` (`step` while paused, or `start`) — the worker posts frames only while stepping or playing (owner 2026-10-18, question (p)). A keyframe holds: all actor arrays (position, FSM state, agenda cursor, current route target), the event queue, all PRNG stream states, accumulators, log cursor. Routes are not stored; A* is deterministic so recomputation is identical. Correctness rule: **frames produced after a seek are byte-identical to the continuous run** (gates P2 `keyframe.resume_equals_continuous`, P6 `replay.scrub_then_play_equals_continuous`).

---

## 4. Contract 4 — run record

`{ record_version: "1.0", run_id: uuid, plan: {id, hash}, config: {id?, hash}, seed: uint32, build_hash: string (git commit of packages/sim-core at build), engine: string (e.g. "v8-12.4"), started_at, finished_at: ISO-8601 (UI clock; never read inside the core), duration_s, steps, headless: boolean, event_manager: "v1"|"v2", levels_in_run: string[], population: {generated, arrived, departed}, summary: { metrics: {[key]: number} (one number per key for the scalar §11 metrics — `queue_wait_mean_s`, `queue_wait_p95_s`, `lift_awt_s`, `utilisation_average`, `utilisation_peak_hour`, `copresence_share`, `copresence_per_100m2`, `chance_encounters_per_person_hour`; a metric with no data is omitted; per-space, per-cell and distribution metrics live in `per_space`, the accumulators or the event log; owner 2026-10-18, questions (c), (g)), per_space: {[room_id]: {time_of_use_s, mean_occupancy, peak_occupancy, copresence_mean}}, per_role: {[role]: {travel_time_s_mean, distance_m_mean}} }, warnings: string[] }`. The run set (IndexedDB, Phase 5) refuses to aggregate records whose `build_hash` or `plan.hash` or `config.hash` differ; `seed` may differ (it is not part of `config.hash`, §2.6).

---

## 5. Sim clock and step order

- `dt = 0.1 s` default (appendix); all timers are integer step counts; sim time `t = step × dt`.
- Step `n`: **1** fire every event due at `n` (events spawned during step `n−1` were queued for `n`, never earlier) → **2** actors in ascending id: FSM transition, route if new goal, move/queue/ride/dwell → **3** world pass: density grid for step `n+1`, encounter detector, door/queue bookkeeping → **4** record (frame if `n mod record_every_steps = 0`, events, accumulators, snapshot if due, keyframe if due).
- Steering in step `n` reads the density grid computed at the end of step `n−1` (architecture node DENS "previous step").
- **PRNG (settles deferred item 1)**: **xoshiro128\*\*** (32-bit, 4 × uint32 state), seeded by **splitmix32** from `config.seed`. Streams in fixed order `generator, arrivals, events, dwell, movement, encounter`; stream *k* takes the next four splitmix32 outputs. Float in [0,1) = `(x >>> 8) × 2⁻²⁴`; normals by Box–Muller with the cached second value stored in the stream. Each subsystem draws only from its stream, in actor-id order. Stream states are part of every keyframe.
- **Gaze draws from no stream** (owner 2026-10-20, gaze): the gaze pass (§11.1) holds no keyframed state; its one random choice, a non-visitor's seeking trigger (p = `gaze.seek.p_regular`), is a hash, not a seventh stream: `h = s(s(s(seed ⊕ 0x67617A65) ⊕ actor_id) ⊕ n)` with `s(x)` = the first output of `splitmix32(x)` (`rng.ts`), all uint32, `n` = the trigger's step; `u = (h >>> 8) × 2⁻²⁴`; seek iff `u < p`. Order-independent, so the result is the same whether gaze runs alongside the run, after it, or after a seek. Every seeking trigger fires at or after the step at which its sample or record is emitted — never retroactively — and a record emitted at step n is fed before the samples of tick n; so gaze is also the same from the §11.2 store (owner 2026-10-20, elements; clarification). Lift triggers are sample-based (lift-lobby wait start and lift exit, §11.1 (iii)); elevator `queue` records trigger nothing (owner 2026-10-21, gaze; lift-lobby trigger option d).
- Determinism rule: **same plan hash + config hash + seed + build hash ⇒ byte-identical trajectory log and event log** (frames and `EventRecord[]` compared as bytes). Guaranteed within one engine (V8 in Node and Chromium); cross-engine identity is not promised (**A**).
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

Worker adapter boundary: `packages/ui/src/worker/simWorker.ts` imports only `createSim`, `loadPlan`, `protocol`; it owns the wall clock, `speed`, batching and transfer. Nothing in `sim-core` references `self`, `postMessage` or `window`. The massing tool (Phase 8) consumes `sim-core` through the same adapter.

---

## 7. Walk grid v1 and VGA grid

- Walk grid per level: square cells, `walk_cell_m` ∈ [0.25, 0.5] (default 0.5; fixtures use 0.25 where a 1 m door must be resolved). A cell is walkable iff its centre is inside a room polygon and outside every **blocking polygon element** (`walk = "blocks"`, §1.2) — the legacy rule, unchanged for polygons. **Blocking segment elements** join the edge-crossing test of rule 2 as boundaries that no door opens: a grid edge (incl. a diagonal) that intersects a blocking segment is removed, inside one room or across rooms. Polygon edges are *not* added to the crossing test (that would change every P2–P6 log). Grid-build warning `W_ELEMENT_NO_CELL` for a blocking polygon that contains no walk-cell centre (too thin for the grid: draw it as a segment). Passable elements are ignored. The string-pulled route and every move step never cross a blocking segment. (owner 2026-10-20, elements) 8-connected; a diagonal move is blocked if either orthogonal neighbour is blocked. An edge may cross a room boundary only where the crossing point is within ε + half a cell of a door segment **that joins the room of the edge's start cell and the room of its end cell** (the door's `rooms` pair, §1.3 rules 2 and 6); a door of any other room does not open the boundary (rule 2; owner 2026-10-20, spec OK, decisions.md row "Walk-grid crossing rule: the door must join the two rooms").
- Routing: A* on the grid (octile heuristic), then **string pulling** (funnel over the cell corridor) so the path is a polyline; path length = polyline length. Route cache keyed by `(level, from_cell, to_cell)`; cleared when a door's `access_controlled` state or room `bookable` status changes.
- Vertical links are graph nodes: stair edge cost = `length_m / stair.free_mps`; elevator edge cost = expected wait (0.55 × interval, **D**) + door cycle + `travel_s_per_level × |Δ|`.
- Density grid: separate, `density_cell_m` = 1.0; ρ at an actor = actors in the 3 × 3 block ÷ walkable area of the block [P/m²] (**D**).
- VGA: separate **1.0 m grid**, cell centres aligned to the walk-grid origin, visibility = exact centre-to-centre segment test (`lineOfSight`, `src/spatial/grid.ts`) against room boundaries minus door segments, plus the edges of blocking polygon elements and blocking segments (footprint visibility, regardless of `see_through`; eye-level VGA is deferred, **A**; owner 2026-10-20, elements) (not a Bresenham cell walk; matches the depthmapX fixture, decisions.md 2026-10-17 depthmapX row); integration computed as depthmapX "Visual Integration [HH]" (global, radius n). Runs in `packages/ui/src/analysis/vgaWorker.ts` (analysis worker), never in the sim worker. The fixture `fixtures/syntax/office-floor.depthmapx.csv` is exported from depthmapX at exactly 1.0 m spacing with the same origin (assumption confirmed in decisions.md).

---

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

---

## 9. Event layer v1 and v2 (one Event-manager node, `config.event_manager`)

Common structure ([CF] §3.4): `Event { id, kind, participants: actor_id[] (1..n), space_query: {tag, capacity ≥ n, free: true, nearest_to: actor|room}, window: {t_start, t_end} | trigger, preconditions, procedure (ordered activities with durations), postconditions, alternative?, priority }`. Boundary rule (brief §5): movement never changes a target; the event layer never sets a position; an unreachable target (access class, closed door, full room) is an unmet precondition.

**v1 — planned-event subset** (S19 S20 S34 S16): per-role skeleton activities with fixed windows from the presence curve (S16); meetings as shared slots (§2.1) that wait for all participants; intermediate activities (wc, cafe-kitchen, print-aux) drawn probabilistically per actor per day in free windows; location = **nearest feasible space by graph distance** (S19) — feasible = tag matches, access allowed, `free` (bookable room not held, occupancy < capacity). Trip timing (owner 2026-10-18): wc and print-aux at a constant rate with the §2.1 `intermediate.min_gap`; cafe-kitchen by the §2.1 `intermediate.cafe_urge` rule (time since the last visit, first visit soon after arrival, suppressed during concentrated work or a meeting). **Lunch** (§2.1 `lunch`): one draw per office occupant per day — whether, start, duration, location; lunch is an intermediate activity (S20 Table 5.1 p. 50), so the conflict rule below applies to it; at the desk = sitting at the actor's own desk or touchdown seat; an occupant with neither (a perch, §8 overflow) eats at its perch and no lunch event is planned, so it is not held for the lunch slot and its intermediate trips still apply (**A**, defect fix 2026-10-20 `7cdc0d1`: a placeless lunch event ran wherever the actor stood and left it there); cafe-kitchen = the nearest feasible cafe-kitchen; out of building = departure, then return after the lunch (§8). **Visitor wait** (§2.1 `visitor.wait_s`): reception check-in → the visitor waits at a lobby seat or standing point → the host walks from its current location to the visitor, timed so it arrives at the end of the drawn wait (a host route longer than the wait stretches it, **D**) → both walk to the host's meeting room or desk; host and visitor are participants of one visit event. Lunch and the visitor wait are drawn for generated actors (§8); a scripted `population.actors` agenda (§2) is followed as written (a scripted visitor is not collected by a host), while intermediate trips still apply to a scripted actor with an `anchor` unless its `trips` is false or `intermediate.per_day` is emptied, as since Phase 3 (`events/manager.ts` trip rule) (**D**). Conflict rule: a skeleton event always wins; an overlapping intermediate activity is **dropped** (P3 gate). Rule-triggered spontaneous events fire at step n+1. The detector only *classifies*; the `ENC → EVM` edge is inactive (`p_recruit` = 0, candidates counted).

**v2 — scheduler** (S17; toggle; built after Phase 7): each candidate event has a priority and a priority function; one event per actor at a time; a **greedy set-partitioning scheduler** selects the highest-priority non-overlapping set and re-runs after every completed procedure step; running event **+50 %** (`config.v2.running_boost = 0.5`, unvalidated); unmet precondition → postpone; only `emergency` diverts; interrupts, alternative plans ([CF] §3.4), dynamic room status ([APM] §IV B). A detector candidate becomes an **unplanned event admitted with `p_recruit`**; refused proximity stays co-presence. Verified by same-seed toggle A/B delta + tier 3 (brief §3).

---

## 10. Encounter detector (world pass, spatial hash of 1.5 m cells per level)

For every pair (a, b) with |p_a − p_b| ≤ `r_m` on the same level, in (id_a < id_b) order:
1. **Planned**: both are participants of the same active event.
2. **Chance**: else if both stationary (state 6 or 7), neither Queued (3) nor Riding/Stair (4, 5), not in a common event, mutually facing (|angle(heading_a, p_b − p_a)| ≤ 60° and symmetric; seated heading = target `heading_deg`, standing heading = last movement heading), and the pair's contact timer reaches `T_s` = 20 s (timer resets when any condition fails for > 1 step).
3. **Co-presence**: every other pair within `r_m` — passing events (one or both moving) and stationary pairs that fail facing or duration.
4. **Recruitment candidate** (S44 S45): a moving actor passing a stationary actor within 1.5 m with line of sight (exact segment test between the two positions, `lineOfSight`, `src/spatial/grid.ts`, as §7 VGA: no wall, no obstacle; owner 2026-10-18, question (e)) is recorded as `candidate`; admitted with `p_recruit` (v1 0, v2 0.10 **A**) → chance (v2 unplanned event).

`EventRecord` kinds: `encounter {kind: planned|chance|copresence|candidate, a, b, t0, t1, cell, level, posture_a, posture_b}`, `door_crossing {door, actor, t, dir}`, `queue {service_point|door|elevator, actor, t_join, t_served}`, `dwell {actor, room, target?, t0, t1, posture}`, `occupancy {room, t, n}` (at snapshot ticks), `event {event_id, kind, participants, t0, t1, space, interrupted?: boolean}`.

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

v1 scope (owner 2026-10-18, question (f); as built on `4ee3eb2`, P6 parts revisable in the P6 rework). Scalar rows are `summary.metrics` keys built in sim-core in P5 (§4). The P6 UI draws from the log, snapshots and accumulators: dwell per programme (p25–p75 bar with median, not a histogram), door use per 30 min, queue peak per 5 min, live LOS. Built in **P7** for the compare gates: posture-code shares per space per snapshot (`compare.posture_shares_within_10pp`), hourly main-door count (`compare.hourly_main_door_within_30pct`), peak-hour queue length from the snapshot `queues` (`compare.peak_queue_within_2`); occupancy per space per round is already the snapshot `per_space`. **Not built in v1** (definitions kept): 5-min peak lobby / lift demand; route share as a run metric (the P4 gate `sensitivity.move_cafe_shifts_flow` computes it in the test); throughput per 10-min window per door; the time-weighted LOS mode.

### 11.1 Gaze maps: G (gaze heat with wall heights) and E (exposure) (owner 2026-10-20, gaze)

Owner, verbatim: "Build the gaze feature as two separate maps (gaze heat with wall heights, and exposure) plus first-person view. Research sign-seeking gaze height first so the height bands get a proper confidence label." Uses: signage / wayfinding / feature walls (G); privacy and exposure, visibility of shared spaces (E). Parameters §2.7. Reference method: the approved mockup `docs/research/gaze-mockup-compute2.mjs` (non-normative where it differs from this section), adjusted by research §H and by the rules below.

**Contract (read-only).** Pure sim-core, `sim-core/src/metrics/gaze.ts` (no stream, no clock, no DOM). Input per sample tick (a frame tick, step 4 of §5) and per active actor on a level in `levels_in_run`: `GazeSample { id, x, y, level, heading_rad, state }` as in the §3.1 frame record, plus `role` (generator, static), `lead_xy` (states 1–2: the point `walk.lead_s` × speed ahead on the actor's current route polyline; the position when the route is done) and `remaining_m` (route length left to the current goal), read by `gazeSamples(sim)` without writing sim state; plus the run's `door_crossing` and elevator `queue` records. Computing gaze changes no byte of frames, events, keyframes or the run record, and not `config.hash` (§2.6). Same samples + events + plan + `gaze` block ⇒ byte-identical `encodeGaze` output. Output, not part of the run record: `GazeOutput { gaze_version: "1.0", run: {plan_hash, config_hash, seed, build_hash}, gaze_hash, sample_s, levels: [{ id, person_s: {walk, seek, stand, seat, meeting}, G, E, checks }] }`.

**Viewers.** States 1–2 walk (seek while a seeking window is open), 3 and 7 stand, 6 seat (meeting in a `meeting` room); 0, 4, 5 are not sampled. Each sample is `sample_s` person-s of mass: seat → `task` × `p_task`, the rest to the look-up kernel; stand → `phone` × `phone_down`, the rest to the kernel; meeting → `meeting` (all). Azimuth centre: walk and seek = direction to `lead_xy` (frame heading when it is within 0.15 m); stand = frame heading; seat = the `heading_deg` of the seat's target (the target point within 0.3 m of the sample) when the plan file states it, else the direction to the nearest edge point of a **blocking** element within 1.0 m in the same room (owner 2026-10-20, elements), else the loader default; "stated" is read from the raw plan JSON or a loader flag (builder's choice) (mockup rule, **A**; gaze only, the §10 encounter facing is unchanged). With no target within 0.3 m, the frame heading.

**First hit, exact elevation integration (D).** Per fan ray, in distance order up to `max_m`: wall faces (room boundaries minus door segments, the §7 `lineOfSight` geometry; doors open full height, **A**), elements (§1.2; owner 2026-10-20, elements): polygon prisms from `bottom_m` to `height_m` (side, top, and underside when `bottom_m` > 0) and segment planes from `bottom_m` to `height_m` — where a ray's elevation interval crosses an element, the part at heights with τ = 0 ends there (deposited on the element), the part with τ = 1 continues unchanged, and a perforated element deposits (1 − t) of the crossing mass and passes t onward, keeping its elevation interval (deterministic fractional pass-through, closed form, no sampling, **D**); glazed parts deposit nothing (**A**); per sample, all buckets still sum to `sample_s` — and other sampled actors' bodies (cylinders, §2.7; own body excluded). Elevation e from eye height h is at z = h + r·tan e at horizontal distance r. The ray's elevation mass is split in closed form (truncated-normal Φ differences; no elevation sampling) to the first surface each e meets: floor (z = 0; the elevation interval is split further at floor-cell boundaries along the ray, each part to its cell), ceiling (z = `ceiling_m`; per room), obstacle (side or top; per obstacle), body (`people_near` if r < `near_m`, else `people_far`), wall face (its 0.1 m height bin; movers also by 0.25 m along-face bin), or `void` (beyond `max_m`). Seated look-up mass is ray-cast by the same rule (owner 2026-10-21, gaze; seated geometric): a ray below horizontal ends on an element's side or top only where it crosses that element's footprint at heights up to its `height_m` (default `furniture_top_m` 0.75), else it continues to the floor, walls or `void`; bodies and elements (pods, screens 1.2 m) block as for other viewers. Bucket: mass ending on the seated viewer's own desk — the hit element whose footprint's nearest point is within 1.0 m of the viewer (the heading rule's radius) — goes to `worksurface` only (not also to its `obstacles` entry); any other element to its `obstacles` entry (furniture). The `p_task` share is unchanged (`task`, no ray). Per sample, all buckets sum to `sample_s` (§12).

**Seeking (§H H3–H8, horizon scan only).** Triggers per walking actor, each at a step n (used by the §5 hash): (i) entry — the actor's first sample of the run within ε + 0.5 m of an entrance door midpoint or link stop; its window lasts until `entry_m` have been walked (summed sample-to-sample) and at least `duration_s`; (ii) branch — a `door_crossing` record into a room whose room-graph degree (doors + link stops) ≥ `branch_degree`, n = its `t` / dt; (iii) lift — (a) lobby: the first sample of each lift wait, i.e. a sample with state 3 and `lift_wait` true whose previous sample of that actor lacked either (or the actor's first sample); `lift_wait` (optional `GazeSample` boolean, absent = false, read by `gazeSamples` without writing sim state) is true iff the actor is held in an elevator's queue (its hold kind is the elevator wait, the hold that later yields its elevator `queue` record), wherever it stands; (b) exit: the first sample after the actor leaves state 4 (arrival level, research H7). Elevator `queue` records fire no trigger. Both triggers are sample-based, so none fires before its sample (rule §5); the sim log is unchanged (owner 2026-10-21, gaze; lift-lobby trigger option d); (iv) final approach — the first sample of a route goal with `remaining_m` ≤ `final_m`. (ii)–(iv) open a `duration_s` window; overlaps extend a window, never stack. A sample without `lead_xy` / `remaining_m` uses the frame heading as its centre and cannot fire (iv). Who: role `visitor` on every trigger; every other actor on a trigger with u < `p_regular` (§5 hash). The sim keeps no familiarity memory, so the research's "first-trip occupant" is read as visitors only (**A**). Inside a lift-lobby window (iii a) the seeking kernel also applies to that actor's state-3 samples with `lift_wait` true (owner 2026-10-21, gaze; lift-lobby trigger option d, clarification: the queued person seeks; spec OK proxy for Yeony, row 156). Seeking changes only the kernel, never speed or route (read-only; §H's 0.8 × slowing is not applied). Aiming at a sign is deferred with sign objects (§15.5).

**Faces.** Each room-polygon edge minus door segments, cut into ⌈L / `face_chunk_m`⌉ equal chunks (≤ 2 m); a shared wall is two faces, one per room side; id `room:e{edge}.{segment}:{chunk}`; height bins of `z_bin_m` from 0 to `ceiling_m`. Facade = the face lies on the exterior plate boundary of §2.1 `desk.hot_desk_score` (geometry exact). Each segment element gives two faces (one per side), id `el:{id}:{a|b}:{chunk}`, chunked as wall faces, height bins of `z_bin_m` over [`bottom_m`, min(`height_m`, `ceiling_m`)]; they join the wall (non-facade) bucket and the signage ranking. Polygon elements stay per-element in the furniture bucket (the `obstacles` record, keyed by id) (owner 2026-10-20, elements).

**G output (per level).** Look-s (person-s × kernel mass) per floor cell; per face × height bin, for all viewers and for movers; per face × along bin × height bin, movers; per room ceiling; per obstacle; totals and shares per viewer kind of floor, wall (non-facade), facade, ceiling, furniture, worksurface, people near / far, void, task, phone, meeting. Display unit look-s per m² (÷ cell, bin or footprint area). Movers = actors whose role is not `staff`: states 1–2 anywhere + states 3, 7 in rooms with `is_circulation`, access `public`, or tag `cafe-kitchen` / `print-aux` (**A**; staff excluded by owner decision 2026-10-20, gaze: "Signage ranking: exclude staff; count only walkers and visitors (and standing/queuing people who are not staff)"). Staff still count in all-viewer G totals and in E. Peak band of a face = the shortest run of contiguous height bins holding ≥ 50 % of its mover look-s (ties: the lowest). Signage ranking: non-facade faces ≥ 0.5 m long by mover look-s per m² (ties: face id); the top 5 get elevations.

**E output (per level).** Target points at `target_z_m`: each `desk` target, with means per `cellular` room and per `meeting` room (its `seat` targets); each `zone_cell_m` cell of rooms tagged `cafe-kitchen` or `amenity`. Per viewer sample and target within `max_m` (targets within 0.3 m of the viewer skipped: own seat): **in view** = |offset from the azimuth centre| ≤ `in_view_deg` and a 3D line of sight from eye to target (no wall outside a door segment; each element the 3D line crosses multiplies it by τ at the crossing height (so a solid or frosted crossing gives 0, glazed 1, perforated t); in view and looked toward are each × Π τ (owner 2026-10-20, elements); bodies do not block E, **A**) → + sample person-s; **looked toward** = in view × exp(−o² / 2σ_h²) × exp(−(ε − μ_v)² / 2σ_v²) (0 beyond the cut or outside `elev_window_deg`; ε = elevation of the target from the eye) × the kernel's share (walk and seek 1, stand 0.7, seat 0.2, meeting 0), so looked toward ≤ in view (**D**: research "the G kernel"; the mockup used azimuth only). Kept apart: passers (states 1–3, 7) and seated neighbours (state 6). Targets in `cellular` and `meeting` rooms count only viewers outside that room; open-plan desks count all. Zone cells count only walkers (states 1–2) outside the zone's room ("seen from routes"). Unit person-s.

**Normalisation and A/B.** Every G and E value is also given per 100 person-h of sampled presence on the level (÷ (Σ sample person-s / 360 000)). A/B shows both sides' normalised values on one shared numeric colour scale (no per-side min–max). A run set averages each element over its seeds and refuses to mix `gaze_hash`, as it does `config.hash` (§4).

**Confidence labels** (the classes of `ui/src/app/design/confidence.ts`; research §H.5 wording). A face's band carries two labels, never one: walking part — class `sourced`, "Height from measured walking eye angle; head assumed level (indirect evidence)", confidence **medium** (W3, H1, H2); seeking part — class `assumption`, "Sign-seeking height aimed at a horizon scan (no signs in the plan yet), not measured gaze", confidence **low** (H3–H8); plus the note "Overhead and above-door signs are mostly seen in seeking mode; their score depends on the visitor share and trigger assumptions." Standing and seated looks: `assumption` (T1–T3, D1–D3). Face geometry and facade flags: `geometry`. E "in view": the run's position drivers, never `geometry`; E "looked toward" from seated viewers: `assumption` (`p_task`).

**UI (P6).** Two separate maps, G and E, never merged into one score (research V3). G: floor heat and face strips on the plan; walls shaded by height bin in the 3D view; elevations of the top-5 signage faces (along × height shading, peak band bracketed, reference lines at 1.5 m wall-sign centre (CAN-ASC-2.4 draft), 2.1 m above-door exit (**A**), 2.3 m overhead / blade centre). First-person view in the 3D view: camera at a chosen agent's eye (1.60 / 1.20 m), level (head pitch 0), along its azimuth centre, horizontal FOV 90° (mockup), walls shaded by height bin, the agent's own kernel outline (± cut, μ_v ± 2σ_v) in its current mode, following the Timeline. E: per desk, room and zone cell, passers and seated neighbours shown apart. A/B side by side, per map. **Validation checks, displayed — not gates, not plan verdicts:** people share of walker look mass 15–25 % at walkway LOS A–B and 50–60 % at LOS E–F (ρ at the viewer by the §7 rule; W6); floor + furniture share of walker look mass 35–50 % (W7); visitors' seeking time ÷ walking time 1–5 % (H9; an upper bound for sign gaze until signs exist).

**Legacy equivalence (D; owner 2026-10-20, elements).** An element with only `polygon` + `height_m` is solid, blocks, use none, bottom 0 — byte-identical to the pass before elements.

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
| `add` / `remove` / `modify` | `kind: "door"\|"target"\|"zone"\|"service_point", entity \| id, set?` | as the element ops, on that array. A door `modify` may set `segment` (widen / move along its wall), `swing`, `leaf_into_path`, `access_controlled` |
| `regenerate_targets` | `kind: "room", id, capacity?: int` | removes the room's stated targets (and sets `capacity` if given), so §1.2 auto-generation fills the room at load |

**Apply order and derived rules** (owner 2026-10-22, tier 2; in `applyEditsStated`, after all edits, on the stated file):
1. A room whose polygon changed loses its stated `area_m2` (re-derived at load). Its stated `capacity` and `density_m2_per_person` are kept as stated, so §8 recomputes its population from the new area (**A**: on ARCH540, where density = area ÷ drawn desks, carving ΔA from an open-plan room removes ⌊ΔA ÷ density⌋ people; the template's "costs N desks" line uses this same rule).
2. A door lying on an edge of a changed room loses its stated `rooms` (re-derived, §1.3 rule 6); a door whose `segment` changed loses its stated `width_m`.
3. A stated target is **dropped** when no room contains it, or when the room containing it has a different `tag` from the room that contained it in the base (desks inside a carved meeting room are dropped; desks in the other half of a split open plan stay). Its stated `room` is unset. Dropped ids are listed in `W_VARIANT_TARGET_DROPPED`.
4. A zone whose centroid changes room is dropped the same way (`W_VARIANT_ZONE_DROPPED`).
5. Then `loadPlan`; its errors and warnings pass through.

The two `W_VARIANT_*_DROPPED` lists are returned **beside** the plan (in `classifyVariant(...).reasons` and the What-if's apply result), **never in `plan.warnings`**: a fresh `loadPlan` of the exported bytes cannot know what was dropped, and `plan.hash` covers `warnings`. Geometry notes: polygons are counter-clockwise as stated (§1.1; the loader keeps them as stated), so "outward normal" and edge indices are those of the stated file; vertices are inserted only where not already a vertex within ε.

**Validation** (owner 2026-10-22, tier 2; codes reuse `E_VARIANT_BASE / ID / EDIT`, `E_DUPLICATE_ID`, `E_LEVEL` and the loader's codes; new codes): `E_VARIANT_STATED` plan edit without a matching stated base · `E_VARIANT_GEOMETRY` an edited polygon not simple / < 3 vertices · `E_VARIANT_OVERLAP` two rooms of a level, at least one changed, overlap by > ε² · `E_VARIANT_CARVE` · `E_VARIANT_SPLIT` · `E_VARIANT_MERGE` · `E_VARIANT_DOOR` a door no longer within ε of a boundary joining two rooms (or a room and outside on the ground level) · `E_VARIANT_UNREACHABLE` a new or changed room with targets, or any room reachable in the base, not reachable on the room graph from an entrance or vertical link · `E_VARIANT_REF` a dropped or removed target, zone or room that a service point, zone, entrance or scripted actor refers to.

**Walk projection.** `walkHash(plan)` = SHA-256 of the canonical JSON of the loaded plan with `obstacles[]` replaced by the **blocking** entries only, in file order, each reduced to `{level, polygon|segment}`, and `warnings` left out (owner 2026-10-20, elements; clarification: the projection is blocking element footprints plus the rest of the loaded geometry — rooms, walls, doors, links as loaded — never `plan.warnings`, so a passable element's `W_PASSABLE_LOW` does not change it). Everything the sim reads from elements is in it (§7, §8); file order is kept on purpose (conservative).

**Tier** (computed on the applied plan, so add-then-remove, modify and move need no special cases):
- `sim_tier` 0 if `plan.hash` equal; 1 ("sight only") if `walkHash` equal; else 2 ("movement").
- `tier` = 3 if any entry's resolved `use`/`capacity` differs between base and variant or a `use ≠ "none"` entry is added, removed or moved; else `sim_tier`. v1 handles tier 3 as its `sim_tier` with the note "use not simulated yet (Layer 1)".
- `reasons` names each changed id and field.
- Plan edits (owner 2026-10-22, tier 2): unchanged rule. Every plan edit changes the walk projection (rooms, doors, targets are in it), so it is `sim_tier` 2, including a label-only rename (conservative, kept on purpose: it is the neutral fixture). `reasons` name `<array>/<id>.<field>` (`rooms/cafe.polygon`, `doors/d7.segment`, `targets/*` as added / dropped counts).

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

**UI contract, plan edits** (owner 2026-10-22, tier 2; `ui/src/whatif/*`). A **Plan** tool group beside the element palette: select a room → edge handles (drag along the normal, snap 0.05 m; live Δ area, Δ seats / desks and Δ population by derived rule 1 above); **Add room** (draw a rectangle against a wall → `carve`; tag dropdown of §1.4 tags, label, capacity); **Split** (draw a line); **Merge** (pick two); **Door** (click a shared wall → 0.9 m door; drag its ends to widen; delete); **Programme** panel (tag, label, capacity, bookable, access); **Places** (add / remove target points, regenerate). Errors (`E_VARIANT_*`, loader) shown inline on the offending entity; Run is disabled while any error stands. Tier badge 2 "re-run needed" with the pairing level once known. Each tier-2 run is a job in the Jobs panel: "What-if ‹name›: quick look (1 seed)", then "run set (N seeds)", with progress from `progress` messages and ETA = remaining sim-s ÷ (measured sim-s per wall-s), the run-set ETA = remaining seeds × the quick look's wall time. The diagnosis page shows the variant's statuses on the cards (above), the base outline dashed under the edited plan, and "Export applied plan.json" (the `applyEditsStated` bytes).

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
- Human gate: **you: legible on a real plan, incl. charts?**

**P7 — validation** (`packages/ui/test/p7-compare.test.ts` on a hand-written count sheet): `compare.occupancy_per_space_per_round_within_tol`, `compare.posture_shares_within_10pp`, `compare.hourly_main_door_within_30pct`, `compare.peak_queue_within_2`; human gates **face-valid?** and **tune**.

---

## 14. Phase plan and ownership

| phase | package · files created | owner |
|---|---|---|
| 1 Plan model + static metrics | `sim-core/src/plan/{schema,loader,synonyms,targets}.ts`, `src/spatial/{grid,graph,vertical}.ts`, `src/metrics/static.ts`, `src/index.ts`; `fixtures/plans/*.json` (7) ; `tools/rhino/plan_analyzer.py` (Rhino MCP stub: labels → tags, areas, occupant load, doors, entrance inference) | coding agent; analyzer stub: Yeony + coding agent |
| 2 Single actor + recorder + worker | `sim-core/src/{rng,clock,sim,protocol}.ts`, `src/actor/{fsm,route,dwell}.ts`, `src/record/{log,events,keyframe,runRecord}.ts`; `ui/src/worker/{simWorker,simWorker.entry,workerClient}.ts`, `ui/src/debug/DebugView.tsx`; eslint config | coding agent |
| 3 Population & events | `sim-core/src/population/{scenario,presets,occupancy,generator,schedules}.ts`, `src/events/{manager,planned,types}.ts`, `src/events/scheduler.ts` (v2, stub throwing `E_V2_NOT_BUILT` behind the toggle) | coding agent |
| 4 Crowd & vertical | `sim-core/src/movement/{steering,density,doors,stairs,elevator,service}.ts`, `src/encounter/{detector,codes}.ts` | coding agent |
| 5 Metrics | `sim-core/src/metrics/{simulated,residential}.ts`, `src/syntax/{vga,graphDepth}.ts`; `ui/src/runset/{db,aggregate}.ts`, `ui/src/analysis/{vgaWorker,vgaWorker.entry}.ts`; gate fixtures `fixtures/syntax/*` | coding agent; gate fixtures `fixtures/syntax/*`: test agent (gate-author, `8eeabbe`) |
| 6 Visualisation | `ui/src/layers/*` (incl. `{heatmap,flow,congestion,interaction,syntaxOverlay,grid,plan,actors}.ts`), `ui/src/charts/*`, `ui/src/replay/{Timeline,Replay}.tsx`, `ui/src/ab/*`, `ui/src/export/*`, `ui/src/{app,view}/*`; edits `ui/src/main.tsx`, `ui/index.html`, `ui/src/worker/simWorker.ts` (owner 2026-10-18, question (o)); audit item 7 fix only: `sim-core/src/record/keyframe.ts` (v5, served goal) and the restore path in `sim-core/src/sim.ts` / `actor/*` (decisions.md 2026-10-17). **Scope addition, owner 2026-10-18** (built during Phase 6 after the rework, before the re-asked human gate): behaviour items 1–4 + hybrid (§2.1 `intermediate.*`, `lunch`, `visitor.wait_s`, `hybrid`; §2.4 `weekday`, `hybrid`; §8 desk assignment, day multiplier, noon dip; §9) in `sim-core/src/{config,index,protocol}.ts`, `src/population/*`, `src/events/*`, `src/actor/*`, `src/sim.ts` and `src/record/keyframe.ts` (v6 only if new keyframed state forces it); a 3D browser view of the plan in `packages/ui` (files recorded by the builder); P6 rework design metrics (pure metric computation, e.g. `metrics/design.ts`) in `sim-core/src/metrics/*` (owner 2026-10-18, rework format row); real-plan fixtures `fixtures/plans/arch540-a-private-offices.json` (A, 91 desks), `arch540-b-open-benching.json` (B, 268 desks) (renamed 2026-10-20 in `3a02ed0` from `arch540-fit-b-private.json` / `arch540-fit-a-open.json`: the A / B labels were swapped against the owner's PDF; decisions.md row "ARCH540 A / B label correction"); desk policy (owner 2026-10-20: §2.5 `desk_policy`, §2.1 `desk.hot_desk_score`, §8) in `sim-core/src/{config,index}.ts` and `src/population/*` (incl. `deskScore.ts`), its UI switch `ui/src/runset/deskPolicy.tsx` with hooks in `ui/src/app/App.tsx` and `ui/src/ab/AbView.tsx` (built in `7cdc0d1`). **Scope addition, owner 2026-10-20, gaze** (§2.7, §11.1): `sim-core/src/metrics/gaze.ts` (helpers `src/metrics/gaze*.ts`), `src/config.ts` (`gaze` block; left out of `config.hash`), `src/index.ts`, `src/protocol.ts` (`gaze` message), `src/plan/schema.ts` (`obstacles[].height_m`); the read-only observer in `ui/src/worker/simWorker.ts`; G / E layers, elevations, first-person view and checks in `ui/src/layers/gaze*.ts`, `ui/src/view3d/*`, `ui/src/gaze/*` (files recorded by the builder); `height_m` 1.2 m on the ARCH540 pods, cabinets, planters and the reception screen, as the mockup (changes both plans' `plan.hash`; builder records the list); the builder measures and records the gaze pass's wall time on ARCH540 B. Gate tests `packages/sim-core/test/p6-gaze.test.ts` + `fixtures/gaze/*` are written and committed by the test agent (gate-author) and the commit recorded **before** the build (`668c7d9` predates these lines). **Scope addition, owner 2026-10-20, elements** (§1.2, §7, §11.1, §11.2), in two stages: **E1** element model + tier 1 — `sim-core/src/plan/{schema,loader,elements,variant}.ts`, `src/spatial/grid.ts` (blocking segments, blocking-only filter), `src/population/generator.ts` (perch filter), `src/metrics/gaze*.ts` (τ, segment faces), `src/metrics/gazeStore.ts`, `src/index.ts`, `src/protocol.ts` (`gaze_samples`); `ui/src/analysis/{gazeWorker,gazeWorker.entry}.ts`, `ui/src/analysis/vgaWorker.ts` (blocking filter), `ui/src/worker/simWorker.ts` (posts the store), `ui/src/whatif/*` (palette, draw / edit tool, property panel, tier badge), `ui/src/ab/*` (variant vs base, Δ map), `ui/src/runset/db.ts` (variants store); **E2** tier 2 (owner 2026-10-22, tier 2; replaces "the quick-look / run-set path for an applied variant (UI only)") — `sim-core/src/plan/{planEdits,variant}.ts`, `src/geom.ts` (polygon difference / union / split, vertex insertion), `src/population/populationHash.ts`, `src/index.ts`; `ui/src/whatif/{planTools,templates,pairing}.ts(x)`, `ui/src/whatif/{model,run,WhatIf}.tsx?` (stated-file substrate, tier-2 jobs), `ui/src/runset/aggregate.ts` (paired difference), `ui/src/app/diagnosis/{derive,compare}.ts` (`MoveAction` templates, card statuses), the Jobs panel entries. Gate tests `packages/sim-core/test/p6-plan-edits.test.ts`, `p6-whatif-tier2.test.ts`, `packages/ui/test/p6-whatif-tier2.test.ts`, fixtures `fixtures/plan-edits/*` by the test agent (gate-author), commit recorded on decisions.md line 4 before the build; the builder records the tier-2 quick-look wall time on ARCH540 B (12 h, seed 1). The builder measures and records the store size and re-gaze wall time on ARCH540 B, 12 h, seed 1. Gate tests and fixtures by the test agent (gate-author), commit recorded before the build (row "Gaze process: gate-author commit before the build") | coding agent; gaze and elements gate tests: test agent (gate-author); legibility gate (on the arch540 fit A / B plans, and "legible" on a variant): Yeony |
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

---

## 16. Validation plan summary (brief §5, authoritative)

Tier 1 = the P2/P4 literature gates re-run on the reference plan. Tier 2 = one observer, one office building, ≥ 3 days, 8 hourly rounds/day per brief §5 (circuit with S37/S38 codes + queue lengths, then the main door; ≈ 36 person-hours); its plan.json is the reference fixture; the sim's snapshot ticks (§2.6) are aligned to the circuit. Compare pairs: occupancy per space per round, posture-code shares, hourly main-door count, peak-hour queue length (08:00, 09:00, 12:00), tolerances §12. Tier 3 = Yeony face-validates the office 09:00 lobby and the residential 17:00–19:00 lobby + parcel room replays; residential is tier 3 only in v1. Tuning edits run config only; "model wrong" returns to the decision maker and reopens only the affected phases.

---

## To record in decisions.md

- **Brief vs diagram conflicts, brief chosen**: (a) `02-build-process.mermaid` P5 still lists "chance encounters / person-hour" as a deliverable — spec demotes it to secondary (brief §5); (b) `fixtures/plans/README.md` states corridor-pinch throughput 0.8–1.2 p/s — spec uses 2.0–2.25 (brief §5 gate revisions); (c) appendix contract 1 has access classes `public/staff/private` — spec uses the brief's four classes `public · occupant · invited · staff`; P3 gate "visitor never enters private" is read as "rooms with access occupant or staff, without invitation"; (d) `CLAUDE.md` elevator "interval/2" → spec uses 0.5–0.6 × interval, default 0.55 (brief §5); (e) review-log loop 2 #20 stair 0.6–0.8 m/s → 0.48 (brief §5).
- **Settled by the Architect (assumptions)**: §15 items 1–3; `record_every_steps` 5; density grid 1.0 m over a 3 × 3 block; snapshot tick at minute 07:30; `travel_s_per_level` 1.5 s; elevator interval 25 s office / 60 s residential; `p_recruit` 0 (v1) / 0.10 (v2); `impaired_share` 0; `other` tag, `waiting-area` zone tag; auto-target lattice offset 0.6 m; default queue strip 1.0 × 6 m; dwell-per-visit and intermediate-trip values marked A in §2.1; mixed-use entrance shares 0.6 / 0.3 / 0.1; transient-room sanity band ± 50 %; reception peak queue k = 3 (retired 2026-10-17, see §13 P4); "interacting" = stationary pair in any encounter kind.
- **New fixtures**: `typical-floor-no-entrance`, `no-entrance`, `office-floor-cafe-moved`, `syntax/office-floor.depthmapx.csv`, `logs/synthetic-3-actor.json`.
- **Phase added**: "3-v2 Scheduler" after Phase 7 and before Phase 8 (brief §3: build v2 after the calibratable part is calibrated); Phase 3 ships `scheduler.ts` as a throwing stub so the toggle exists from the start.
- **Determinism scope**: byte-identity promised within one engine (V8) and one build; cross-engine not promised.
- **Open**: massing-tool stack and ground-floor export (§15.4); Kladek gate band stated as 0.61 ± 10 % (0.55–0.67) rather than the brief's descriptive 0.6–0.7 — owner to confirm; NECB 2011 vs 2020 dwelling density check and the other research gaps remain as listed in decisions.md.
