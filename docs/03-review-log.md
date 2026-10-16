# Review loop change log

Three reviewers per loop: **Coder** (TypeScript implementer), **Software architect** (does it assemble), **Building-programme expert** (is behaviour modelled the way an architect expects). Stack assumed: browser / TypeScript. Both diagrams reviewed together.

---

## Loop 1

### Flagged → changed

| # | Raised by | Gap | Change made |
|---|---|---|---|
| 1 | Coder, Architect, Programme | "One Web Worker per person" is unimplementable; worker boundary and UI↔worker protocol undefined | One **Sim worker** subgraph wraps layers 3–5; UI sends *run config*, worker returns *batched frames* and *transferable accumulators* |
| 2 | Coder | "Tick" undefined; P2 gate untestable | Spec now fixes **dt**, substeps per frame; P2 gate is `steps·dt = dist/1.3 ± dt` |
| 3 | Coder, Architect | No seed → A/B is noise, replay gate unstatable | **Seeded PRNG** from run config; gate "same seed ⇒ byte-identical log"; A/B = N seeds, mean ± CI |
| 4 | Coder | Trajectory log as JS objects = GBs | LOG = Float32Array frames + keyframes; **incremental accumulators** in worker for heatmap / flow / density |
| 5 | Coder, Programme | plan.json missing units, door width/direction, obstacles, targets, levels, semantics | JSON node lists all fields; semantic vocabulary (programme tag, capacity, access class, is_circulation, bookable) decided in Phase 0 |
| 6 | Coder | Profiles / parameters frozen in code; calibration can't edit them | **Run config (JSON)** node; calibration tunes config, not code |
| 7 | Coder, Architect | Recorder after crowd → P2/P3 gates have nothing to measure | Minimal recorder + replay moved into **P2** |
| 8 | Coder, Architect | P1 gate "correct path" untestable; A* lives in P2 | P1 gate = graph edge count + grid connectivity, runs in Node; path test in P2 |
| 9 | Coder | Navmesh vs grid left open | **Walk grid v1**, navmesh later |
| 10 | Coder | Encounter detection per actor is O(n²) | **World pass** with spatial hash; event record `(a, b, t0, t1, cell)` |
| 11 | Coder, Architect | Sim core must be dependency-free from P1 to fold into massing tool | Spec: pure TS package, no DOM, tested in Node |
| 12 | Architect | BRIEF and SPEC both "own" schema and metrics | **SPEC node added to architecture diagram**; schema / clock / encounter rule / metrics come from SPEC, paradigm / profiles / parameters / validation plan from BRIEF |
| 13 | Architect | Researcher A's template can't produce encounter definition or metric list | Template adds *metrics reported*, *encounter definition*; BRIEF lists vocabulary, encounter definition, metric list |
| 14 | Architect | Population generator has no build phase | New **P3 Population & events** phase |
| 15 | Architect | DM's choice changes nothing downstream (hybrid hardcoded) | DM reframed as *confirm or reject default hybrid*; SPEC emits the phase plan |
| 16 | Architect | No human gates; CRIT unowned | **you** owns CRIT; **you: brief OK?** and **you: spec OK?** gates; **you: legible?** after viz |
| 17 | Architect | GH exporter last; nothing feeds Phases 1–6; massing tool absent as a plan source | P1 has fixture plans + GH exporter stub (you); **Massing tool plan generator → plan.json** |
| 18 | Architect | No run / parameter versioning | **Run record** (plan id · param-set id · seed · build hash) |
| 19 | Architect, Programme | Calibration unrealistic for a designer; tolerance undefined; CMP fed only by charts | **Three-tier validation data** (literature · one reference building with manual counts + its plan.json · face-validation); **face-valid?** gate before quantitative CMP; CMP fed by LOG, EV, CH; tolerances from brief |
| 20 | Architect | "model wrong → DM" undefined | DM → SPEC revision, affected phases only |
| 21 | Programme | No levels, no elevator; core/stair goal unreachable | **Vertical links** (stair walk edge, elevator wait ≈ interval/2 + capacity); **Vertical movement** agent step; P1 and P4 gates |
| 22 | Programme | Event-centred paradigm absent: no group events, no spontaneous events from encounters | **Event manager** (participants 1..n, space requirement, trigger, preconditions, conflict resolution); ENC → spontaneous event; P3 gate "3-person meeting waits" |
| 23 | Programme | Destinations are rooms, not targets (desks, seats) | targets[] in plan.json; auto-generated from occupancy/m² if none drawn; generator assigns seats |
| 24 | Programme | No service points / queues; roles under-specified | **Service points & queues** step; roles: occupant · visitor (host, access-limited) · staff/FM · mobility class |
| 25 | Programme | No scenario (day, hour, occupancy fraction) | **Scenario** node; A/B only at same scenario |
| 26 | Programme | Metrics aren't the ones designers use | **Static plan metrics** (area schedule, circulation ratio, walk distances) computed before sim; utilisation and queue wait added to charts |
| 27 | Programme | Syntax on adjacency graph can't match depthmapX | VGA on walk grid + depth/choice on graph; P6 gate split accordingly |
| 28 | Programme | Observational study should revise criteria; RB missing buildability questions | RA -.-> CRIT edge; RB Q5–Q7 (conflict handling, space representation, how papers validated) |
| 29 | Programme | GRAPH → SCHED unlabelled; A* ignores how people choose routes | Labelled *nearest-available destination choice*; optional dashed SYN → ROUTE cost weighting |
| 30 | Architect | DWELL dead end | DWELL → FSM (done) and DWELL → EV |

