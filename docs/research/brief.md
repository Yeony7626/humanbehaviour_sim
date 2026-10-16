# Phase 0 — Design brief (working document)

Status: criteria written · **Researcher A done (2026-10-16)** · Researcher B pending · Decision pending · Critic pending · Owner approval pending

## 0. Decision criteria (owner: Yeony — written before any paper is read)

An approach passes if it:

1. covers all five goals: speed · dwell · path choice · programme-driven behaviour · interactions;
2. can be built as a browser tool (TypeScript, Web Worker sim core) by a coding agent in a reasonable time;
3. has a credible validation path a designer can execute (count sheet in one reference building + face-validation);
4. stays legible to a designer (inputs they can supply, outputs they trust — the observational study speaks to this);
5. takes its inputs from a Rhino / massing-tool plan export (plan.json).

Researcher A may propose revisions to these criteria from the observational study; the owner accepts or rejects them.

## 1. Researcher A — paper comparison table

Papers: **[OBS]** Hong, Schaumann, Kalay 2016, *Human behavior simulation in architectural design projects: an observational study in an academic course*, CEUS 60. **[CF]** Schaumann et al. 2016, *A computational framework to simulate human spatial behavior in built environments*, SimAUD. **[APM]** Sopher, Schaumann, Kalay 2016, *Simulating human behavior in (un)built environments: using an actor profiling method*, WASET IJCIE 10(12). Citations are to section / table / figure of each paper.

