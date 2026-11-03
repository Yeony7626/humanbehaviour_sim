# Phase 0 — Design brief (working document)

Status: criteria written · Researcher A done · Researcher B done · Decision maker done (revised once) · Critic: HOLDS · **Owner approved 2026-10-16**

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

Convention: **[v]** = number read in the fetched source; **[r]** = recalled, not verified. Source numbers refer to the list at the end of this section.

### Q1 Parameter table

| Parameter | Value / range | Population / context | Source |
|---|---|---|---|
| Free walking speed | 1.34 ± 0.26 m/s, span 0.5–2.2 m/s [v] | mixed adults, literature aggregate | Weidmann 1993 via [S1] |
| Speed by age / sex | men 40–49: 1.43 m/s (highest); women 80–99: 0.94 m/s (lowest); 41 studies, 23,111 subjects [v] | healthy adults, normal pace | Bohannon & Williams Andrews 2011 [S2] |
| Desired-speed modelling range | 1.00–1.60 m/s [v] | generic | Bosina & Weidmann 2018 [S3] |
| Density → speed (Kladek / Weidmann) | v = 1.34·(1 − exp(−1.913·(1/ρ − 1/5.4))), ρ in P/m², jam 5.4 P/m² [v] | planar flow | [S4], jam density confirmed by Seyfried 2005 [S5] |
| Walkway LOS (Fruin / HCM) | A ≥ 12 m²/p, ≥ 1.3 m/s · C 2.2–3.7 m²/p, 1.22–1.27 m/s · E 0.6–1.4 m²/p, 0.76–1.14 m/s · F ≤ 0.6 m²/p [v] | public walkways | FHWA 98-107 Table 2 [S6] |
| Stair LOS (horizontal speed) | A ≥ 1.9 m²/p, 0.53 m/s · C 1.1–1.6 m²/p, 0.48 m/s · E 0.5–0.7 m²/p, 0.40 m/s [v] | stairs | FHWA 98-107 Table 9 [S6] |
| Stair speed along slope | 0.48 ± 0.16 m/s mean (4 office towers, n ≈ 3,000); over-50s 0.49; mobility-impaired 0.33 ± 0.16 [v] | office drills | Peacock, Hoskins, Kuligowski 2012 NIST [S7] |
| Door capacity | ≈ 3.1 P/m/s (lab); 2.0 P/m/s with 5 % mobility-impaired; Dutch code 2.25 P/m/s; leaf swinging into path 2.2 P/m/s [v] | evacuation experiments | Daamen & Hoogendoorn 2010 [S8] |
| Lanes per width | 1 lane 0.5–0.7 m · 2 lanes 0.8–1.1 m · 3 lanes 1.2–1.4 m [v]; stair max density 2.9 (lab) / 3.4 (field) P/m² [v] | corridors, doors, stairs | Vanumu et al. 2017 [S9] |
| Elevator, office | up-peak 7 % of population / 5 min (historical 15 %); interval 20–30 s; average wait ≈ 0.5–0.6 × interval; lunch 3–5 % each way; 50 % of 1st-floor occupants use stairs [v] | UK offices | [S10], CIBSE Guide D [S11] |
| Elevator, residential | two-way peak 5–8 % of population / 5 min, 50/50 up-down, late afternoon; interval < 50–70 s; AWT 25–42 s; persons/unit studio 1–2 · 1-bed 1.5–2 · 2-bed 2–4 · 3-bed 3–6; door 2 s open / 3 s close; board 1.2 s, alight 1.0 s per person [v] | N. American residential | Peters Research [S12] |
| Office density | 9.6 m² per workplace (2018, 84 occupiers); 24 % of workplaces < 8 m²/person [v]; 10 / 14 / 19 m²/person (BS / BCO / NAO) [v] | UK offices | BCO 2018 [S13], Bunn [S14] |
| Desk utilisation | average 41 %, peak 68 % [v] | offices | [S15] |
| Office presence curve | 10 % at 07:00, 95 % at 09:00, 50 % at lunch, falling from 17:00 [v] | office (DOE prototype) | Goldstein, Tessier, Khan 2011 [S16] |
| Presence by role (own office / other / aux / out) | researcher .85/.01/.02/.02 · manager .72/.01/.02/.15 · secretary .63/.03/.02/.10 [v] | research office | [S16] Table 10 |
| Meeting | 60 min, 3–7 people; 1 random 09:00–11:30 + 1 fixed 14:00 daily [v] | office | [S16] Table 9 |
| Hospital activity durations | food distribution 2–5 min · treat patient 5–10 · patient check 10–15 · shift change 20–30 · bathroom 5–30 [v] | ward, observed | Schaumann et al. 2017 [S17] |
| Residential presence | all home until 06:00; sharp fall to 09:00; ≈ 0.3 until 15:00; gradual return after; 42–44 % of under-55s absent 8–12 h [v] | US ATUS 2006–17 | [S18] |
| Tabak, de Vries & Dijkstra 2010 | Model = USSU: skeleton (scheduled) activities + intermediate activities (drink, toilet, printer) predicted by S-curve vs probabilistic method; location choice = nearest feasible by graph distance. Validated by web diaries + RFID tracking in a TU/e staff building on time percentage, mean duration, mean frequency, mean walking distance (t-test, correlation, variability). **Numeric error not retrievable** (paywall / truncated PDF). No walking speed or density rule reported. [v for structure] | office | [S19] [S20] |

### Q2 Open code
- **Schaumann / Kalay / Gath-Morad line: no public code.** JOIN (2019) is built on SyDEVS (Autodesk, open-source C++ DEVS) + SteerSuite (open-source C++ steering: social force, PPR, ORCA) [v] [S21] [S22]. The 2017 narrative prototype is Python + YAML on PythonPDEVS, unreleased [v] [S17]. Gath-Morad's cogARCH is Unity + A*; data only on GitHub, code on request [v] [S23]. OccSim (Autodesk 2021): Unity + Stateless FSM, unreleased [v] [S24].
- **Formal schemas:** Schaumann 2017 Table 2 — space members (name, geometry, function, status; static / dynamic / method) and the narrative tuple (parameters, priority, instructions, priority function) [v] [S17]. Nothing machine-readable published.
- **Browser-usable libraries:** `recast-navigation` (npm, WASM Recast/Detour: navmesh generation, Crowd agents with max speed / acceleration / separation, off-mesh links, TypeScript) [v] [S25]; `rvo2` on npm is a native node binding, not browser-usable [v] [S26]; `three-pathfinding` (navmesh A*) [v, existence] [S27]; grid A* libs PathFinding.js, EasyStar.js [r].
- **Reference simulators for cross-checks (not browser):** Vadere (Java; OSM, social force; Munich) [v] [S28]; JuPedSim (LGPL, Python over C++, collision-free speed model; Jülich) [v] [S29].

### Q3 Validation since 2016
- Schaumann et al. 2017 (IBPSA / JBPS): 7 observers shadowing 1 occupant each, 6 days over 3 weeks, orthopaedics ward; priorities by heuristics; calibration and validation "future work" [v] [S17].
- Schaumann et al. 2019 (AiC 106): two clinic designs compared; KPIs as logs and spatio-temporal maps; **no validation against observed data** [v] [S30].
- Schaumann, Pilosof, Gath-Morad, Kalay 2020 (Facilities 38): ward with / without dayroom; outputs corridor visitor density, staff–visitor interaction count and location, doctors'-round duration; qualitative; validation protocols "still needed" [v] [S31].
- Gath-Morad et al. 2021 (Sci Rep): vision-based cognitive agents vs 69 VR participants × 24 trials; time-to-escalator, heading cosine similarity, path KDE; shortest-path agents deviate from humans by +2.32 s and +0.106 cosine vs cognitive agents (p < .001) [v] [S23]. 2022 (AiC): 149 VR participants; cognitive agents correspond, direct-routing agents do not [v] [S32].
- Luo, Lam, Chen, Hong 2017 (B&E 115, LBNL Occupancy Simulator): distribution fits against measured office schedules; room-level validation future work [v] [S34].
- Hospital DES / ABM nurse-walking studies: walking-distance outputs (up to 12 km per shift) but not validated against RTLS on fetched pages [v] [S35] [S36].
- **Conclusion: no event-based or narrative occupant simulation in this line has been validated against an observed building with a reported error.** The only quantitative validations are Tabak 2010 (office, RFID + diaries; numbers not retrievable) and Gath-Morad's VR wayfinding studies.