### Flagged → rejected or deferred (with reason)

- **Full elevator dispatch simulation** (Programme, gap 1): kept as a simple wait ≈ interval/2 + car capacity model for v1. A dispatch model is its own project; note it in the brief's gap list.
- **Navmesh** (Coder, gap 10): deferred like DXF; grid A* with string pulling covers v1.
- **Syntax-weighted routing** (Programme, gap 11): kept as an optional dashed edge, not core, because the decision maker has not yet confirmed the hybrid.
- **Accessibility route checks against VBBL** (Programme, gap 4): mobility class is in the roles; a code-compliance check is out of scope for this tool and belongs in the timber/VBBL tool.

### Assumptions now stated on the diagrams

- The massing tool is the same stack (Vite/React); SPEC must confirm.
- Furniture is often not drawn at design stage, so targets are auto-generated when absent.
- Room-semantic vocabulary is decided in Phase 0, not invented by the coding agent.
- Reference-building data is manual counts, not badge/Wi-Fi.

### Kept unchanged (all three reviewers agreed)

Phase 0 structure (criteria first, template, critic loop, gap loop); layer order; numeric gates (1.3 m/s, ≈1 p/s per m door); global route vs local steering split; trajectory/event log split; `model wrong → DM` escape; `USE → validation data` feedback; export formats; folding into the massing tool.

---

## Loop 2

Loop-1 status as reported by the reviewers: Coder 11/12 resolved, 1 partly (gates still had "± x %"); Architect 9/12 resolved, 3 partly (hybrid still drawn as default, run record unwired, viz review before charts); Programme 11/12 resolved, 1 partly (event manager had actor→event dependency backwards). All "partly" items are addressed below.

### Flagged → changed