| Template row | [OBS] Observational study | [CF] Computational framework | [APM] Actor profiling |
|---|---|---|---|
| **Core abstraction** | Agent-based: *Virtual Users* — autonomous, anthropomorphic, goal-driven agents in a 3D game engine (3DVia Virtools). Behaviour = grid obstacle avoidance + fastest route, social proximity (Hall), social norms (yield at doors), personal traits (§4.3). No events, no coordination layer. | **Event-based**: an *Event* binds actors (who), activity (what), spaces (where); decision-making lives in Events, not agents (§2.2). Events have pre-conditions, performing procedures, post-conditions, alternative plans, abort (§3.4); hierarchical sub-events; compositions = *narratives*. Planned (time-triggered) vs unplanned (situated). An *Event Manager* resolves conflicts for the same actor or space (§3.4). Four databases: space, actors, activities, events (§3, Fig 1). | Same EBM; adds the *Actor Profiling Method*. Actors have **no** decision or perception; Events control them; the profile *modulates* execution (§II.C, Fig 2). Profile template: Characteristics · Abilities · Preferences · State · Knowledge (§III, Fig 3–4). |
| **Inputs required** | 3D setting model (3DS Max); VUser profiles designed by students: shape, role (age, occupation), walking speed, posture (§5.1.1); behaviour rules deduced from observing real people in similar settings (§4.2); population size 100–600 (§5.2.3); targets assigned per user type by random function with preferences (§5.2.3); what-if scenarios (bus arrival, street performance, population surge) (§5.2). | Space subdivided into hierarchical *activity zones* with static attributes (geometry, affordances, semantics) and dynamic ones (current use, people list, density, noise, light) (§3.1, Table 1). Actor taxonomy by role; static (type, role, age, gender, experience) + dynamic (stress, tiredness, thresholds, knowledge, social relations) (§3.2, Table 2). Activity list per role, parametric (§3.3). Event scripts (Fig 3). Procedure data from direct observation + staff interviews (§4). Revit + Unity/C#. | Zone-based layout (patient rooms, corridor, nurse station) in Revit; actor profiles per template; event scripts in Unity (§IV). Role-based access rights (visitor cannot enter nurse station unless invited) (§III.A). Walkability pace by state (§III.B). Preference tolerance scales for occupancy, light, noise (§III.C). Knowledge = known spaces with access location + known actors, may be partial or false (§III.E). |
| **Outputs produced** | Observable 3D animation, videos, snapshots; walking distances / times / patterns (Fig 3a); traffic routes (Fig 4a); occupation capacity and density (Team C); bottleneck detection (Teams A, D). | Real-time visualisation or data log (§3.5). Fig 4: coloured circulation paths per nurse, dotted red lines at nurse–visitor interactions. Tables 3–5: **per actor** (rooms, patients visited, time, walked distance, interactions); **per event** (visitor count, mean length of stay, interactions); **per space** (time of use, occupancy rate by role, interactions). | Schematic narrative traces only (Fig 9–10): first-time visitor asks secretary then finds patient; experienced visitor goes direct; patient-check changes room semantics to "clinic", visit relocates to day-room. No numbers. |
| **Validation method & result** | None against reality — explicitly out of scope (§6). Qualitative study: 4 teams, 12 students, assignments + videos + survey (§4.4). Finding: students iterate goals (functional → psychological/social), iterate solutions in 3 modes, learn from unexpected outcomes (§5–6). Limits: n = 4, teacher bias (§6). | None — "feasibility" demonstration; field validation is future work (§6). Inputs grounded in observation and interviews (§4). | None — "work in progress" (§V). Preference categories grounded in healthcare POE literature (refs 35–43). |
| **Metrics reported** | Walking distance, time, pattern; dimensional appropriateness; accessibility; occupation capacity; density; bottlenecks (§5.1.1). Non-quantified: privacy, intimacy, coziness, "sense of being with others" (§5.1.2). | §3.5 list: travel time, distance, circulation paths, activity durations, *interferences*, space utilisation. Case: walked distance, interaction count, patient waiting time, occupancy rate, time of use (Tables 3–5). | None quantitative. Implicit: length of stay (Fig 6b), route choice, unplanned encounters. |
| **How interaction / encounter is defined** | Not formalised. Social proximity distance scaled by acquaintance (§4.3). Spontaneous social interaction and collaboration could not be scripted by students — needs a higher-level coordination system (§6). | An *unplanned event* that emerges when two planned events share space-time (nurse and visitor meet in corridor) (§4). The Event Manager decides whether the nurse can be interrupted and for how long, from politeness / tiredness / stress (§3.4, §4). Counted per actor, per event, per space (Tables 3–5). Perception is mediated by zones (zone knows who is in it); sight lines ignored as an accepted trade-off (§3.2). | *Talking ability*: availability to initiate or respond to an encounter, triggered by presence of other actors, conditioned on state (health, sleeping) and familiarity (§III.B). Knowledge gaps generate aided-wayfinding encounters (ask secretary) (§III.E, §IV). |
| **What is left unsolved** | Validity vs real behaviour; shortest-path routing produced "abnormal" shortcuts (soldier jumps off bridge) — no cognitive wayfinding (§5.3.2, §6); spontaneous encounters; large populations hide micro-interactions (§5.1.2). | Field validation; generalisation beyond hospitals; the **movement model is unspecified** ("depends on spatial, social conditions, knowledge", §3.2) — no speed, density or steering rule; only 3 event types tested; scale (§5–6). | Validation; limits of the knowledge formalism (what is stored / forgotten); response to space semantics; learning (§III.E, §V). No movement model either. |
| **Borrowable directly** | (1) The three ways designers actually use a sim: compare prototypes (A/B), refine one plan to detail, sweep user variables on a fixed plan — population 100→600 (§5.2) → our A/B + scenario sweep. (2) What designers could supply as inputs: roles, walking speeds, targets with preferences, population counts, what-if scenarios (§5.1.1, §5.2.3) → the input surface of our run config. (3) Population surge as the standard what-if (§6). (4) Observing the *animation*, not charts, is what triggered goal reframing (§5.1.2, §6) → replay is a first-class output. | (1) Event structure: pre-conditions · procedure · post-conditions · alternative plan · abort (§3.4) → our Event manager. (2) Planned vs unplanned events; Event Manager conflict rule for shared actor / space (§3.4) → our priority / interrupt. (3) Zone-mediated perception: the zone counts its occupants, no sight lines (§3.2) → our density grid / zone occupancy, cheap. (4) Hierarchical zones (ward → room → bed area) (§3.1) → our rooms + zones. (5) Output tables per actor / per event / per space (Tables 3–5) → our metric templates. (6) Paths + interaction markers drawn together (Fig 4) → our flow map + interaction layer. | (1) Role-based access rights (§III.A) → our access class. (2) Walking pace tied to profile and state (age, fatigue) (§III.B) → our mobility class and speed distribution. (3) Occupancy tolerance → actor leaves a crowded zone (§III.C) → simple crowding rule. (4) Talking availability conditioned on state → our "chance encounter only when both available, not queued" rule. (5) Dynamic space semantics (room becomes "clinic", visit relocates) (§IV case B) → our bookable / occupied space state. (6) First-time visitor needs reception to learn the destination (§IV case A) → our visitor-via-reception rule. |
| **Inspiring only** | Anthropomorphic 3D figures claimed important for designer reflection (§6) — we use 2D; psychological goals (coziness, privacy). | Environmental attributes (noise, smell, light); stress / tiredness dynamics; full narratives. | Hunger / fatigue; false knowledge; informing / leading abilities. |

### Cross-paper observations (Researcher A)