### Q4 What a designer can observe
- **Space-syntax snapshot protocol** (Grajewski 1992; Sailer et al.): observer walks a circuit mapping every person as sitting / standing / walking / interacting at location; hourly rounds, **8 rounds per day × 5 days = 40 snapshots per space**; secondary sites 3 days [v] [S37]. Koutsolampros et al. 2017 add micro-codes: *visiting* (standing person at a seated person's desk, ≤ 3 people within ~1.5 m) and *chatting* (all seated) [v] [S38].
- **Fixed-route protocol** (Rashid, Wineman, Zimring 2009): walk a fixed route, count movement, visible co-presence and face-to-face interaction [v] [S39].
- **Gehl Public Life tools**: line counts of people moving, 10 min per location; stationary activity mapping by circuit; 4–5 h shifts; weekday + weekend [v] [S40].
- **Workplace utilisation studies**: hourly desk / room occupancy rounds over 1–2 weeks [v] [S13] [S15]. **Lift traffic**: 5-minute arrival counts at the lobby, up / down split [v] [S10] [S12].
- Gate counts at doors / stairs per 10 min are common to all protocols. **Our planned count sheet (3 windows × 2 days) is thinner than every published protocol; the published minimum is hourly rounds over ≥ 3 days.**

### Q5 Event conflict handling
The 2016 Event Manager was formalised in Schaumann et al. 2017: each narrative has a priority value and a priority *function*; an actor is in one narrative at a time; a **greedy set-partitioning scheduler** sorts candidate narratives by priority and selects the highest-priority non-overlapping set, re-run after every completed instruction; the running narrative gets a **+50 % priority boost** (authors call this unvalidated); unmet pre-conditions → postpone; only extreme priority (emergency) diverts an actor [v] [S17]. JOIN 2019: centralised DEVS planning node with threshold-triggered re-targeting; no priority formalism [v] [S21]. No later formalisation found.

### Q6 Space representation
2016: hierarchical activity zones, static + dynamic attributes, zone-mediated perception (brief §1). 2017: space = form (geometry) + function (semantic tag constraining activities) + equipment + dynamic status; abstract room graph [v] [S17]. JOIN: Revit → XML walls / desks; 2D cell grid; steering handles obstacles [v] [S21]. Gath-Morad 2022: semantically enriched navigation space from BIM + agent vision [v] [S32]; 2021: A* graph + isovist drift [v] [S23]. OccSim: FBX → navmesh + hand-tagged objects [v] [S24]. **No published JSON / XML schema in any of them.**

### Q7 What this line validated
Nothing against field observation with error figures (Q3). Inputs grounded in shadowing (2017), interviews (2016–2020) and POE literature (APM). Gath-Morad's VR validations cover wayfinding only, not programme behaviour or dwell.

### Recommendations — parameters (for the parameter table)
- **Speed:** N(1.34, 0.26) m/s clipped to 0.5–2.2 [S1]; role / age modifiers from Bohannon decade-sex means 0.94–1.43 [S2]; mobility-impaired on stairs 0.33 ± 0.16 [S7].
- **Density → speed:** Kladek with (1.34, 1.913, 5.4) [S4]; cap corridor density 5.4, stairs 3.4 P/m² [S9]. *This replaces the earlier gate "2 p/m² → 0.6–0.7 m/s"; Kladek gives ≈ 0.71 m/s at 2 P/m².*
- **Stairs:** horizontal 0.40–0.53 m/s by LOS [S6]; along-slope 0.48 ± 0.16 [S7]. *Replaces the assumed 0.6–0.8 m/s.*
- **Doors:** service rate 2.25 P/m/s design, 2.0 with mobility-impaired share, × 0.8 if leaf swings into path [S8]. *Replaces the assumed "≈ 1 p/s per m"; the P4 gate band 0.8–1.2 p/s for a 1 m door is too low and should move to ≈ 1.8–2.5 p/s.*
- **Elevator wait:** office interval 20–30 s, wait ≈ 0.5–0.6 × interval; demand 7 % (office up-peak) / 5–8 % (residential two-way) of population per 5 min; board 1.2 s, alight 1.0 s per person, door cycle 5 s [S10] [S12].
- **Dwell:** meetings 60 min, 3–7 people [S16]; role presence fractions [S16]; hospital durations [S17]; residential presence curve [S18]. Office intermediate-activity frequencies (coffee, printer, toilet): **gap**.
- **Encounter r / T:** r = 1.0–1.5 m facing (badge / RFID detection range) [S41] [S42]; T = 20 s (SocioPatterns window) to 60 s (sociometric badge epoch) [S42]; "visiting" ≤ 1.5 m [S38]; Hall proxemics personal ≤ 1.2 m, social ≤ 3.6 m [r].

### Recommendations — metrics (add / drop / keep)
**Keep:** queue wait and throughput at doors / stairs / lifts (directly calibratable, LOS-benchmarkable [S6]); travel time and distance per actor (primary KPI in hospital and nursing literature [S31] [S36]); space utilisation average / peak (industry benchmark 41 / 68 % [S15]).
**Add:** (1) **LOS class per corridor / stair cell** (Fruin bands) instead of raw density — a threshold a designer reads [S6]. (2) **5-minute peak demand at lobby / lift** as % of population — the lift-design standard [S10] [S12]. (3) **Co-presence per space per snapshot** (people interacting / present, by posture) — matches what observers record; benchmarks: 30 % of observed people interacting; 5.06 / 2.43 / 1.13 interacting per 100 m² in meeting / open-plan / cellular [S37]. (4) **Interaction-distance distribution** (daily contacts within ≈ 18 m, weekly ≈ 34 m) [S43]. (5) **Interruptions of planned events** (count, location, delay caused) [S31]. (6) Walked distance per role per shift [S36].
**Drop or demote:** **VGA integration and static circulation ratio as efficiency scores.** Across 20 companies / 12,575 desks, VGA connectivity and depth-to-circulation explain R² ≤ 0.003 of visiting / chatting and ≤ 0.09 of canteen / breakout occupancy [S38]. Integration does correlate with *movement* (R² 0.31–0.62 in 4 of Sailer & Penn's cases) [S43], so keep VGA as a movement-plausibility check only. **"Chance encounters per person-hour" is not observable by a designer**; replace the headline with the co-presence snapshot form above.

### Recommendations — measuring interaction
- **Proximity-for-T (current detector):** matches how badges / RFID define contact (1–1.5 m, facing, ≥ 20 s) [S41] [S42]. Keep as the contact / co-presence detector; add a facing-direction test.
- **Snapshot co-presence** (Sailer; Rashid): at each hourly tick count people in a space who are stationary and within ≈ 1.5 m of each other, split sitting / standing [S37] [S38] [S39]. Feasible, and it is what a designer can count on site.
- **Visibility + movement** (Penn, Desyllas, Vaughan 1999; Backhouse & Drew 1992): most consultations were unplanned, triggered by someone leaving a desk and being "recruited" by a colleague with a sightline; hot-spots sit on main aisles [S44] [S45]. Feasible rule: a chance encounter requires mutual line-of-sight and one actor moving past a stationary actor.
- **Allen curve:** communication probability falls exponentially with desk distance; ≈ 50 m threshold for weekly technical talk [S46]; Sailer & Penn 18 m (daily) / 34 m (weekly) [S43]. Use as a prior weighting planned desk-to-desk visits, not as a detector.
- **Badge-based sensing** (Pentland / Waber): IR cone ± 15°, ≤ 1 m, 1 Hz, 60 s epochs; Bluetooth > 10 m coarse [S42]. A template for the detector, not for data collection by a designer.

### Gaps (not found)
Tabak 2010 numeric validation and intermediate-activity frequencies (paywall; thesis PDF truncated — someone with journal access should pull EPB 37(4) pp. 592–609 and thesis ch. 5 / 11) · Bosina & Weidmann 2017 per-factor speed table · Schaumann 2019 KPI list and numbers · any event-conflict formalism beyond the 2017 greedy scheduler · any published space / event / actor schema file · residential dwell for lobby, parcel room, corridor · office intermediate-activity durations · residential corridor encounter rates · Vadere and `rvo2` licences.

### Sources
S1 Vadere issue #85 (Weidmann 1993 defaults) https://gitlab.lrz.de/vadere/vadere/-/work_items/85 · S2 Bohannon & Williams Andrews 2011, Physiotherapy https://bacpar.csp.org.uk/node/338279 · S3 Bosina & Weidmann 2018, STRC https://www.strc.ch/2018/Bosina_Weidmann.pdf · S4 Johansson 2015, arXiv 1512.01426 https://ar5iv.labs.arxiv.org/html/1512.01426 · S5 Seyfried et al. 2005, arXiv physics/0506170 · S6 FHWA-RD-98-107 §3 https://www.fhwa.dot.gov/publications/research/safety/pedbike/98107/section3.cfm · S7 Peacock, Hoskins, Kuligowski 2012, NIST https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=905491 · S8 Daamen & Hoogendoorn 2010, Procedia Eng. 3 · S9 Vanumu, Rao, Tiwari 2017, ETRR https://etrr.springeropen.com/articles/10.1007/s12544-017-0264-6 · S10 Designing Buildings, Lifts for office buildings · S11 CIBSE Guide D https://www.cibse.org/media/5a4lpbwp/chapter-3-4-9-a2.pdf · S12 Peters Research, residential traffic analysis https://download.peters-research.com/library/An_Alternate_Approach_to_Traffic_Analysis_for_Residential_Buildings.pdf · S13 BCO 2018 Office Occupancy: Density and Utilisation · S14 Bunn, Occupant density https://www.usablebuildings.co.uk/UsableBuildings/Media/BunnOccupantDensity.pdf · S15 Workspace Consultants, desk occupation · S16 Goldstein, Tessier, Khan 2011, Space layout in occupant behavior simulation · S17 Schaumann et al. 2017, IBPSA BS2017 https://research.autodesk.com/app/uploads/2023/03/simulating-the-behavior-of.pdf_reclG7wqelrnliKT3.pdf · S18 MSU / ATUS residential occupancy profiles · S19 Tabak, de Vries, Dijkstra 2010, EPB 37 https://journals.sagepub.com/doi/abs/10.1068/b35127 · S20 Tabak 2008 PhD thesis https://pure.tue.nl/ws/files/3363389/200910371.pdf · S21 Schaumann et al. 2019, JOIN, ASR · S22 Schaumann et al., multi-level multi-paradigm platform · S23 Gath-Morad et al. 2021, Sci Rep 11:18980 · S24 Lee et al. 2021, OccSim (Autodesk) · S25 recast-navigation (npm) · S26 TNOCS/rvo2 · S27 three-pathfinding · S28 Vadere https://vadere.org/ · S29 JuPedSim · S30 Schaumann et al. 2019, AiC 106 · S31 Schaumann et al. 2020, Facilities 38 · S32 Gath-Morad et al. 2022, AiC · S33 Hong et al. 2018, JAABE · S34 Luo, Lam, Chen, Hong 2017, B&E 115 · S35 Bookey-Bassett et al., nurse workload DES · S36 CADRE inpatient-unit nurse walking · S37 Sailer et al., Measuring Interaction in Workplaces https://discovery-pp.ucl.ac.uk/id/eprint/1478287/7/Sailer_etal_MeasuringInteraction_FinalManuscript.pdf · S38 Koutsolampros, Sailer et al. 2017, SSS11 https://discovery-pp.ucl.ac.uk/id/eprint/1568210/1/Koutsolampros_Sailer_etal2017_BigDataWorkplaceMicrobehaviours_SSS11.pdf · S39 Rashid, Wineman, Zimring 2009, EPB 36 · S40 Gehl Institute, Public Life Tools · S41–S42 Génois et al. 2017, arXiv 1707.06632 (SocioPatterns / sociometric badge specs) · S43 Sailer & Penn 2009, Spatiality and transpatiality https://discovery-pp.ucl.ac.uk/id/eprint/15303/1/15303.pdf · S44 Penn, Desyllas, Vaughan 1999, EPB 26 · S45 Backhouse & Drew 1992, EPB 19 · S46 Allen curve (Allen 1984; Allen & Henn 2006).

### To record in decisions.md (Researcher B)
- No validated event-based occupant simulation exists in this line; the validation plan stands on our own count sheet.
- Count-sheet cadence should rise to the published minimum: hourly rounds over ≥ 3 days.
- VGA integration kept as a movement-plausibility check, not an efficiency score (pending decision maker).
- Encounter detector r = 1.5 m facing, T = 20 s (pending owner OK).
- Door and stair gate numbers in `02-build-process.mermaid` P4 need revising to the sourced values (door ≈ 1.8–2.5 p/s per m; stair 0.48 m/s along slope).
- Tabak's office activity frequencies remain an open gap: someone with journal access should pull EPB 37(4) pp. 592–609.

## 2b. Researcher B — scoped pass 2: occupant load per programme (2026-10-16)

Trigger: owner ruled out NBC/VBBL occupant-load tables (egress maxima) and asked for the best way to predict expected occupancy per room per hour, citing ClimateStudio's schedule editor. Conventions as §2 ([v] read in source, [r] recalled, [v*] read in the openstudio-standards / BTAP JSON encoding of NECB, not the NRC PDF).

**ClimateStudio.** Its space-use templates and schedules are derived from the US DOE Commercial Prototype Buildings [v, T1 T2]; shape = peak people/m² × 8760 fraction schedule 0–1 built from 24-value day profiles per day type [v, T2 T3]; library exports as CSV [v, T4]. It adds no data beyond the DOE prototypes; its value is the UI pattern (peak density × hourly fraction per space type, copy-then-edit).

**Densities (expected, not code).** Default source: **NECB 2020 Table A-8.4.3.3** (the Vancouver Energy Modelling Guidelines' own reference, §2.2.1 [v, T10]); capacity ceiling for transient rooms: ASHRAE 62.1 Table 6-1 [v, T5].

| Space type | NECB 2020 m²/p [v*, T9] | 62.1 ceiling m²/p [v, T5] |
|---|---|---|
| Office open / enclosed | 20.0 | 18.6 |
| Conference / meeting | 5.0 | 1.9 |
| Lounge / break room | 10.0 | 3.7 (break) · 4.6 (coffee station) |
| Dining / cafeteria | 10.0 | 0.9 |
| Lobby (entry · elevator) | 10.0 | 9.3 (entry) |
| Reception | — | 3.1 |
| Corridor | 100 | — |
| Washroom | 30 | — |
| Copy / print | 100 | — |
| Retail sales | 30 | 6.2 |
| Residential suite | CoV EMG: 2 persons first bedroom + 1 per additional; studio = 1 [v, T10] | — |
| Residential lobby / lounge / gym | 10 / 10 / 5 | — |
| Parkade · storage | ≈ 1000 · 100 | — |

**Hourly schedules (fraction of peak, hours 00→23, weekday).**
- DOE Medium Office `BLDG_OCC_SCH` [v, T7]: 0.05 0 0 0 0 0 0.10 0.20 0.95 0.95 0.95 0.95 0.50 0.95 0.95 0.95 0.95 0.30 0.10 0.10 0.10 0.10 0.05 0.05 (Sat ≤ 0.3, Sun 0.05).
- NECB Schedule A, office [v*, T9]: 0 0 0 0 0 0 0 0.1 0.7 0.9 0.9 0.9 0.5 0.5 0.9 0.9 0.9 0.7 0.3 0.1 0.1 0.1 0.1 0.
- NECB Schedule C, retail / lobby / conference: 0 ×8, 0.1 0.2 0.5 0.5 0.7 0.7 0.7 0.7 0.8 0.7 0.5 0.3 0.3 0 0 0.
- NECB Schedule B, dining / lounge (restaurant-shaped, not an office break room): 0.3 0.1 0 ×7 0.1 0.2 0.5 0.9 0.8 0.5 0.2 0.2 0.3 0.6 0.9 0.9 0.9 0.6 0.4.
- NECB Schedule G, residential: 0.9 ×7, 0.7, 0.4, 0.3 ×8, 0.5, 0.9 ×6; Sat / Sun daytime 0.5. Agrees with ATUS midday ≈ 0.30 [v, T13].
- NECB Schedule H, 24/7 corridors: 0.9 every hour.

**Design vs measured.** Duarte et al. 2013 (INL, 300 sensors, 23 months) [v, T14]: private offices peak 0.50–0.55 vs ASHRAE 0.95 (−46 %); open offices ≈ 0.8 (−12 %); measured peak ≈ 15:00 not 09:00; Mon highest, Fri lowest. Hong et al. (LBNL Occupancy Simulator) [v, T15]: time in own office 74–83 % of present time; meetings 1 h modal (72 %), 0.5 / 1.5 / ≥ 2 h at 12 / 13 / 3 %; 4.2 meetings/day Tue–Thu, 2.6 Mon/Fri per room. Residential DOE profile vs ATUS deviates up to ≈ 45 % in specific hours [v, T13]. **Over-prediction of design schedules: ≈ 1.7–1.9× for cellular offices, ≈ 1.2× open plan (pre-hybrid); hybrid working adds a further utilisation factor (BCO 41 / 68 %).**

**Dwell per visit.** WC: mean 155 s per use without queue, female +22 % (Gwynne et al. 2019, n = 502, airport) [v, T17]. Meeting: 60 min modal [v, T15]. Not found: café/kitchen break, print, lobby wait, reception service time, parcel room, amenity; Tabak 2008 tables still inaccessible.

**Recommendation (adopted into §5).**
1. `N_r(h) = A_r × ρ_type × s_type,d(h) × k_meas × k_user` — area × NECB peak density × NECB/DOE hourly fraction × one measured-vs-design factor × designer override.
2. Densities from NECB 2020 (Vancouver EMG reference); 62.1 only as the capacity ceiling. Residential suites by the CoV EMG bedroom rule (replaces the persons-per-unit assumption).
3. Schedules from NECB A / C / B / G / H, DOE office as alternate; re-shape the office anchor with Duarte (peak 14–16 h, Mon ≈ 1.05×, Fri ≈ 0.85× Tue–Thu).
4. One correction factor only, recorded in run config: default BCO/Leesman utilisation (0.41 / 0.68) since the office density is already a workplace count; Duarte amplitude (0.55 cellular / 0.8 open) as the pre-hybrid alternative.
5. Transient rooms (WC, café, print, reception) are **not** seeded from density × schedule; they are driven by trips from the anchor population and Little's law `N = λ × W` (W from dwell per visit), clamped by the 62.1 ceiling. Density × schedule is only a sanity band.
6. Designer override per room: ρ, the 24-value vector per day type, k_user, with the default shown beside the edit (ClimateStudio pattern).
7. Interoperability: import the **EnergyPlus convention** (peak people/m² + 24 × day-type or 8760 fraction CSV), which ClimateStudio, Honeybee, OpenStudio can all emit; not ClimateStudio's own library CSV.

**Gaps.** NECB tables verified via BTAP JSON only (NRC PDF proxy-blocked); NECB 2011 vs 2020 dwelling-unit density discrepancy (60 vs 25 m²/p) to check against print; DOE midrise-apartment vector [r]; no per-visit dwell for café, print, reception, lobby, parcel, amenity; no post-2020 sensor-measured office peak.

**Sources (T).** T1–T4 climatestudiodocs.com (thermal_zone, thermalZoneSettings, scheduleEditor, manageLibrary) · T5 ASHRAE 62.1-2022 Addendum ab Table 6-1 · T7 DOE Medium Office reference building Appx 4A · T8 Seattle Energy Code 2021 Appx B · T9 NREL/NRCan openstudio-standards NECB2020 space_types.json and NECB2015 schedules.json · T10 City of Vancouver Energy Modelling Guidelines §2.2.1 https://guidelines.vancouver.ca/guidelines-energy-modelling.pdf · T13 MSU/ATUS residential profiles · T14 Duarte et al. 2013 INL https://inldigitallibrary.inl.gov/sites/sti/sti/5806447.pdf · T15 Hong et al., LBNL Occupancy Simulator · T17 Gwynne et al. 2019, bathroom dwell time.

## 2c. Researcher B — scoped pass 3: washroom and kitchen (2026-11-03)

Trigger: owner request 2026-11-03. The tool must answer "is the washroom the right size?" and "does the kitchen / coffee point serve people well?" for office plans (Vancouver; residential and mixed-use secondary), with each WC stall, urinal and kitchen appliance modelled as a server with a queue. Already in the repo and **not re-researched**: WC 2.8 visits/person/day (S20 Table 9.5), WC use 155 s without queue, female +22 % (T17), drink trips 3.8/day at 166 s (S20 Table 9.6), lunch p = 0.90, 27:42 ± 10:04, Tabak window 11:00–14:00 (spec §2 `lunch`), presence curve and 41 / 68 % utilisation (S15), NECB densities (§2b).

Conventions: **[v]** = read on the fetched page or PDF (some via the public r.jina.ai text proxy, as in the 2026-10-22 hand-over); **[s]** = seen only in a search-engine summary; under the 2026-10-22 decisions.md rule an [s] value is at most an assumption (**A**) until verified on the source. **[v-abs]** = read on the source, but only its abstract or press release. New source ids **WK1–WK20**; S20 is the Tabak 2008 thesis of §2.

### Answers

**W1 Time-of-day profile of office WC use.**
- No measured hourly profile of office WC visits found. Tabak's thesis models toilet visits as *probabilistic*: start times are spread at random over the working day with a minimum interval between visits, and the daily count is drawn from mean and sd. It reports no peak hours (S20 §5.4.2, Table 5.1 [v]).
- The only design peak found is the Japanese standard SHASE-S 206-2019 (office row of Table 1, via Kose 2024 [v, WK6]). Office arrival rates in people / (min × 100 people): men WC 0.600, men urinal 0.800, women WC 1.000. The page text is garbled, so the row mapping is tentative. The paper does not say whether these are "standard" or "upper-limit" loads.
- Derived, **A**: per hour these rates are 0.84 visits per man (WC + urinal) and 0.60 per woman. Tabak's daily mean, 2.78 visits over about 8 h present, is ≈ 0.35 per hour. That gives a design peak / mean of ≈ 2.4 for men and ≈ 1.7 for women.
- Clustering after meetings, after lunch or at the start of the day: no source found.

**W2 Service time split.**
- SHASE-S206 office occupancy times (tentative mapping, [v, WK6]): men WC 360 s · urinal 45 s · women WC 180 s. A Japanese survey of about 1965 reported men 5 min and women 90 s per visit [s, WK20], which agrees with men's WC use there being mostly for defecation.
- Korean office study (Moon et al. 2012 [v-abs, WK7]): 3–5 visits per day (women more often than men); urination 1–3 min; defecation 3–5 min. Apart from frequency, use did not differ by sex or age.
- Rawls 1988 (US public buildings: airport, rest area, arena, conference centre; 224 F / 230 M) [v-abs, WK8]: total time in the restroom was 152.5–180.6 s for women and 83.6–112.5 s for men, a ratio of ≈ 1.6–1.8. This is larger than the +22 % in T17.
- Handwashing (Borchgrevink, Cha, Kim 2013; 3,749 observed, US college town) [v-abs, WK9]:
  - scrubbing time ≈ 6 s on average;
  - 10 % do not wash at all (men 15 %, women 7 %);
  - of those who wash, 50 % of men and 78 % of women use soap.
  - By sex, 6.27 s for men and 7.07 s for women [s]. Scrubbing is not the time a person occupies the sink (wetting, rinsing and drying are extra): no source found for that.
- Washbasin occupancy times appear in SHASE Table 1 but were not legible.

**W3 Code minimum fixtures (Vancouver).**
- **Edition.** The current edition is **VBBL 2025**: in force 2025-09-15, adopting BCBC 2024 (NBC 2020-based) with Vancouver changes [s, WK3]. Its text was **not read**: the City PDFs return 404 through the proxy, and BCBC 2024 on bcpublications returned 422. The values below are **VBBL 2019** [v, WK1]. The NBC 2020 text quoted by NRC [v, WK2] gives the same business table. Assumption **A**: VBBL 2025 carries these unchanged.
- **3.7.2.2.(1).** WCs are provided for each sex "assuming that the occupant load is equally divided between males and females, unless the proportion of each sex expected in the building can be determined with reasonable accuracy" [v, WK1, WK2].
- **3.7.2.2.(5)** (NBC: (3)). Urinals may be substituted for ⅔ of the WCs required for males. If only 2 are required for males, 1 urinal may replace 1 WC.
- **3.7.2.2.(12) and Table 3.7.2.2.-B** (business and personal services, i.e. offices). Persons of each sex 1–25 → 1 WC per sex · 26–50 → 2 · over 50 → 3, plus 1 for each further increment of 50 persons of each sex over 50 [v, WK1, WK2].
- **3.7.2.2.(17).** Two unisex toilet rooms may serve a business occupancy if:
  - the suite is ≤ 200 m²;
  - the total occupant load is ≤ 60;
  - each room has 1 WC and 1 lavatory;
  - at least one room complies with 3.8.3.12 [v, WK1] (3.8.3.12 = universal toilet room [s]).
- **NBC (2).** One WC may serve both sexes if the occupant load is ≤ 10 [v, WK2].
- **3.7.2.3.(1) Lavatories.** At least 1 lavatory in a room with 1 or 2 WCs or urinals, plus 1 for each further 2 WCs or urinals. **(2)** A circular wash fountain counts as 1 lavatory per 500 mm of circumference. **(4)** Faucets are automatic or do not need continuous force; metered faucets run ≥ 10 s [v, WK1].
- **Accessibility.** In VBBL 2019, accessible washrooms must conform to Subsection 3.8.3 (3.7.2.10), and 3.7.2.11 sets gender-neutral washroom requirements [v, WK1, headings only]. NRC states that NBC 2020 "introduced new requirements on … universal washrooms wherever washrooms are provided on barrier-free storeys" [v, WK2]. The exact 3.8.2.x sentence (count per storey) was **not read**: no source found on an official page.
- **Occupant count basis.** The code's occupant load comes from Table 3.1.17.1, where offices are 9.30 m²/person [s, WK4, via an Ontario-based page; NBC equivalence recalled, **A**]. This is the **egress-type** occupant load that §2b excluded for *expected* occupancy. Using it here is for *code-minimum fixture counts* only, which is a different purpose and does not reopen §2b.
- UK comparison (HSE Workplace ACOP, Table 1, mixed or women-only) [v, WK5]: 1–5 people → 1 WC + 1 basin · 6–25 → 2 · 26–50 → 3 · 51–75 → 4 · 76–100 → 5. People = "maximum number likely to be in the workplace at any one time". Men-only Table 2 runs from 1–15 people (1 WC + 1 urinal) to 91–100 people (4 WCs + 4 urinals).

**W4 Occupant sex split when unknown.**
50 / 50, from VBBL 2019 / NBC 3.7.2.2.(1) [v, WK1, WK2]. No office-specific Vancouver sex split was looked for or found.

**W5 Acceptable washroom wait.**
- SHASE-S206 sets three service levels by acceptable wait: 1 sufficient, 2 standard, 3 minimum. Office criteria take the form P(wait > t) < p [v, WK6, tentative mapping]:

| Fixture | Level 1 | Level 2 | Level 3 |
|---|---|---|---|
| Men WC | P(>10 s) < 0.05 | P(>60 s) < 0.05 | P(>120 s) < 0.05 |
| Urinal | P(>0 s) < 0.01 | P(>10 s) < 0.01 | P(>45 s) < 0.01 |
| Women WC | P(>10 s) < 0.01 | P(>60 s) < 0.01 | P(>120 s) < 0.01 |

- SHASE computes these with queuing theory plus Monte Carlo [v, WK6]. A Hong Kong shopping-mall study sized WCs by acceptable waiting time with a queue + Monte Carlo model [s, CIB DC27611; not read].
- No North American or UK design wait target found. BS 6465-1 is paywalled; its wait basis is not found.

**K1 Kitchen appliance service times.**
- **Bean-to-cup (WMF 1500 F).** Recommended daily output and maximum output per hour are both 220 cups, i.e. a machine cycle of ≥ ≈ 16 s per cup. The brochure also claims "a cup in just 7 seconds when the storage container is full" [v, WK10]. BUNN VITRO X1: up to 60 drinks/h, ≈ 60 s per drink [s, WK12]. Daily ratings, no times: Jura W8 50 cups/day, Franke A400 100/day, Franke A800 250/day [s].
- **Boiling-water tap (Zip HydroTap, 2012 brochure)** [v, WK11]:
  - boiling: 120 / 160 / 200 cups/h for small / medium / large offices;
  - chilled: 60 / 125 / 175 glasses/h;
  - no headcount given.
  - Current G5 listings tie 100 cups/h to 1–20 people, 160 to 21–40, 240 to 61–100 [s, WK11].
- **Microwave.** ≈ 2.5 min per person [s, WK13, student-union submission, not a study]. A modelling poster on shared microwaves uses exponential inter-arrival times and Gamma-distributed use time, with no parameters published [v, WK14].
- **Kettle, drip brewer, espresso (manual), sink, fridge:** no source found.
- The machine cycle is not the user's occupancy time (choosing, cup placement, milk). Only the whole drink visit is sourced (166 s, S20).

**K2 Lunch heating / preparation share; lunch arrival profile.**
- Share **heating** lunch in an office kitchen: **no source found**.
- Related figures, Talker Research 2025 (n = 2,000 employed Americans, includes remote / hybrid) [v, WK15]:
  - 62 % usually bring lunch from home, 33 % buy, 5 % employer-provided;
  - 33 % eat at a desk (in-person 28 %, hybrid 38 %, remote 41 %);
  - mean lunch at 12:48, about 35 min.
- A UK poll of > 300 office workers found 5 % bring a packed lunch [s].
- Arrival profile at the kitchen: no source beyond the lunch-start rule already in the spec (Tabak window; USDA peak 12:00–12:59).

**K3 Time-of-day of drink trips.**
- Tabak models "get a drink" as an S-curve on *time since the previous drink*, resetting after each one, with separate parameters for the first drink of the day. There is no clock-time profile [v, S20 §5.4.1, Tables 9.13–9.14, 9.18–9.19].
- One-office telemetry anecdote: two spikes, ≈ 09:00 and ≈ 12:30 [s, WK16].
- Post-lunch peak: no source found.

**K4 Appliance counts per occupant.**
- **Macquarie University design guidelines, tea room / lunchroom** [v, WK17]:
  - one per floor or department over 500 m²;
  - ≤ 60 m from any workpoint;
  - 0.5 m² per occupant, minimum 10 m²;
  - tables and chairs for 50 % of staff, lounge seats for 25 %;
  - microwave(s), fridge(s), sink, boiling / chilled water unit and dishwasher, with no counts.
  - Tea point 4–10 m², one per floor / department over 500 m² [s, WK17].
- **Microwaves:** 1 per 25 staff (food-service vendor) and 1 per 8–12 (kitchen blog) [s, WK18]. Both are informal.
- **BCO Guide to Specification:** paywalled, not read. No GSA or Canadian guidance found.

**U1 "Good" utilisation by room type.**
- **VergeSense 2025 index** (2024 data; > 190,000 spaces, > 200 customers, 156 M ft²) [v, WK19]:
  - active-time use: conference rooms 21.55 %, collaboration rooms 21.05 %, enclosed offices 20 %, desks 15.6 %;
  - 44 % of meeting rooms are set up for 5+ people.
  - Ghosting (booked, no-show) 12–15 % in rooms for 3–11 people [s, WK19].
- Phone booths and lounges: no source found. No published threshold that defines "underused": these are observed averages, not targets.

### Parameter table

| Parameter | Value / band | Unit | Source | Read | Transfer note |
|---|---|---|---|---|---|
| WC design arrival rate, men WC | 0.600 | per min per 100 people | WK6 | v (row mapping tentative) | Japanese office design standard; peak vs standard load not stated |
| Urinal design arrival rate | 0.800 | per min per 100 people | WK6 | v (tentative) | as above |
| WC design arrival rate, women | 1.000 | per min per 100 people | WK6 | v (tentative) | as above |
| WC peak / mean ratio | ≈ 2.4 men · ≈ 1.7 women | – | derived WK6 ÷ S20 | **A** | derivation mixes Japan design rates with Dutch survey mean |
| Men WC occupancy | 360 | s | WK6 | v (tentative) | Japan; men use the WC mostly for defecation; long against the 155 s in T17 |
| Urinal occupancy | 45 | s | WK6 | v (tentative) | consistent with Rawls men's total 84–113 s including washing |
| Women WC occupancy | 180 | s | WK6 | v (tentative) | close to T17 female 155 × 1.22 ≈ 189 s |
| Urination / defecation visit | 1–3 / 3–5 | min | WK7 | v-abs | Korean offices, self-report |
| Visits per day | 3–5 | per person | WK7 | v-abs | above the 2.8 in S20; Korea |
| Restroom total time F / M | 152.5–180.6 / 83.6–112.5 | s | WK8 | v-abs | US public buildings 1988, not offices; F/M ≈ 1.6–1.8 |
| Hand scrub time | ≈ 6 (M 6.27, F 7.07) | s | WK9 | v-abs (sex split s) | US; scrub only, not sink occupancy |
| Skip washing | 10 % (M 15, F 7) | % | WK9 | v-abs | US |
| Sex split | 50 / 50 | – | WK1, WK2 | v | code default unless known |
| Office WCs per sex | 1–25: 1 · 26–50: 2 · > 50: 3 + 1 per 50 | WC | WK1, WK2 | v | VBBL 2019 / NBC 2020; VBBL 2025 assumed same (**A**) |
| Urinal substitution | ≤ ⅔ of male WCs (1 of 2) | – | WK1 | v | VBBL 2019 |
| Lavatories | 1 per 1–2 WC/urinals + 1 per further 2 | – | WK1 | v | VBBL 2019 |
| Unisex option | 2 rooms if ≤ 200 m² and ≤ 60 persons | – | WK1 | v | VBBL 2019 |
| Code occupant load, office | 9.30 | m²/person | WK4 | s | about 2.15× the NECB expected 20 m²/p (§2b) |
| UK WC + basin minimum | 1–5:1 · 6–25:2 · 26–50:3 · 51–75:4 · 76–100:5 | each | WK5 | v | UK comparator only |
| Wait criteria (SHASE level 2) | men WC P(>60 s) < 0.05 · urinal P(>10 s) < 0.01 · women WC P(>60 s) < 0.01 | – | WK6 | v (tentative) | only explicit design wait target found |
| Bean-to-cup throughput | ≤ 220 cups/h (≥ 16 s/cup); 7 s from storage | cups/h | WK10 | v | high-end commercial; office units lower |
| Brewer throughput | 60 | drinks/h | WK12 | s | – |
| Boiling-water tap | 120 / 160 / 200 | cups/h | WK11 | v | small / medium / large office; G5 tiers (s) 100 / 160 / 240 for 1–20 / 21–40 / 61–100 people |
| Microwave use | ≈ 2.5 | min/person | WK13 | s | informal |
| Bring lunch from home | 62 | % | WK15 | v | US 2025, includes remote workers |
| Eat at desk | 28 (in-person) | % | WK15 | v | US 2025 |
| Lunch time / length | 12:48 / ≈ 35 | clock / min | WK15 | v | US; spec already uses S20 |
| Drink spikes | ≈ 09:00, ≈ 12:30 | clock | WK16 | s | single office |
| Tea room provision | 1 per floor or department > 500 m²; ≤ 60 m; 0.5 m²/occupant (min 10 m²) | – | WK17 | v | Australian university guideline |
| Microwaves per staff | 1 : 25 or 1 : 8–12 | – | WK18 | s | vendor / blog |
| Meeting-room active use | 21.55 (conference) · 21.05 (collaboration) | % | WK19 | v | global 2024, sensor-measured |

### Gaps
- **Not read:**
  - VBBL 2025 / BCBC 2024 text of 3.7.2 and 3.8.2.x;
  - the 3.8.2.x universal-washroom count rule;
  - NBC Table 3.1.17.1 on the official page;
  - WorkSafeBC OHS Regulation 4.85;
  - BS 6465-1 and the BCO Guide (both paywalled).
- **No source found:**
  - a measured hourly profile of office WC visits;
  - post-meeting or post-lunch clustering;
  - washbasin occupancy time (scrub time only);
  - kettle, drip, sink and fridge service times;
  - the share of office workers heating lunch;
  - kitchen arrival curve at lunch;
  - a post-lunch drink peak;
  - phone booth and lounge utilisation;
  - any normative "underused" threshold;
  - an office-specific sex split for Vancouver.
- **Only legible as garbled text:** SHASE Table 1 (row mapping tentative). Someone should read Kose 2024 Table 1 as a rendered PDF; the poppler renderer is not installed here.
- Korean 2012 and 2015 office toilet papers (JAIK) are full text in Korean only. They likely hold time-of-day data.

### To record in decisions.md (Researcher B, pass 3)
- Assumption: VBBL 2025 (in force 2025-09-15) keeps the VBBL 2019 / NBC 2020 values of 3.7.2.2 Table B, urinal ⅔ and lavatories 1 per 2. Owner or someone with the City PDF to confirm.
- Code occupant load (9.30 m²/p, [s]) is used only for the code-minimum fixture check, never for expected occupancy (§2b ruling stands).
- SHASE-S206 office rates, occupancy times and P(wait > t) criteria are the only design-grade queue inputs found. They are [v] on the page with a tentative row mapping, so they stay **A** until the table is read rendered.
- WC peak/mean ≈ 2.4 (men) and ≈ 1.7 (women) is a derivation (**A**), not a sourced value.
- Every [s] row (microwave 2.5 min and ratios, G5 tap tiers, drink spikes, ghosting, 9.30 m²/p) is assumption-grade under the 2026-10-22 rule.

### Sources (WK)
- **WK1** City of Vancouver Building By-law 2019, Div. B §3.7 Health Requirements — https://free.bcpublications.ca/civix/document/id/public/vbbl2019/2082748897 (read via r.jina.ai)
- **WK2** NRC, 2022 public review, proposed change to NBC 2020 Div. B 3.7.2.2 (quotes the current text and Tables A–C) — https://nrc.canada.ca/en/certifications-evaluations-standards/codes-canada/codes-development-process/public-review/2022/pcfs/nbc20_divb_03.07.02.02._001750.html
- **WK3** VBBL 2025 in force 2025-09-15, adopting BCBC 2024 (search summaries of vancouver.ca and council.vancouver.ca/20250416/documents/cfsc3.pdf)
- **WK4** City of Ottawa, Calculating occupant load — https://ottawa.ca/en/health-and-public-safety/ottawa-fire-services/fire-prevention-inspection-enforcement/calculating-occupant-load
- **WK5** HSE, How many toilets should a workplace have? — https://www.hse.gov.uk/contact/faqs/toilets.htm
- **WK6** Kose H. 2024, Current status and issues regarding the number of sanitary fixtures installed in Japan, CIB W062 Symposium — https://www.irbnet.de/daten/iconda/CIB_DC40669.pdf
- **WK7** Moon K.-H., Chung K.-S., Kim Y.-I., Jang M.-K. 2012, A case study on the usage pattern and the optimum number of sanitary fixtures at toilets in office buildings, JAIK Planning & Design 28(3) 3–10, doi:10.5659/JAIK_PD.2012.28.3.3 — https://koreascience.kr/article/JAKO201223451901713.page
- **WK8** Rawls S.K. 1988, Restroom usage in selected public buildings and facilities: a comparison of females and males, Virginia Tech — https://vtechworks.lib.vt.edu/handle/10919/53598
- **WK9** Borchgrevink C.P., Cha J., Kim S. 2013, Hand washing practices in a college town environment, J Environ Health 75(9) 18–24 (PubMed 23621052). Press release: https://www.eurekalert.org/news-releases/739300
- **WK10** WMF 1500 F brochure 09/2023 — https://a.storyblok.com/f/267357/x/6132a38737/wmf-coffee-machines-1500f-brochure-en.pdf
- **WK11** Zip HydroTap brochure 2012 — https://www.tlc-direct.co.uk/Technical/DataSheets/Zip/Zip_Hydro_Tap_Brochure_2012.pdf (G5 tiers from retailer listings, [s])
- **WK12** BUNN VITRO X1 rating (search summary)
- **WK13** Southampton SU, "Install more microwaves" submission — https://www.susu.org/you-make-change/1255
- **WK14** Giménez-Romero A. et al., IFISC poster on shared microwaves — https://ifisc.uib-csic.es/documents/1401/poster_microw.pdf
- **WK15** Talker Research, 11 Aug 2025 (n = 2,000, fielded 15–18 July 2025) — https://talkerresearch.com/workers-forget-to-eat-lunch-this-many-times-a-week/
- **WK16** Office coffee-telemetry anecdote, "Coffee and productivity" infographic (search summary; listed result https://www.einpresswire.com/article/530813211/infographic-coffee-and-productivity-a-complicated-affair, not opened, so which page carried the figure is not verified)
- **WK17** Macquarie University property design guidelines, Tea room / lunchroom — https://www.property.mq.edu.au/space_types/staff_spaces/tea_room_lunchroom (Tea point page [s])
- **WK18** Microwave ratios: gofoodservice.com breakroom guidance; wilprepkitchen.com office-kitchen blog (search summaries)
- **WK19** VergeSense 2025 Workplace Occupancy & Utilization Index, press release via officeinsight.com — https://officeinsight.com/officenewswire/vergesense-reveals-findings-from-the-2025-workplace-occupancy-utilization-index/
- **WK20** Japanese c. 1965 restroom-time survey cited in a 2023 World Journal report (search summary; listed result https://www.worldjournal.com/wj/amp/story/121261/8688274, not opened, so which page carried the figure is not verified)
- **S20** Tabak 2008 thesis (§2), re-read for timing: §5.4, Tables 9.5–9.19.

## 2d. Positioning source: Cypriánová & Kurilla review (owner-supplied, 2026-11-03)

Source **P1**: L. Cypriánová, L. Kurilla, "Simulation of Human Behavior as an Auxiliary Design Tool", Dept. of Architectural Modelling, Faculty of Architecture, CTU in Prague; pp. 224–243 of an unnamed proceedings, references accessed January 2023 (year ≈ 2023, **A**). PDF in `papers/` (owner's copy, not in git). Read in full [v]. A review: **no parameter values**; use for positioning only.

**What it says.**
- Methods: physical models, Space Syntax (static, no time or interaction), VR (≈ 5 users), and dynamic pedestrian / occupant models (fluid, particle / social force, cellular automata, agent-based). Agent-based models suit occupants; a single method rarely covers everything, so hybrids are recommended.
- Decision-making: rule-based (behaviour trees, finite state machines), Markov chain / MDP, goal-oriented action planning, narrative-based (Schaumann 2019), game-theoretic, reinforcement learning, neural networks (flexible but data-hungry, opaque, new).
- Tools: SUMO / Aimsun / MATSim (transport), Pathfinder (evacuation), AnyLogic (flexible, no live link to architects' software), IES / CitySim (performance, occupants not visualised), Unity (needs programming).
- 2D vs 3D: most tools show 3D views of 2D models; 3D needs more data and is harder to validate.
- Why architects do not use simulation: building the model is complex and needs data, licences and expertise; cost exceeds benefit on normal projects; tools answer traffic / evacuation / energy, not architectural quality; no live link to CAD / 3D / BIM; unfamiliar interfaces needing programming; low awareness. Open question: can complex behaviour coexist with an easy interface?

**Where behavior-sim stands against it (critic reading, 2026-11-03).**

| P1 item | behavior-sim |
|---|---|
| Agent-based, hybrid | yes: event / narrative backbone + crowd movement (§3 option iii) |
| Decision-making | finite-state actor + rate-gated rules + narrative events; neural / AI choices = Layer 2, unbuilt |
| Space Syntax | overlay only, not a driver |
| 2D sim, 3D view | yes, as P1 says is usual |
| Architectural questions, not traffic / energy | direction yes; built for 3 of the owner's 6 questions (2026-11-03) |
| Live CAD / BIM link | yes: Rhino, Revit, massing-tool file |
| No programming | yes: browser UI |
| Model-building effort | sourced default programme library; fixtures (WC stalls, counters) still needed from the plan |
| Validation | **open**: no real-building calibration yet (Phase 7); P1 flags validation as the general weak point |
| Complexity vs ease | **open**: legibility gate still open; report-card mockups (`docs/design/mockups/report-card.html`) are the proposed answer |

## 3. Decision maker — scoring (revised after Critic, 2026-10-16)

Owner's rulings applied before scoring: Researcher A's three criteria revisions **accepted**; Researcher B's encounter thresholds r = 1.5 m facing, T = 20 s **accepted** as defaults. Scores 0–2; citations to §1 (Researcher A), §2 (Researcher B, source Sn). Column (iv) added at the Critic's request.

| Criterion | (i) Event / narrative only | (ii) Crowd-dynamics only | (iii) Hybrid: event manager + crowd movement (default) | (iv) Schedule + nearest-feasible location + crowd movement, no event manager (Tabak/USSU S19 S20; S34; S16) |
|---|---|---|---|---|
| 1 five goals | **1** — dwell, programme, path, interactions-as-events ([CF] §3.4, Tables 3–5); speed uncovered: no speed / density / door rule ([CF] §3.2; §1 cross-paper) | **1** — speed, density, doors, stairs sourced (§2 Q1); no dwell-by-programme or activity structure; interactions by geometry only | **2** — events supply what / where / when, §2 Q1 supplies movement; multi-actor events, interruptions, admitted chance ([CF] §3.4, §2 Q5). Path choice partial: deterministic A* contradicted by [OBS] §6, S23, S32 — true of every crowd-movement column, so it does not differentiate | **1** — skeleton + intermediate activities by role, nearest-feasible location (S19), meetings as shared schedule slots (S16 Table 9); encounters by geometry only; no interruptions or alternative plans (goal 4 partial); same path limitation |
| 2 buildable | **2** — fully specified event structure (§3.4; §2 Q5); no steering | **2** — `recast-navigation` Crowd, grid A* (§2 Q2 S25); Kladek closed form (S4) | **1** — two layers plus scheduler interface; no public code (§2 Q2); +50 % boost unvalidated (§2 Q5) | **2** — schedule table + nearest-feasible query + crowd libs; the simplest column with movement |
| 3 validation path | **1** — occupancy / time-of-use comparable to hourly rounds (S37), but door counts and queue lengths need capacity rules it lacks | **2** — arrival curves are inputs (S16 S18) available to every column; with targets as inputs it produces door counts, occupancy snapshots, queue lengths | **2** — same observables as (iv); the manager's own effects (interruptions, admitted chance) are not observable (§2 metrics) and are verified only by tier 3 | **2** — the only line validated against an observed office (S19 S20: time %, duration, frequency, walked distance vs RFID + diaries; error not retrievable) |
| 4 designer-legible | **2** — roles, targets, scenarios ([OBS] §5.2.3); continuous paths and replay ([CF] Fig 4); per actor / event / space outputs | **2** — [OBS] is agent-only and demonstrated roles, targets with preferences, counts, what-ifs, three modes, replay (§5.1.1, §5.2) | **2** — same surface; events hidden behind presets (§1 criterion-4 revision) | **2** — same surface; schedules per role hidden behind presets |
| 5 Rhino inputs | **2** — rooms + tags + room graph (§2 Q6) | **2** — walls, doors, obstacles → cell grid (§2 Q6) | **2** — union; no published schema anywhere, plan.json is ours | **2** — union |
| **Total** | 8 | 9 | **9** | **9** |

**Decision: CONFIRM hybrid with the event manager deferrable.** (iii) and (iv) tie; (iv) scores higher on buildability and is the only validated line, (iii) scores higher on goal coverage. So the v1 backbone is column (iv) — the validated office line (S19 S20 S34 S16) — built as the *planned-event subset* of the Event-manager node (fixed-window events, participants 1..n, nearest-feasible space query), so the architecture is unchanged. The dynamic manager (greedy priority scheduler, +50 % boost, interruptions, admitted chance, alternative plans, dynamic room status; §2 Q5, [CF] §3.4) is a later phase behind a run-config toggle. Reason: what (iii) adds over (iv) is exactly what calibration cannot see, so it should be built after the calibratable part is calibrated.

**Justification for the deferred part.** In v1 the planned / chance / co-presence classification is produced by the detector alone; what v2 adds is admission of chance events, interruption of planned events, and alternative plans when pre-conditions fail — the parts of goal 4 that make behaviour programme-driven rather than schedule-driven. It is justified three ways: (a) calibration fixes schedule + movement, which the manager does not alter — it only re-orders, interrupts or admits; (b) the manager runs behind a toggle, and a same-seed A/B of toggle on / off reports its effect as an explicit delta the designer can judge; (c) tier-3 face-validation ([OBS] §5.1.2: animation, not metrics, changed goals) is the stated verification for that delta.

**Gaps sent back to Researcher B: none.** For the record: §2's recommendation "Kladek ≈ 0.71 m/s at 2 P/m²" was an arithmetic error; the formula gives 0.61 (1.34·(1 − exp(−1.913·(0.5 − 0.185))) = 0.606). The original gate band 0.6–0.7 stands. §2's door "× 0.8" and "1.8–2.5 p/s" are not derivable from S8's reported values and are withdrawn.

## 4. Critic (2026-10-16)

**Pass 1 verdict on the first draft: DOES NOT HOLD.** Named issues, all sent to the decision maker:

Blockers — (1) Kladek at 2 P/m² is 0.61 m/s, not 0.71; the arithmetic error originated in §2 and would have overturned a gate that was right. (2) The scoring omitted the real alternative, schedule + nearest-feasible location + crowd movement (Tabak S19 S20, S34, S16 — the only validated office line), and bent two cells (3(ii), 4(ii)) against crowd-only. (3) The tier-2 protocol needed three concurrent observers (40–85 person-hours); queue length was not a count item; residential access was unaddressed.

Should-fix — (4) "both standing" excluded S38's visiting code (standing at a seated desk); (5) no dwell output metric; (6) deterministic A* path choice contradicted by [OBS] §6, S23, S32 and not stated as a limitation; no stair-vs-lift rule above floor 1; no flow metric; (7) door "× 0.8" and "2.5 p/s" not derivable from S8; (8) stair jam 2.9 vs 3.4 chosen silently; (9) untraced vocabulary lists; (10) "interacting ↔ co-presence" compared an observer's judgement to a radius.

Minor — (11) ± 25 % per 10-min door window below counting noise; (12) cell 1(iii) generous, cell 4(i) misread [CF] Fig 4; (13) LOS bands missing from the parameter table; (14) S16 roles are a DOE research-office transfer.

**Pass 2 on the revision: HOLDS.** 12 of 14 resolved, 2 partly (tier-2 executability; scoring consistency), with nine further items: three should-fix (tier 2 needed two reference buildings against criterion 3's "one"; 36 person-hours counted on-site time only; the 08:00 / 09:00 door count was being extrapolated from the off-peak half-hour) and six minor (lift demand and LOS have no compare pair; column (iv) "2 (partial)" summed as 2; "2.0 if impaired ≥ 5 %" needs a derived label; stair-vs-lift down-direction share missing; §3 justification overstated what v2 adds; queue ± 2 trivial outside peaks). **All nine applied in the final §3 / §5**: tier 2 scoped to one office building with residential as tier 3 (optional tier-2 rounds costed separately); cost restated as 24 h on site + prep + entry ≈ 36 h; door slot swapped to cover the arrival peak; lift demand and LOS marked literature-benchmark only; 1(iv) scored 1, totals tie at 9 and the decision reasoned on buildability and validation; labels added; down-direction shares added as assumptions; justification reworded; queue pair restricted to peak rounds.

Residual cautions for the owner (not blocking): the event manager v2 adds admission, interruption and alternative plans, whose effect will only ever be shown as a same-seed toggle delta plus face-validation; the tolerances are proposals without precedent in this literature; the S16 roles and presence fractions are a transfer from a US research office; the residential preset is uncalibrated in v1.

## 5. The one-page brief (revised after Critic + §2b occupancy pass, 2026-10-16 — pending owner)

**Backbone paradigm.** Hybrid, phased. *Event layer v1* = schedule: per-role skeleton activities with fixed windows plus intermediate activities (drink, toilet, printer) drawn probabilistically (S19 S20 structure); location = nearest feasible by graph distance (S19); meetings as shared slots, 60 min, 3–7 people (S16). *Movement layer*: grid A* route, speed = free speed × role modifier × Kladek factor, door / stair / elevator service. *Event layer v2 (deferred, run-config toggle)*: 2017 greedy set-partitioning scheduler — sort candidate events by priority, select highest non-overlapping set, re-run after each completed instruction, running event +50 % (unvalidated, config), unmet pre-condition → postpone, only emergency diverts (§2 Q5); pre-conditions / procedure / post-conditions / alternative plan / abort ([CF] §3.4). *Boundary*: movement never changes a target; the event layer never sets a position; an unreachable target (access class, closed door) is an unmet pre-condition. In v2, a chance candidate from the detector is an unplanned event the scheduler admits or refuses; refused proximity is co-presence (§1 cross-paper assumption).

**Borrowed per paper** (§1 "borrowable directly"). [OBS]: A/B · refine · sweep (§5.2); input surface roles / speeds / targets with preferences / counts / what-ifs (§5.1.1, §5.2.3); surge default sweep (§6); replay first-class (§5.1.2). [CF]: event structure (§3.4); Event Manager conflict rule (§3.4); zone-mediated occupancy (§3.2); hierarchical zones (§3.1); per actor / event / space tables (Tables 3–5); paths + markers together (Fig 4). [APM]: access rights (§III.A); pace by profile / state (§III.B); occupancy tolerance (§III.C); talking availability (§III.B); dynamic room status (§IV B); visitor-via-reception (§IV A).

**Parameter table** (§2 Q1 unless noted; D = derived, A = assumption).

| Parameter | Value | Source |
|---|---|---|
| Free speed | N(1.34, 0.26) m/s, clip 0.5–2.2 | S1 |
| Age / sex modifier | decade-sex means 0.94–1.43 m/s ÷ 1.34 (D) | S2 |
| Mobility-impaired, stairs | 0.33 ± 0.16 m/s along slope | S7 |
| Density → speed (corridors) | v = 1.34·(1 − exp(−1.913·(1/ρ − 1/5.4))); 0.61 m/s at ρ = 2 (D); cap ρ 5.4 | S4 S5 |
| Walkway LOS | A ≥ 12 m²/p, ≥ 1.3 m/s · C 2.2–3.7, 1.22–1.27 · E 0.6–1.4, 0.76–1.14 · F ≤ 0.6; B, D interpolated (D) | S6 |
| Stairs | free 0.48 ± 0.16 along slope; LOS lookup A 0.53 / C 0.48 / E 0.40 horizontal, not Kladek; cap ρ 3.4 field (2.9 lab) — field chosen (A) | S7 S6 S9 |
| Door service | 2.25 P/m/s default; 2.0 if impaired share ≥ 5 % (D, threshold from S8's single data point); 2.2 if leaf swings into path; 3.1 lab ceiling | S8 |
| Lanes per width | 1: 0.5–0.7 m · 2: 0.8–1.1 · 3: 1.2–1.4 | S9 |
| Elevator office | interval 20–30 s; wait 0.5–0.6 × interval; up-peak 7 % / 5 min; lunch 3–5 % each way | S10 S11 |
| Elevator residential | interval < 50–70 s; AWT 25–42 s; two-way 5–8 % / 5 min; persons/unit studio 1–2 · 1-bed 1.5–2 · 2-bed 2–4 · 3-bed 3–6 | S12 |
| Boarding | 1.2 s board, 1.0 s alight; door 2 s open / 3 s close | S12 |
| Stair vs lift | up +1 floor: 50 % stairs (S10); +2: 20 % (A); ≥ +3: 0 % (A); down −1: 60 %, −2: 30 %, ≤ −3: 0 % (A); impaired always lift (A) | S10 |
| Office density · utilisation | 9.6 m²/workplace (S13); NECB 2020 20 m²/p for open / enclosed office (T9); 41 % avg / 68 % peak (S15) | S13 S15 T9 |
| Per-programme density (expected) | NECB 2020 Table A-8.4.3.3: meeting 5 · lounge 10 · dining 10 · lobby 10 · corridor 100 · washroom 30 · print 100 · retail 30 · gym 5 m²/p; 62.1 Table 6-1 as capacity ceiling (meeting 1.9 · break 3.7 · cafeteria 0.9 · lobby 9.3 · reception 3.1 m²/p) | T9 T5 |
| Per-programme hourly schedule | NECB A (office) · C (lobby / retail / conference) · B (dining) · G (residential) · H (24/7); DOE office alternate; office re-shaped per Duarte (peak 14–16 h, Mon 1.05× / Fri 0.85×) | T9 T7 T14 |
| Design → measured correction (one only) | default utilisation 0.41 / 0.68 (S15); alternative Duarte 0.55 cellular / 0.8 open plan (T14) | S15 T14 |
| Dwell per visit | WC 155 s mean, female +22 % (T17); meeting 60 min modal (T15); café / print / reception / lobby / parcel / amenity: assumption (A) | T17 T15 |
| Office presence | 10 % 07:00 → 95 % 09:00 → 50 % lunch → fall from 17:00; role fractions researcher .85/.01/.02/.02, manager .72/.01/.02/.15, secretary .63/.03/.02/.10 — DOE research-office roles; transfer to Vancouver offices is an assumption (A) | S16 |
| Meeting | 60 min, 3–7; 1 random 09:00–11:30 + 1 fixed 14:00 | S16 |
| Residential presence | NECB Schedule G: 0.9 night · 0.3 09–17 h · 0.9 evening; ATUS agrees | T9 S18 |
| Residential suite population | CoV Energy Modelling Guidelines: 2 persons first bedroom + 1 per additional; studio 1 (replaces S12 persons-per-unit) | T10 |
| Encounter r / T | 1.5 m facing; 20 s (accepted) | S41 S42 S38 |

**Occupant load per room per hour** (from §2b). `N_r(h) = A_r × ρ_type × s_type,d(h) × k_meas × k_user`: area × NECB 2020 density × NECB / DOE hourly fraction × one measured-vs-design factor (default BCO utilisation) × designer override, with the default shown beside the edit. Anchor programmes (desks, units) set the population; **transient rooms (WC, café, print, reception, lobby) are driven by trips from that population and Little's law `N = λ × W`** (W = dwell per visit), clamped by the 62.1 ceiling — density × schedule is only a sanity band for them. Schedules are importable in the EnergyPlus convention (peak people/m² + 24 × day-type fractions), which ClimateStudio, Honeybee and OpenStudio can emit. NBC/VBBL occupant-load tables are egress maxima and are not used for population.

**Room-semantic vocabulary** (lists are assumptions unless cited). *Office tags*: lobby, reception, open-plan, cellular, meeting (S37 S38), café/kitchen, print/aux (S16 "aux"), wc, corridor, stair, elevator-lobby. *Residential tags*: lobby, parcel-room, amenity, corridor, unit, elevator-lobby. *Mixed-use* adds retail, parkade-lobby, loading. *Access classes*: public · occupant · invited · staff (rule from [APM] §III.A; four-class split is an assumption). *Zone tags*: desk, seat, queue-line, service-point, door (assumption). *Presets*: office = S13 S15 S16 S10; residential = S12 S18; mixed-use = both + entrance arrival shares (assumption).

**Encounter definition.** *Planned*: both in the same event. *Chance*: both stationary (sitting or standing, posture recorded; Queued / Riding excluded), not in a common event, within 1.5 m, mutually facing (angle ≤ 60° both sides — assumption; badge template ± 15° S42), for 20 s; in v2 also admitted by the scheduler. *Co-presence*: any pair within 1.5 m not classified above — passing events and per-space snapshot counts. *Recruitment rule adopted* (S44 S45): a moving actor passing a stationary one within 1.5 m with grid line-of-sight becomes a chance candidate; admission probability is a config assumption. The sim emits the observer codes per actor per snapshot: sitting / standing / walking / interacting (S37); visiting = standing actor ≤ 1.5 m from a sitting actor at a desk, ≤ 3 people; chatting = all sitting ≤ 1.5 m (S38).

**Metrics.** *Static*: area schedule; room → core walk distances; desk-to-desk distance distribution vs 18 m daily / 34 m weekly (S43); circulation ratio descriptive only; VGA integration movement-plausibility only (S38 R² ≤ 0.003; S43). *Simulated*: queue wait + throughput at doors / stairs / lifts; travel time + distance per role (S31 S36); utilisation vs 41 / 68 % (S15); LOS class per cell (S6) and 5-min peak lobby / lift demand (S10 S12) — both reported against literature benchmarks, not calibrated (no tier-2 pair); **headline: co-presence per space per snapshot** with posture codes, vs 30 % interacting, 5.06 / 2.43 / 1.13 per 100 m² (S37); time-of-use per space and dwell distribution per programme ([CF] Table 5); route share per corridor segment and vertical link (flow map); interruptions (v2, S31); chance count secondary. *Residential (assumption)*: units per core, corridor length per unit, door → elevator distance; lift AWT vs 25–42 s (S12); lobby / parcel queue; corridor co-presence.

**Known gaps → handling.** Intermediate-activity frequencies (Tabak paywalled) → preset assumptions, calibrated on café / wc occupancy; pull EPB 37(4). Residential lobby / parcel / corridor dwell → assumption, tier-2 evening rounds. Residential corridor encounters → chance ≈ 0, co-presence measured. **Path choice: deterministic A* is contradicted by [OBS] §6, S23, S32 — a stated limitation of goal 3**; P2 wall / level test; no cognitive wayfinding model. Scheduler boost, recruitment probability → config, v2 only. No schema → plan.json. §2's door "× 0.8" and "1.8–2.5" not derivable from S8 — replaced by reported values.

**Validation plan.** *Tier 1* gates: speed 1.34; 0.61 m/s at 2 P/m²; door 2.0–2.25 p/s per m; stair 0.48; wait 0.5–0.6 × interval. *Tier 2, one observer, one reference building (criterion 3): an office*, ≥ 3 days, hourly, 8 rounds/day (S37). Each hour: minutes 00–15 circuit — per space count sitting / standing / walking / interacting, visiting / chatting (S37 S38), and queue length at lift lobby and reception; minutes 15–45 stand at ONE door, the main entrance, counting in / out. In the 08:00 and 09:00 hours the slots are swapped (door first, circuit at 45–60) so the door count covers the arrival peak. Hourly door count = 30-min count × 2 (D). Cost: 24 h on site + ≈ 2 h sheet prep + ≈ 10 h entry ≈ 36 person-hours. *Compare pairs kept*: occupancy per space per round ↔ sim snapshot; posture-code shares ↔ sim codes; hourly main-door count ↔ sim crossings; queue length ↔ sim queue, peak-hour rounds only (08:00, 09:00, 12:00). *Dropped*: 5-min lift stream, other doors, 10-min windows. *Residential* is tier 3 only in v1 (face-validation of 17:00–19:00 lobby + parcel room); a residential tier-2 round set (4 rounds/day 16:00–20:00, owner's own building, A) is optional and adds ≈ 18 person-hours. *Tolerances (proposals)*: occupancy ± 20 % or ± 2; posture / co-presence shares ± 10 pp; hourly door ± 30 %; peak queue ± 2. *Tier 3*: owner face-validates replay of office 09:00 lobby and residential 17:00–19:00 lobby + parcel room.

**Residential note.** Occupants ≈ 70 % absent 09:00–15:00 (S18); corridors hold no stationary targets (A), so chance ≈ 0 by design; corridor co-presence per snapshot is the metric; interactions expected at lobby / parcel / amenity.

**Gate revisions (build process P4 / P2; architecture LEVELS / VD).** Door 1 m: 0.8–1.2 → 2.0–2.25 p/s (S8). Stair: 0.6–0.8 → 0.48 ± 0.16 along slope (S7). Density: keep 0.6–0.7 at 2 P/m² (Kladek 0.61, D); caps 5.4 / 3.4 (S5 S9). Elevator: interval/2 → 0.5–0.6 × interval (S10 S12). Count sheet: 3 windows × 2 days → hourly, ≥ 3 days, one observer (S37).

Owner approval: ☑ brief OK — Yeony, 2026-10-16