| # | Raised by | Gap | Change made |
|---|---|---|---|
| 1 | Coder, Architect | Route → vertical → service → steer drawn as a pipeline every actor runs every step; A* per step would kill the budget | Agent redrawn as an **FSM with states** Routing (on new goal, route cache) · Moving · Queued · Riding/Stair · Dwelling; Route → Steer direct; service and vertical are states with "done" edges |
| 2 | Coder | Discrete events inside a fixed-dt loop: no step order, no stable actor order → seed determinism fails | **Step order** node: due events → actors by id → world pass → record; ENC-spawned events fire at step + 1 |
| 3 | Coder, Architect | No control plane between worker and UI; transferred accumulator buffers detach; "N seeds" streaming full frames stalls UI | **Worker protocol** node (contract 3): start/pause/step/seek/abort/speed, headless metrics-only runs, frame batches at record-rate, accumulator *snapshot copy* on request |
| 4 | Coder | Density is a sim input, not just a recorder output | **Density grid per level (this step)** → steering and → accumulators |
| 5 | Coder, Architect | No run persistence or aggregation; A/B across different builds silently compared | **Run set** (IndexedDB): paired runs, same seeds, same build hash, mean ± CI, refuses cross-build compare; run record wired from config + plan and consumed by CMP |
| 6 | Coder | VGA on a 0.25 m grid is ~10⁸ pair checks | VGA on a **coarse 1 m grid in an analysis worker**, matching the depthmapX fixture |
| 7 | Coder, Architect, Programme | Gates in P3–P6 not runnable: "± x %", observations rather than assertions, circular arrival test, tautological replay test | Every gate now an assertion with a number or "± tol from spec": fundamental-diagram check (2 p/m² → 0.6–0.7 m/s), door throughput 0.8–1.2 p/s for a 1 m door with 100 actors, queue length ≥ k, sensitivity test (move café → flow shifts), scrub-then-play ≡ continuous play, lint gate (no `Math.random` / `Date.now` in core), Node log ≡ worker frames |
| 8 | Architect | Scenario had no source; profiles sourced from both brief and config; `TUNE → CFG → CMP` skipped the re-run | Brief → run config only; config → scenario & profiles; **Re-run N seeds** between config edit and compare |
| 9 | Architect | Same digits for architecture layers and build phases | Architecture layers lettered **A–G**; digits reserved for phases |
| 10 | Architect | Viz reviewed before charts existed; static metrics built late | **Static plan metrics into P1**; **P5 Metrics before P6 Visualisation**; legibility review covers charts |
| 11 | Architect | Worker/UI protocol had no build phase; replay view in a Node-gated phase | P2 builds worker wrapper + protocol with gate "Node log ≡ worker frames"; P2 keeps only a throwaway debug view; real replay in P6 |
| 12 | Architect | Phase 7 ownership split unclear | Face-validation and count sheet: **you**; compare: analysis agent; config edits: agent proposes, you approve |
| 13 | Architect | Diagram too dense to be a build guide | Labels capped at ~3–4 lines; long field lists moved to the **spec appendix** (below); the four cross-boundary contracts named explicitly |
| 14 | Programme | Actor-schedule-first is backwards relative to the Kalay/Schaumann framework; conflict resolution had no state | **Event-centric**: generator → event manager (events claim actors; actor state, space state, priority/interrupt, composite events) → per-actor agenda (derived); P3 gate "spontaneous chat dropped when meeting has priority" |
| 15 | Programme | Calibration compared unobservable quantities (travel time, dwell, encounters) → loop can never pass | CMP compares **only observables**: door counts per window, occupancy snapshots, queue-length snapshots; travel time/dwell covered by tier-1 gates; encounters face-validated only; observation protocol fixed (count sheet, 3 windows × 2 days) |
| 16 | Programme | Proximity-for-T mis-measures interaction (queues count, corridors don't) | Encounter detector classifies **planned / chance / co-presence**; queued actors excluded; chance encounters are the headline metric |
| 17 | Programme | Gates tested mechanics, not that programme drives behaviour | P3 gates: visitor never enters private; full bookable room → next nearest free; wheelchair never via stair; P4 sensitivity test |
| 18 | Programme | Everything office-flavoured; massing tool produces residential plans | **Building-type preset** (office · residential · mixed-use) in scenario/profiles; `unit` (household) in vocabulary; office + residential fixture plans from P1 |
| 19 | Programme | Events need sub-room zones (elevator lobby, waiting area) | `zones[]` in plan.json; event space requirement is a query (tag · capacity · free) |
| 20 | Programme | Stair edge had no length or speed | Stair: length ≈ 1.6 × rise, 0.6–0.8 m/s, capacity per m; P2 gate for 2-level travel time |
| 21 | Architect | Face-valid had no "no" branch in architecture; massing-tool exporter had no phase | Both added |

### Flagged → rejected or deferred (with reason)

- **Split the architecture into two diagrams** (Architect gap 7): rejected because you asked to see the whole thing holistically. Compromise: layers lettered, labels shortened, field lists moved to the appendix.
- **Multi-actor movement in P3** (Coder gap H): accepted as "constant speed, no steering" in P3 rather than a new phase.
- **Hybrid still drawn as the default** (Architect loop-1 gap 4, now "partly"): kept, explicitly labelled a default the decision maker confirms or rejects; if rejected, the SPEC revision edge handles the change.

### Assumptions now stated

- Massing tool is the same stack and will generate mostly residential / mixed-use plans.
- Reference-building data is a clipboard count sheet, not instrumentation.
- VGA grid spacing must match the depthmapX fixture exactly for the gate to be meaningful.

---

## Loop 3 (final)

Loop-2 status: Coder 8/8 resolved; Architect 7/8 resolved, 1 partly (density, by your choice to keep one holistic diagram); Programme 7/7 resolved. Architect's verdict on whether the pair of diagrams + appendix is enough for the Architect agent to write spec.md: **yes**, with the parameter table, vocabulary and metric definitions arriving from the Phase 0 brief as designed.

### Flagged → changed

| # | Raised by | Gap | Change made |
|---|---|---|---|
| 1 | Coder, Programme | **No building entrance / exit** in plan.json; no level id on entities; vertical links not located; generator has no legal arrival points. For Vancouver towers the answer flips on this (parkade elevator vs street, separate residential/commercial lobbies; a "typical floor" export with no ground level yields an empty run) | `entrances[]` (door ref · level · kind: street / parkade-elevator / loading · arrival share) in contract 1; every entity carries `level`; vertical links located on both levels; loader rejects a plan with no entrance (P1 gate); scenario states levels in run and arrival share per entrance; P2 "arrival at entrance"; P3 gate "arrivals split across entrances" |
| 2 | Coder | `doors[].edge` undefined; wall passability unstated | Doors are `segment + rooms (derived if absent)`; rule: room boundaries impassable except at door segments, adjacent polygons share edges within ε; P1 gate "walls impassable except door segments" |
| 3 | Architect | Density grid labelled "this step" but steering runs before the world pass | Relabelled "(previous step, read by steering)" |
| 4 | Architect | P2 gate needs the stair state, listed only in P4; P3 gate needs a spontaneous event but the encounter trigger is P4 | P2 deliverable "FSM incl. stair state"; P3 note "spontaneous events rule-triggered here; encounter-triggered from P4" |
| 5 | Architect | Analysis worker in architecture had no build phase | Named in P5 |
| 6 | Programme | Static metrics and face-validation scenes were office-only | Residential metrics (units per core, corridor length per unit, unit door → elevator distance) in static metrics and P5; residential face-validation scene (5–7 pm elevator lobby + parcel room) |
| 7 | Programme | Near-zero chance encounters in residential corridors could read as a bug | Co-presence labelled "the residential corridor metric"; note added to the brief contents in the appendix |

### Deferred to spec.md (not diagram-level)

PRNG algorithm choice; `seek` semantics (UI-side scrub over received frames vs worker re-simulation from t); Rhino coordinate convention (axis and units). The architect agent settles these in P2.

### Stated assumption

The massing tool exports the ground floor, not only a typical floor. If it does not, the tool needs a ground-floor plan from Rhino before any residential run is meaningful.

---

## Spec appendix (field lists moved off the diagrams)

**Researcher A template per paper:** core abstraction (actor · event · space · narrative) · inputs required · outputs produced · validation method and result · metrics reported · how interaction/encounter is defined · what is left unsolved · borrowable directly vs inspiring only.

**Researcher B questions:** Q1 parameter data the papers model but don't quantify (dwell by programme, walking speed, encounter distance) · Q2 open code implementing these frameworks · Q3 what citing literature has done since · Q4 what observed data a designer can realistically collect · Q5 how the framework resolves event conflicts · Q6 how spaces are represented (semantic zones vs geometry) · Q7 what validation the papers actually performed.

**plan.json (contract 1):** units (m) · origin · coordinate convention (from Rhino, confirmed in spec) · levels[]; **every geometric entity carries `level`**; rooms[] {level, polygon, programme tag (fixed vocabulary), capacity, access class (public/staff/private), is_circulation, bookable, unit (household size)}; zones[] {level, polygon, tag, capacity}; targets[] {level, point, type: desk/seat/counter/equipment, assigned/shared}; obstacles[] {level, polygon}; doors[] {level, segment [p1, p2], rooms [a, b] (derived by boundary containment within ε if absent), width, direction, access-controlled}; **entrances[]** {door ref, level, kind: street / parkade-elevator / loading, default arrival share}; service_points[] {level, target, servers, service-time distribution, queue area}; vertical_links[] {type: stair/elevator, from {level, point or zone}, to {level, point or zone}, stair length (≈ 1.6 × rise), elevator interval and car capacity}. Rules: room boundaries are impassable except along door segments; adjacent polygons share edges within ε; a plan with no entrance is rejected by the loader; each entrance implies an `outside` graph node.

**Run config (contract 2):** parameter table (speeds, density→speed curve, door/stair capacities, encounter r and T) · actor profiles and role mix · building-type preset (office · residential · mixed-use) · scenario (day type, time window, occupancy fraction, **levels in the run: ground + N typical floors**, **arrival share per entrance**) · seed · dt · duration · record-rate.

**Worker protocol (contract 3):** control messages (start, pause, step, seek, abort, speed) · headless flag · frame batches as transferable Float32Array at record-rate · accumulator snapshot on request · run record on completion.

**Run record (contract 4):** plan id + hash · config id + hash · seed · build hash · timestamps · summary metrics.

**Sim clock and step order:** fixed dt (0.1 s default), N substeps per render frame; each step: 1 due events → 2 actors in id order → 3 world pass (encounters, density) → 4 record; spontaneous events spawned in step n fire in step n + 1; sim core contains no `Math.random` or `Date.now`.

**Residential note for the brief:** under the residential preset the "chance encounter" headline will be near zero in corridors by design; corridor **co-presence** is the residential interaction metric, and lobby / parcel room / amenity floor are where chance encounters are expected. State this in the brief so an empty headline is not read as a bug.

**Tolerances (the "tol" in every gate):** set in spec.md from the brief's parameter table; defaults until then: speeds ± 10 %, throughput ± 20 %, VGA integration ± 5 %, arrival histogram ± 10 % per bin.

---

## Phase 0 outcome (2026-10-16) — supersedes the gate numbers above where they differ

From `docs/research/brief.md` §3–§5 (Decision maker, Critic HOLDS): paradigm = hybrid with the event manager deferrable (v1 schedule + nearest-feasible + crowd movement; v2 scheduler behind a toggle). Corrected gate values: Kladek 0.61 m/s at 2 P/m²; door 2.0–2.25 p/s per m; stair 0.48 ± 0.16 m/s along slope with LOS lookup and ρ cap 3.4; elevator wait 0.5–0.6 × interval. Headline interaction metric = co-presence per space per snapshot with S37/S38 posture codes; VGA integration plausibility-only. Tier-2 validation = one observer, one office building, hourly rounds ≥ 3 days (≈ 36 person-hours); residential tier 3 only in v1. Full parameter table with sources: brief §5.
