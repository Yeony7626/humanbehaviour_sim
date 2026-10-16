# Phase 0 — Design brief (working document)

Status: criteria written · **Researcher A done (2026-10-16)** · **Researcher B done (2026-10-16)** · Decision pending · Critic pending · Owner approval pending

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
