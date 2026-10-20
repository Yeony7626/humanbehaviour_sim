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

`obstacles[]` — `polygon` (req); subtracted from the walk grid; furniture, columns.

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

Config hash = SHA-256 of the canonical JSON (sorted keys, no whitespace) of the resolved run config **with `run.seed` left out**, so runs of one config over N seeds share a hash; stored in the run record as `config.hash`, with the seed in its own field `seed` (§4) (owner 2026-10-18, question (j) option 1).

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

Worker adapter boundary: `packages/ui/src/worker/simWorker.ts` imports only `createSim`, `loadPlan`, `protocol`; it owns the wall clock, `speed`, batching and transfer. Nothing in `sim-core` references `self`, `postMessage` or `window`. The massing tool (Phase 8) consumes `sim-core` through the same adapter.

---

## 7. Walk grid v1 and VGA grid

- Walk grid per level: square cells, `walk_cell_m` ∈ [0.25, 0.5] (default 0.5; fixtures use 0.25 where a 1 m door must be resolved). A cell is walkable iff its centre is inside a room polygon and outside every obstacle polygon. 8-connected; a diagonal move is blocked if either orthogonal neighbour is blocked. An edge may cross a room boundary only where the crossing point is within ε + half a cell of a door segment **that joins the room of the edge's start cell and the room of its end cell** (the door's `rooms` pair, §1.3 rules 2 and 6); a door of any other room does not open the boundary (rule 2; owner 2026-10-20, spec OK, decisions.md row "Walk-grid crossing rule: the door must join the two rooms").
- Routing: A* on the grid (octile heuristic), then **string pulling** (funnel over the cell corridor) so the path is a polyline; path length = polyline length. Route cache keyed by `(level, from_cell, to_cell)`; cleared when a door's `access_controlled` state or room `bookable` status changes.
- Vertical links are graph nodes: stair edge cost = `length_m / stair.free_mps`; elevator edge cost = expected wait (0.55 × interval, **D**) + door cycle + `travel_s_per_level × |Δ|`.
- Density grid: separate, `density_cell_m` = 1.0; ρ at an actor = actors in the 3 × 3 block ÷ walkable area of the block [P/m²] (**D**).
- VGA: separate **1.0 m grid**, cell centres aligned to the walk-grid origin, visibility = exact centre-to-centre segment test (`lineOfSight`, `src/spatial/grid.ts`) against room boundaries minus door segments, plus obstacle edges (not a Bresenham cell walk; matches the depthmapX fixture, decisions.md 2026-10-17 depthmapX row); integration computed as depthmapX "Visual Integration [HH]" (global, radius n). Runs in `packages/ui/src/analysis/vgaWorker.ts` (analysis worker), never in the sim worker. The fixture `fixtures/syntax/office-floor.depthmapx.csv` is exported from depthmapX at exactly 1.0 m spacing with the same origin (assumption confirmed in decisions.md).

---

## 8. Occupancy model (brief §5, §2b)

`N_r(h) = A_r × ρ_tag × s_tag,d(h) × k_meas × k_user` — area [m²] × NECB 2020 Table A-8.4.3.3 peak density [p/m²] (T9) × hourly fraction for day type d (NECB A office · C lobby/retail/conference · B dining · G residential · H 24/7; T9; DOE T7 alternate) × one measured-vs-design factor (default 0.41 average / 0.68 peak, S15; alternative Duarte 0.55 cellular / 0.8 open, T14) × designer override.