- All three papers come from one group and one paradigm. **None specifies a movement model** (speed, density, steering) and **none validates against observed behaviour**. The event layer is well described; the crowd layer is absent. This is the strongest argument that a *hybrid* is required, not a choice between paradigms: the papers supply the "what people do", not the "how they move".
- The only outputs with numbers (CF Tables 3–5) are per actor, per event, per space — the same three views our Layer F charts should offer.
- Interaction in these papers is an *event* that the manager admits or refuses, not a proximity test. Our planned / chance / co-presence classification is compatible if "chance" = an admitted unplanned encounter event and "co-presence" = proximity that the manager did not admit.
- [OBS] §6: shortest-path routing produced shortcuts no person would take. Our walk grid respects walls and levels, but the "abnormal shortcut" check should be a P2 test (path never crosses a wall; no level change without a vertical link).

### Proposed revisions to the decision criteria (owner accepts or rejects)

- **Criterion 4 (designer-legible), refine:** the inputs a designer could actually supply in [OBS] were roles, walking speeds, targets with preferences, population counts, and what-if scenarios (§5.1.1, §5.2.3). The run config should expose exactly these and hide everything else behind presets.
- **Criterion 1, add a sub-point:** the tool must support the three iteration modes observed in [OBS] §5.2 — A/B of prototypes, refinement of one plan, and parameter sweeps on a fixed plan (population surge as the default sweep).
- **Criterion 4, add:** replay / animation is a required output, not optional; in [OBS] it was the animation, not the metrics, that changed design goals (§5.1.2, §6). Assumption to flag: 2D dots will serve where [OBS] used 3D figures.

### Questions for Researcher B (3–7, bounded)

1. **Movement parameters the papers omit.** [OBS] cites Tabak, de Vries & Dijkstra 2010, *Simulation and validation of human movement in building spaces* (EPB 37) — a validated office movement model. What walking speeds by role / age, density→speed relation, and dwell distributions did it (and work citing it) use, and against what observations was it validated?
2. **Open code.** Does any later work by Schaumann / Kalay / Gath-Morad (Rutgers, Technion, e.g. the "Join" platform, "narrative" simulations, cogARCH) publish code or a formal schema for events, zones and actor profiles that we can study rather than reinvent?
3. **Validation since 2016.** [CF] §6 lists field validation as future work. Did later papers in this line validate an event-based simulation against an observed building, with what metrics and what error?
4. **Encounter thresholds.** What radius / duration / posture thresholds have been used to define a "chance encounter" in office and hospital studies (e.g. Sailer & Penn, Backhouse & Drew, Allen), so our r and T have a source?
5. **Dwell and arrival data by programme** for office and residential (occupancy per m² or per unit, arrival / departure curves, time in meeting room / café / lobby / parcel room), with sources a designer could cite.
6. **What a designer can observe.** Beyond the count-sheet protocol we assumed, is there any published, low-cost observation protocol for calibrating a pre-occupancy simulation (e.g. from POE practice) that we should adopt instead?

### To record in decisions.md

- Researcher A finds no movement model and no validation in the three papers; the papers inform the event layer only. Default hybrid stands pending Researcher B's answers on Q1 and Q3.
- Assumption: 2D representation suffices where the observational study used 3D anthropomorphic figures.
- Assumption: "chance encounter" in our tool = an admitted unplanned-encounter event in the papers' sense; "co-presence" = proximity not admitted as an event.

## 2. Researcher B — answers with sources

- Q1 parameter data the papers model but do not quantify (dwell by programme, walking speed, encounter distance):
- Q2 open code implementing these frameworks:
- Q3 what citing literature has done since:
- Q4 what observed data a designer can realistically collect (validation data):
- Q5 how the framework resolves event conflicts:
- Q6 how spaces are represented (semantic zones vs geometry):
- Q7 what validation the papers actually performed:
- Outputs: parameter table with sources · code / tool list · gap list · candidate validation datasets

## 3. Decision maker — scoring

| Criterion | Event / narrative | Crowd-dynamics | Hybrid (default) |
|---|---|---|---|
| 1 five goals | | | |
| 2 buildable | | | |
| 3 validation path | | | |
| 4 designer-legible | | | |
| 5 Rhino inputs | | | |

Decision: confirm / reject default hybrid — reason —
Gaps sent back to Researcher B (if any):

## 4. Critic

Arguments against the chosen approach:
Claims that do not trace to a source or a stated assumption:
Goals not answered:
Verdict: holds / does not hold — named issues:

## 5. The one-page brief (final)

- Backbone paradigm:
- What is borrowed from each paper:
- Parameter table with sources (speeds, density→speed, door/stair/elevator capacities, dwell distributions, encounter r and T):
- Room-semantic vocabulary (programme tags, access classes, zone tags, building-type presets):
- Encounter definition (planned / chance / co-presence):
- Metric list (static plan metrics, simulated metrics, residential metrics):
- Known gaps and how each is handled:
- Validation plan: three tiers, observation protocol (count sheet, 3 windows × 2 days), tolerances per metric:
- Residential note: chance encounters in corridors ≈ 0 by design; co-presence is the corridor metric.

Owner approval: ☐ brief OK (date)