- **Anchor rooms** (open-plan, cellular, unit) set the population: `P = Σ_anchor ⌊A_r × ρ_tag × k_meas × k_user⌋`, each actor assigned a target (office desks: desk assignment below); present at hour h = `P × s(h)`. **Office day multiplier** `m_d` (day `d` = `scenario.weekday`, §2.4; `day_type` "weekday" only, else 1): pre-hybrid Duarte Mon × 1.05, Fri × 0.85, Tue–Thu × 1.0 (T14); with `scenario.hybrid` on, the §2.1 `hybrid` multipliers Mon 0.95 · Tue 1.18 · Wed 1.15 · Thu 1.05 · Fri 0.63 instead (owner 2026-10-18). `m_d` scales attendance, so for office anchors it multiplies `k_meas` in P — `P_d = Σ_anchor ⌊A_r × ρ_tag × k_meas × m_d × k_user⌋` — and not s(h): the expected present count `P × s(h) × m_d` is the same, and present never exceeds the generated population (s(h) × 1.18 would pass 1 at s = 0.9) (**D**). Duarte's 14–16 h peak re-shape (`office_reshape.peak_hours`) is not built in v1 (deferred to P7 calibration, decisions.md 2026-10-17 carry-overs). Units: 2 + (bedrooms − 1), studio 1 (T10), Schedule G (T9; S18 agrees).
- **Desk assignment** (office anchors; owner 2026-10-18): a desk target is assigned only to an actor who is present; never two actors on one desk. When more actors are present than desks, the overflow takes touchdown seats and each such actor is logged "no desk". **Which desk** (owner 2026-10-20, `occupancy.desk_policy`, §2.5): `"assigned"` (default; "present" above = comes in that day under this policy) — each office-anchor occupant who comes in that day gets its own desk of its anchor room, drawn at random for the simulated day (seeded, `generator` stream, §5, **D**), and keeps it all day, from its first arrival to its last departure, absences included; when an anchor room has more such occupants than desks, the desks go to the occupants with the longest total presence that day (ties: lower actor id) and the rest take the overflow chain (touchdown seats, then a perch), each of their presence intervals logged "no desk" (**A**, coding agent's choice, `7cdc0d1`). `"hot-desk"` — occupants choose in order of arrival, each taking the free desk with the highest §2.1 `desk.hot_desk_score`, so early arrivals get the preferred desks; the desk is held for the presence interval as built (**D**). Under both policies the pool order is unchanged (the anchor room's `assigned` desks, then touchdown seats, as built) and only the choice within a pool changes; the choice is made at generation, when presence intervals are known, so it adds no keyframed state (**D**). (Before 2026-10-20 the spec fixed no order; the build gave each arrival the lowest free desk in drawing order, `population/generator.ts` `deskAssignment`, which filled desks in tracing order.)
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
| 6 Visualisation | `ui/src/layers/*` (incl. `{heatmap,flow,congestion,interaction,syntaxOverlay,grid,plan,actors}.ts`), `ui/src/charts/*`, `ui/src/replay/{Timeline,Replay}.tsx`, `ui/src/ab/*`, `ui/src/export/*`, `ui/src/{app,view}/*`; edits `ui/src/main.tsx`, `ui/index.html`, `ui/src/worker/simWorker.ts` (owner 2026-10-18, question (o)); audit item 7 fix only: `sim-core/src/record/keyframe.ts` (v5, served goal) and the restore path in `sim-core/src/sim.ts` / `actor/*` (decisions.md 2026-10-17). **Scope addition, owner 2026-10-18** (built during Phase 6 after the rework, before the re-asked human gate): behaviour items 1–4 + hybrid (§2.1 `intermediate.*`, `lunch`, `visitor.wait_s`, `hybrid`; §2.4 `weekday`, `hybrid`; §8 desk assignment, day multiplier, noon dip; §9) in `sim-core/src/{config,index,protocol}.ts`, `src/population/*`, `src/events/*`, `src/actor/*`, `src/sim.ts` and `src/record/keyframe.ts` (v6 only if new keyframed state forces it); a 3D browser view of the plan in `packages/ui` (files recorded by the builder); P6 rework design metrics (pure metric computation, e.g. `metrics/design.ts`) in `sim-core/src/metrics/*` (owner 2026-10-18, rework format row); real-plan fixtures `fixtures/plans/arch540-a-private-offices.json` (A, 91 desks), `arch540-b-open-benching.json` (B, 268 desks) (renamed 2026-10-20 in `3a02ed0` from `arch540-fit-b-private.json` / `arch540-fit-a-open.json`: the A / B labels were swapped against the owner's PDF; decisions.md row "ARCH540 A / B label correction"); desk policy (owner 2026-10-20: §2.5 `desk_policy`, §2.1 `desk.hot_desk_score`, §8) in `sim-core/src/{config,index}.ts` and `src/population/*` (incl. `deskScore.ts`), its UI switch `ui/src/runset/deskPolicy.tsx` with hooks in `ui/src/app/App.tsx` and `ui/src/ab/AbView.tsx` (built in `7cdc0d1`) | coding agent; legibility gate (on the arch540 fit A / B plans): Yeony |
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
