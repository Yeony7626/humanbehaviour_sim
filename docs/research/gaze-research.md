Yeony,

**Role: Researcher B.** I did scoped source-finding for the gaze / visual-attention feature (owner decision 2026-10-20). I changed nothing in the repo and kept quotes to 15 words or fewer. WebFetch saved four PDFs to its tool-results cache: Fotios 2015, the Xie 2011 thesis, Turan & Reinhart 2019 and the Rossano chapter. I extracted their text locally with `pdftotext` into the session scratchpad. Nothing was placed in the repo. Where I give page or table references, they come from full texts I could read: Fotios 2015, Xie 2011 thesis, Turan & Reinhart 2019, Hessels 2020/2022 (Europe PMC full text) and Authié 2015. Everything else is from the abstract or a secondary source, and the table says so.

Confidence classes used below:
- **S-beh**: measured human behaviour from a primary source I read.
- **S-phys**: physiology or anthropometry.
- **S-2nd**: a number that reached me only through a secondary source.
- **Conv**: a convention adopted in prior visibility or agent work, not a perceptual measurement.
- **Assump**: my assumption, with no source.

---

## 0. Key structural point: two different maps, not one cone

Goals (1)–(3) need two different quantities.

| Map | Question it answers | Field | Deposited on | Serves |
|---|---|---|---|---|
| **G: gaze heat (attention)** | Where do looks land? | Narrow weighted kernel (Gaussian, cut at ±60°) | First-hit surface: wall / furniture / sign / agent | (1) signage, feature walls |
| **E: exposure ("seen-from")** | How much is a target point seen by others? | Wide field (±100° peripheral "in view") **and** the G kernel ("looked toward"), both reported | Target points: desk-occupant head at seated eye height, meeting-room glazing, café/lounge zone cells | (2) privacy, (3) shared-space visibility |

Prior work with the same shape as E: Turan & Reinhart's IVC, Güler & Demirkan's 120° "targeted visibility" and Lu's targeted visibility. Rashid et al. 2006 give the behavioural link: visible co-presence predicts interaction.

---

## 1. Proposed model parameters

### 1a. Common (all postures)

| # | Parameter | Proposed value | Source (detail in §3) | Class |
|---|---|---|---|---|
| C1 | Eye height, standing/walking | **1.60 m** (range 1.52–1.67) | ANSUR II medians: standing eye height 64.57 in (≈1.640 m) men, 59.72 in (≈1.517 m) women, measured barefoot. The table does not state units; I inferred inches from stature 69.09/64.02. Add ≈0.02–0.03 m for shoes [Assump]. Population is US Army, not Vancouver office workers. | S-phys + Assump |
| C2 | Eye height, seated (desk / meeting / café) | **1.20 m** (range 1.18–1.26) | ANSUR II sitting eye height above the seat pan: 31.65 in (≈0.804 m) men, 29.45 in (≈0.748 m) women. Plus a seat height of 0.43–0.46 m [Assump: typical task chair, no standard fetched]. Note that Turan & Reinhart 2019 used 1.0 m seated and 1.5 m standing. | S-phys + Assump |
| C3 | Peripheral visual field, used only for the **E "in view"** test | Azimuth **±100°** about heading; elevation **+60° / −75°** | *Clinical Methods* 3rd ed. (1990) ch. 116 "Visual Fields": monocular 100° temporal, 60° nasal, 60° up, 75° down, so the two eyes combined give about ±100°. Strasburger et al. 2024 correction: lateral extent ≈107° per eye. | S-phys |
| C4 | Attention-field cutoff for the **G kernel** and E "looked toward" | Azimuth **±60°** (120° binocular) | Güler & Demirkan 2024 (120° "targeted" isovist versus 360° "generic") and an agent model (arXiv 1910.00767, 120° FOV). This is a design convention, not a perceptual measurement. | Conv |
| C5 | Central field (an optional "focal" band for display) | ±15° (30° central) | *Clinical Methods* ch. 116 defines central vision as the inner 30°. | S-phys |
| C6 | Vertical attention window (3D) | −40° to +35° about head-level | Hessels 2020, Fig. 9: recorded eye-in-head elevation range −38° to +36°. | S-beh |
| C7 | Max gaze distance for G deposit | **30 m** cap. Rooms in office plans are mostly smaller, so the cap rarely binds. | No source gives a gaze-distance limit. I anchored it to legibility: NFPA 15.2 cm lettering is legible at 30 m, which implies a minimum resolvable angle of 0.29° (Xie 2011 thesis, pp. 89–90). | Assump (legibility-anchored) |
| C8 | Occlusion | 2D: walls only. 3D: walls + furniture above eye height + **other agents' bodies**. | Agent occlusion is what makes the people share depend on density (see W6). | Assump |
| C9 | Integration and cadence | Integrate the kernel **deterministically** (expected value over the cone, e.g. 2° ray step: 61 rays over ±60° in 2D). Use no random gaze draws; if sampling is ever wanted, use the seeded RNG only. Use the existing log tick, downsampled to **≥2 Hz** (the kernel smooths). | Repo rule: determinism (spec §5; no `Math.random` in sim-core). No gaze source sets a sampling rate. | Assump |

### 1b. Walking

| # | Parameter | Proposed value | Source | Class |
|---|---|---|---|---|
| W1 | Cone centre (azimuth) | Aim at the planned-path point **0.5–1.0 s ahead**, not at the instantaneous heading, so gaze leads into turns. | Authié et al. 2015, §3.3 / Fig. 4A–B (curved walking, light): gaze anticipates the pelvis by 27.5 ± 6.9° and head by 14.8 ± 6.0°, with time leads of 557 ± 160 ms (gaze) and 264 ± 134 ms (head); overall gaze about 400 ms. Patla & Vickers 2003: footprint targets fixated about 2 steps / 0.8–1.0 s ahead. The 0.5 s end comes from Authié, the 1.0 s end from Patla & Vickers. | S-beh (lab) |
| W2 | Azimuth spread (gaze-in-world) | Gaussian **σ_h = 15°** (sensitivity 10–20°), truncated at ±60° (C4) | Eye-in-head azimuth SD ≈10° (L −1.65 ± 10.27°, R −1.50 ± 10.00°), mostly within ±10°, range −42° to +49° (Hessels 2020, Fig. 9; 2.25 m wide corridors). Adding head-on-trunk yaw, assumed SD ≈10°, gives √(10²+10²) ≈ 14–15°. Only the eye-in-head part is measured. | S-beh (eye) + Assump (head) |
| W3 | Elevation centre and spread (3D only) | Mean **−10°**, **σ_v = 8°**, assuming a level head | Eye-in-head elevation mean −9.4° (SD 6.9–7.2°) (Hessels 2020, Fig. 9). Head pitch could not be made absolute: Hessels 2022 report head pitch relative to the glasses with a 4° tilt built in (median 6.63° with no instruction, 2.22° when avoiding eye contact). The level-head assumption is the weak link. Consequence: from 1.6 m, a −10° centre ray meets the floor about 9 m ahead, so walls inside about 9 m are attended mainly in the 1.0–2.0 m band. | S-beh (eye) + Assump (head) |
| W4 | Decision points (junctions, door choices) | Optional: widen σ_h to 25–30° for about 1 s before a branch and bias the centre toward the chosen branch | Wiener, Hölscher, Büchner & Konieczny 2012: at choice points, fixations go to geometry changes (corners, openings, occlusions), with gaze bias toward the chosen direction (abstract only). The width and duration values are assumptions. | S-beh (qualitative) + Assump |
| W5 | Gaze on other people | **Count separately** as person-hits: an agent's head (r ≈ 0.25 m at eye height) inside the kernel, with LOS. Tag near (< 4 m) or far (≥ 4 m). | Fotios 2015 uses 4 m as the near/far split, after Hall's interpersonal distance. Foulsham 2011 via Fotios Table 3: persons near 7%, far 14%. People were fixated more when far than when near, in both Fotios (far 12.1% vs near 6.6% median) and Foulsham. | S-beh |
| W6 | People share of attention | **Not a parameter.** Let it emerge from occlusion and agent density, then **validate**: low-density circulation should give ≈15–25% person share; crowded corridors give 50–60%. | Sidewalk/campus: Foulsham 2011 21% of fixation time on people (Fotios p. 134). Fotios day 8% near + 15% far. Davoudian & Raynham 2012 3%. Crowd: Hessels 2022 about 50–60% of fixations on people, faces < 10%. Hessels 2020: relative fixation duration to people 0.45–0.72 (lower bound) to 0.61–0.93 (upper bound). | S-beh (validation band) |
| W7 | Floor/path share (3D validation) | Kernel mass landing on the floor should be roughly 35–50% | Path 37% (29% near / 8% far) in Foulsham 2011; 21% / 6% day in Fotios 2015; 51% day / 41% after dark in Davoudian & Raynham 2012 (all via Fotios Table 3). Patla & Vickers' "travel gaze" took more than half of travel time (lab, footprint task). | S-beh (validation band) |
| W8 | Optional near-person suppression ("civil inattention") | Weight 0.5 for persons < 4 m | The ratio of near to far person fixations is about 0.5 (7/14 Foulsham; 6.6/12.1 Fotios). Gallup et al. 2012, for contrast, found pedestrian visual interactions (gaze-copying) mainly within 2 m. Off by default. | S-beh (ratio) / Assump (use) |

### 1c. Seated at a desk

| # | Parameter | Proposed value | Source | Class |
|---|---|---|---|---|
| D1 | Cone centre | Seat orientation (facing the worksurface or screen), at 1.20 m (C2), elevation 0° | (none) | Assump |
| D2 | Task / screen fraction | **p_task = 0.8** (sensitivity 0.6–0.9). This share of gaze ends at the own desk or screen and deposits nothing beyond it. | No usable field source. The one hit is a webcam pilot (MDPI *Appl. Sci.* 14(23):11307, 2024; 30 office workers, screen fixation 29% and face detection 48%, denominator unclear). It is too weak to use as a value. | **Assump** |
| D3 | Look-up component (1 − p_task) | Gaussian σ_h = 30° about seat orientation, cut at ±60°, elevation 0° | (none) | Assump |
| D4 | E target for privacy | The occupant's head point at 1.20 m. Exposure is counted from other agents' fields (C3/C4) with 3D LOS, so partitions ≥ 1.2 m block seated-to-seated sightlines but not standing-to-seated ones (≥ 1.6 m). | Eye heights from C1/C2. The same seated-versus-standing distinction appears in Turan & Reinhart 2019: with partitions, average IVC was 27% seated and 33% standing, against 55% without partitions. | S-phys + Conv |

### 1d. Seated in a meeting

| # | Parameter | Proposed value | Source | Class |
|---|---|---|---|---|
| M1 | Gaze target mixture | 0.6 on other participants' heads (spread evenly or to the current speaker), 0.4 on the table / screen / whiteboard | Listeners look at the speaker about 75% of the time, speakers at listeners about 40%, mutual gaze about 30% (Argyle & Cook 1976, *Gaze and Mutual Gaze*, reached only through secondary sources). Reported ranges are 20–65% for speakers and 30–80% for listeners (secondary). Vertegaal et al. 2001: the person looked at is the addressee 77% / listened-to 88% (abstract). | S-2nd + Assump |
| M2 | Consequence for privacy | Meeting occupants' own gaze rarely leaves the room except through glazing. Meeting-room privacy is therefore an **E** quantity: passers' kernels hitting the glazing or the occupants' head points. | (none) | Derived |

### 1e. Standing / waiting (lift lobby, coffee bar, printer)

| # | Parameter | Proposed value | Source | Class |
|---|---|---|---|---|
| T1 | Cone centre | Facing the service target (lift doors, counter) at 1.60 m | No source found for gaze while waiting indoors. | **Assump** |
| T2 | Spread | σ_h = 30°, cut at ±60° | (none) | **Assump** |
| T3 | Phone-down fraction (gaze deposits nothing) | 0.3 (sensitivity 0–0.5) | No waiting-specific source. One walking study reports 82.5% of time on the phone *among phone users*; that figure is conditional and its citation is unverified, so do not use it. | **Assump** |

### 1f. Signage (applies to G, as a per-sign score)

| # | Parameter | Proposed value | Source | Class |
|---|---|---|---|---|
| S1 | Visibility Catchment Area (VCA) | A circle tangent to the sign face at its centre, with diameter D = straight-on maximum viewing distance. Take D ≈ 197 × letter height (15.2 cm → 30 m, from the 0.29° minimum resolvable angle). The empirical VCA is a slightly flattened circle. | Xie 2011 thesis, ch. 4 pp. 89–90 and Fig. 4.2–4.3; ch. 5 (empirical VCA); Xie et al. 2007 *J. Fire Prot. Eng.* | S-phys/S-beh (geometry) |
| S2 | Detection probability inside the VCA | **0.38** in open circulation, **0.75** in confined corridors (unfamiliar occupants). Familiar occupants 0.30 (open). | Xie 2011 thesis, Table 7.9 p. 154 and ch. 12 summary: 38% (31/82) open, 75% (18/24) confined, 30% (16/54) familiar. Galea, Xie & Lawrence 2014. These were **exit signs during an instructed evacuation**; transfer to everyday wayfinding is an assumption. | S-beh + Assump (transfer) |
| S3 | Compliance once detected | 0.94–0.97 | Same table: 97% (30/31), 94% (15/16), 94% (17/18). | S-beh |
| S4 | Approach-angle penalty | **None beyond the VCA** | Head-on versus oblique approach made no significant difference (χ² p = 0.55 familiar, p = 0.82 unfamiliar; thesis p. 151). Earlier orientation-probability curves (Filippidis 2003/2006) were "engineering judgment", per the thesis p. 112. | S-beh |
| S5 | Sign score for the heat map | Person-seconds inside the VCA **and** with the sign inside the G kernel (weighted). Optionally × S2 for "expected noticings". | Derived from S1–S2 | Derived |

### 1g. Shared-space visibility (E)

| # | Parameter | Proposed value | Source | Class |
|---|---|---|---|---|
| V1 | Zone visibility from circulation | Kernel-weighted person-seconds of **walking** agents with a zone cell in G (or in C3 for "in view") | Rashid et al. 2006: visible co-presence, not movement, predicts face-to-face interaction. Penn, Desyllas & Vaughan 1999 (already in brief [S44]). Whyte 1980: people-watching and a link to the street draw use (secondary). | S-beh (link) |
| V2 | Seat-level exposure (a separate number) | Exposure of individual seats inside the zone, computed as in D4 | EPFL light-syntax café study (infoscience.epfl.ch/record/201772): a slight **negative** correlation between seat occupancy and visual integration, so users preferred more secluded seats (daylight is a possible confound). Güler & Demirkan 2024: more visibility at the desk was associated with fewer work-process interactions, and low visual privacy with less interaction. | S-beh (direction) |
| V3 | Claim the map is allowed to make | "A visible *zone* attracts entry; an exposed *seat* deters sitting." The two are reported separately and never merged into a single "good visibility" score. | V1, V2 | Derived |
| V4 | Privacy dissatisfaction context | Enclosed private offices beat open plan on privacy (Kim & de Dear 2013, 42k occupants, abstract). The "20–40% highly dissatisfied with visual privacy" figure is a press quote, not checked against the paper. | Kim & de Dear 2013 | S-beh (direction) / S-2nd (number) |

---

## 2. Short answers to the five questions

1. **Walking gaze.** Gaze centres slightly below the horizon along the path: eye-in-head about −9° elevation, azimuth SD about 10° (Hessels 2020). It leads into turns by about 20–28° and 0.4–0.56 s (Authié 2015). Kitazawa & Fujiyama 2010 found fixations fall in a forward **cone**, not a semicircle, and mostly on the ground surface (abstract; numbers not retrieved because UCL and CORE returned 403). Shares in daytime outdoor walking: path ≈37%, people ≈21%, other objects ≈37% (Foulsham 2011). People are looked at more when far (≥4 m) than near. In crowds, people take 50–60% of fixations (Hessels 2022), and walkers avoid eye contact by lowering head and eyes.
2. **Seated and standing.** There is no usable field measurement of screen-gaze share at office desks, and none for waiting indoors. These rows are assumptions with sensitivity ranges. For meetings, Argyle-tradition numbers (listener ≈75%, speaker ≈40%, mutual ≈30%) reached me only via secondary sources.
3. **Field of view and eye heights.** About 100–107° temporal per eye, so roughly ±100° combined; vertical +60° / −75°; central 30°. The 120° binocular / "targeted" field is a visibility-analysis convention. Eye heights: ANSUR II standing ≈1.64 m men / 1.52 m women (barefoot); sitting eye height above the seat ≈0.80 / 0.75 m, giving ≈1.2 m with a chair. For the Useful Field of View (Ball et al. 1988), no fixed radius exists: it shrinks with central task load and age. The 10–30° in that test is stimulus placement, not a boundary.
4. **Signage.** VCA geometry (Xie). Only ≈38% of people inside an open-space VCA noticed the sign, against 75% in confined corridors; compliance once noticed was ≈95%. Approach angle was not significant. Prior agent work (Johnson & Haworth 2022; AUTOSIGN 2020) uses isovist, VGA and VCA for signage.
5. **Privacy and exposure.** The metric family is IVC (Turan & Reinhart 2019; 1.0 / 1.5 m eye heights, 2 m grid), 120° versus 360° isovist density (Güler & Demirkan 2024) and targeted visibility (Lu 2010, HERD; not fetched). Behavioural links: visible co-presence → interaction (Rashid 2006); exposure → less interaction (Güler 2024); seclusion preferred at café seats (EPFL).

---

## 3. Sources (read status in brackets)

**Walking gaze**
- Hessels, R.S., van Doorn, A.J., Benjamins, J.S., Holleman, G.A., Hooge, I.T.C. (2020). Task-related gaze control in human crowd navigation. *Attention, Perception & Psychophysics* 82(5), 2482–2501. doi:10.3758/s13414-019-01952-9. https://pmc.ncbi.nlm.nih.gov/articles/PMC7343766 [full text via Europe PMC]. Fig. 9: azimuth mean −1.65° / −1.50°, SD 10.27° / 10.00°; elevation mean −9.41° / −9.40°, SD 7.24° / 6.89°; ranges az −42 to 49°, el −38 to 36°. Results/Fig. 5: relative fixation duration to people 0.45–0.72 (lower) to 0.61–0.93 (upper). Corridors 40–45 m × 2.25 m.
- Hessels, R.S., Benjamins, J.S., Niehorster, D.C., et al. (2022). Eye contact avoidance in crowds: A large wearable eye-tracking study. *APP* 84(8), 2623–2640. doi:10.3758/s13414-022-02541-z. https://pmc.ncbi.nlm.nih.gov/articles/PMC9630249 [full text via Europe PMC]. Fig. 6: ≈50–60% of fixations on people, faces < 10%. Fig. 4: head pitch median 6.63° (no instruction) vs 2.22° (avoid), relative to glasses with a 4° tilt. Fig. 5: elevation IQR 7.72° vs 10.52°. N = 62; fixation analysis on 18 recordings.
- Fotios, S., Uttley, J., Cheal, C., Hara, N. (2015). Using eye-tracking to identify pedestrians' critical visual tasks, Part 1. Dual task approach. *Lighting Res. Technol.* 47(2), 133–148. doi:10.1177/1477153514522472. https://eprints.whiterose.ac.uk/85182 [full text]. p. 134: Foulsham 2011 21% people / 37% path / 37% other; Patla & Vickers travel gaze 59% of fixation time; Davoudian & Raynham 40–50% on path. p. 144: near/far split at 4 m; near path 19.5% vs far path 6.3%; far persons 12.1% vs near 6.6% (medians). **Table 3 p. 145**, reconciled from a non-layout extraction:

  | Study | Person near | Person far | Path near | Path far | Objects |
  |---|---|---|---|---|---|
  | Fotios, day | 8% | 15% | 21% | 6% | 51% |
  | Fotios, dark | 7% | 8% | 24% | 9% | 52% |
  | Foulsham 2011, day | 7% | 14% | 29% | 8% | 37% |

  Davoudian & Raynham 2012: person 3% / 3%, path 51% / 41%, objects 46% / 56% (day / dark).
- Foulsham, T., Walker, E., Kingstone, A. (2011). The where, what and when of gaze allocation in the lab and the natural environment. *Vision Research* 51(17), 1920–1931. doi:10.1016/j.visres.2011.07.002. https://repository.essex.ac.uk/1593/ [abstract; numbers via Fotios]. Real-world gaze was more centralised, and the horizon was reached mainly by head movements.
- Authié, C.N., Hilt, P.M., N'Guyen, S., Berthoz, A., Bennequin, D. (2015). Differences in gaze anticipation for locomotion with and without vision. *Front. Hum. Neurosci.* 9:312. doi:10.3389/fnhum.2015.00312 [full text]. §3.3 / Fig. 4.
- Patla, A.E., Vickers, J.N. (2003). How far ahead do we look when required to step on specific locations in the travel path during locomotion? *Exp. Brain Res.* 148, 133–138. doi:10.1007/s00221-002-1246-y [abstract].
- Kitazawa, K., Fujiyama, T. (2010). Pedestrian vision and collision avoidance behavior: investigation of the information process space of pedestrians using an eye tracker. In *Pedestrian and Evacuation Dynamics 2008*, Springer, 95–108. https://discovery.ucl.ac.uk/id/eprint/19121/ [abstract only; qualitative "cone, not semicircle"].
- Gallup, A.C., Hale, J.J., Sumpter, D.J.T., Garnier, S., Kacelnik, A., Krebs, J.R., Couzin, I.D. (2012). Visual attention and the acquisition of information in human crowds. *PNAS* 109(19), 7245–7250. doi:10.1073/pnas.1116141109 [abstract]. 3,325 pedestrians; visual interactions mainly within 2 m.
- Wiener, J.M., Hölscher, C., Büchner, S., Konieczny, L. (2012). Gaze behaviour during space perception and spatial decision making. *Psychological Research*. https://eprints.bournemouth.ac.uk/18820/ [abstract].

**Field of view and anthropometry**
- Walker, H.K., Hall, W.D., Hurst, J.W. (eds.) (1990). *Clinical Methods*, 3rd ed., ch. 116 "Visual Fields". NCBI Bookshelf NBK220, https://www.ncbi.nlm.nih.gov/books/NBK220/ [values from the search index; the page fetch was blocked by a captcha, so re-check before quoting].
- Strasburger, H., Rentschler, I., Jüttner, M. (2011). Peripheral vision and pattern recognition: a review. *J. Vision* 11(5):13; correction (2024) https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11033599/ [correction abstract: lateral extent ≈107°].
- ANSUR II (2012 US Army Anthropometric Survey; Gordon et al. 2014, DTIC ADA611869, https://apps.dtic.mil/sti/pdfs/ADA611869.pdf). Values via NC State Ergonomics Center summary table, https://ergocenter.ncsu.edu/wp-content/uploads/sites/358/2026/02/01-Anthropometry-Summary-Tables.pdf [search-index values; fetch failed on a certificate error; units inferred as inches].
- Ball, K. et al. (1988), Useful Field of View: no fixed radius. Summary via https://en.wikipedia.org/wiki/Useful_field_of_view [secondary].

**Signage**
- Xie, H. (2011). *Investigation into the interaction of people with signage systems and its implementation within evacuation models.* PhD thesis, University of Greenwich. https://gala.gre.ac.uk/id/eprint/8080/ [full text]. Ch. 4 pp. 89–90 (VCA, 0.29°, NFPA 15.2 cm → 30 m); p. 112 (orientation curves were engineering judgment); p. 151 (angle χ²); Table 7.9 p. 154; ch. 12 summary.
- Xie, H., Filippidis, L., Gwynne, S., Galea, E.R., Blackshields, D., Lawrence, P.J. (2007). Signage legibility distances as a function of observation angle. *J. Fire Prot. Eng.* 17(1), 41–64. doi:10.1177/1042391507064025 [abstract].
- Galea, E.R., Xie, H., Lawrence, P.J. (2014). Experimental and survey studies on the effectiveness of dynamic signage systems. *Fire Safety Science* 11. https://gala.gre.ac.uk/id/eprint/14393/ [abstract: 38%].
- Johnson & Haworth (2022), Cognitive model of agent exploration with vision and signage understanding, *Computer Graphics Forum* (SCA 2022) [abstract]. AUTOSIGN (2020), https://par.nsf.gov/servlets/purl/10223001 [abstract].

**Privacy, exposure, shared space**
- Turan, I., Reinhart, C. (2019). A new framework for evaluating indoor visual connectivity in open plan workspaces. *Prometheus* 3, 52–55. https://prometheus.library.iit.edu/index.php/journal/article/view/79 [full text]: 2 m grid; 1.0 m seated and 1.5 m standing; IVC 45–60% across core layouts; 55% without partitions vs 27% seated / 33% standing with partitions; 360°, no view direction (named as future work).
- Güler, G.Y., Demirkan, H. (2024). The effects of generic and targeted visibility on work-process interactions in open-plan offices. https://repository.bilkent.edu.tr/items/97640001-d96f-485a-8069-a49f4ab4f135 [abstract]: 120° vs 360° isovist density; higher visibility → fewer interactions.
- Rashid, M., Kampschroer, K., Wineman, J., Zimring, C. (2006). Spatial layout and face-to-face interaction in offices. *Environment and Planning B* 33, 825–844. doi:10.1068/b31123 [abstract].
- Kim, J., de Dear, R. (2013). Workspace satisfaction: The privacy-communication trade-off in open-plan offices. *J. Environ. Psychol.* 36, 18–26. doi:10.1016/j.jenvp.2013.06.007 [abstract + press].
- Penn, A., Desyllas, J., Vaughan, L. (1999). The space of innovation. *Environment and Planning B* 26(2), 193–218. doi:10.1068/b260193 [citation; already brief S44].
- Light-Syntax Zones in Daylit Café Spaces (EPFL). https://infoscience.epfl.ch/record/201772 [abstract; authors not captured].
- Lu, Y. (2010). Targeted visibility analysis, *HERD*. https://healthdesign.org/system/files/Lu-2010-CHD-KPS.pdf [not fetched].
- Argyle, M., Cook, M. (1976). *Gaze and Mutual Gaze*. Cambridge UP [secondary only].

**Gaps (no source found)**
- Seated desk screen-gaze share in the field.
- Indoor waiting gaze.
- Absolute head pitch while walking indoors.
- Café seat choice versus exposure beyond the EPFL thesis.
- A gaze-distance limit.

---

## To record in decisions.md
- **Assumption:** the ANSUR II summary-table units are inches (inferred from stature, not stated). Standing eye height 1.60 m and seated 1.20 m are population-mismatched (US Army) and need a 0.43–0.46 m seat-height addition plus a shoe allowance.
- **Convention, not perception:** a ±60° (120°) attention cutoff for the gaze kernel; ±100° (perimetry) for the exposure "in view" test.
- **Assumption:** combined walking σ_h = 15° (only eye-in-head SD ≈10° is measured); elevation centre −10° assumes a level head.
- **Assumption:** the seated screen fraction p_task = 0.8 (range 0.6–0.9); the standing/waiting rows are all assumptions.
- **Assumption:** Xie's evacuation-signage detection rates (38% open, 75% confined) transfer to everyday wayfinding. The VCA geometry transfers without assumption.
- **Decision needed:** the log cadence for the gaze pass (proposed ≥2 Hz, downsampled from the log tick), and deterministic kernel integration rather than sampled rays, to keep spec §5 byte-identity.
- **Decision needed:** the gaze heat (G) and exposure (E) maps stay separate. Zone visibility and seat exposure are reported separately, since the EPFL café finding points the opposite way.
- **Not verified:** the people share (≈15–25% sidewalk, 50–60% crowd) and floor share (35–50%) are proposed as validation bands, not parameters. The Kim & de Dear "20–40%" figure and the Argyle percentages are not verified against the primary texts.

---

## §H Sign-seeking gaze height (2026-10-20)

**Role: Researcher B** (scoped follow-up, owner decision 2026-10-20: G with wall heights, E, first-person view). I changed nothing in the repo and downloaded no files on purpose. One arXiv PDF (2510.02533) was cached automatically by WebFetch, but it could not be read because no PDF renderer is available, so it is not used. Quotes are kept to 15 words or fewer. Confidence classes are the same as in §0, plus **S-beh(ind)** (behaviour inferred indirectly from measured sources, with no direct absolute measurement) and **Derived** (computed from other rows).

### H.0 The geometry first: what the problem actually is

Eye height is 1.60 m (C1). The walking kernel is N(−10°, 8°) in elevation (W3). The table gives the elevation of a sign centre seen from the eye, the z-score against W3, and the kernel density relative to the peak (exp(−z²/2)).

| Target | d = 2 m | d = 4 m | d = 10 m | d = 20 m |
|---|---|---|---|---|
| Wall sign centre 1.50 m (CAN-ASC 1500 ± 50; ADA tactile 1220–1525) | −2.9°, z 0.89, **0.67** | −1.4°, z 1.07, **0.56** | −0.6°, z 1.18, **0.50** | −0.3°, z 1.21, **0.48** |
| Above-door exit sign centre ≈2.10 m (Assump) | +14.0°, z 3.0, 0.011 | +7.1°, z 2.14, 0.10 | +2.9°, z 1.61, 0.27 | +1.4°, z 1.43, 0.36 |
| Overhead/blade sign centre ≈2.30 m (≥2.05 m clearance + ≈0.25 m half-height, Assump) | +19.3°, z 3.7, 0.001 | +9.9°, z 2.49, 0.045 | +4.0°, z 1.75, 0.22 | +2.0°, z 1.50, 0.32 |

Consequences:
1. The statement that "wall looks land at 0.0–1.1 m" describes the **centre ray only**. The kernel already gives a 1.5 m wall sign 48–67% of peak density at every distance. Eye-height signs are therefore not lost in walking mode; they are about half-weighted.
2. The real gap is **overhead, blade and above-door signs inside about 5–10 m**: 0.1–10% of peak density in walking mode. These are the sign types used at decision points in stations, hospitals and large offices, so the seeking mode exists mainly to fix these.
3. A sign seen near the horizon is a lower-confidence case only when the head is not level. H.1 below supports a roughly level head.

### H.1 (Q1) Head pitch while walking

**Answer:** No source I could read gives an absolute head-pitch mean or SD for level indoor walking. Four independent lines of evidence say the head stays roughly level, near the earth horizontal, on flat floors, and that most of the downward gaze bias is eye-in-head:

- **Pozzo, Berthoz & Lefort 1990** (abstract): head rotation in the sagittal plane is stabilised, with the Frankfort plane held about earth horizontal. Rotation amplitude stays at or below 20° across locomotor tasks. The mean head position tilts downward **only in darkness** (Frankfort plane "always below the earth horizontal").
- **Thomas et al. 2020** (full text, PMC): on a flat indoor floor, the head contributed **17%** of gaze lowering, against 25% paved, 35% cobbled and 54% uneven. The head's share grows only with terrain complexity. The absolute angles are in Fig. 2, which I could not read. Their head-pitch zero is the participant's standing straight-ahead posture, not gravity.
- **'t Hart & Einhäuser 2012** (via Thomas 2020): on complex terrain both eyes and head lower, but the eyes lower more than the head.
- **Foulsham et al. 2011** (abstract): real-world gaze is more centralised, and horizon locations are selected **by head movements**. **Kothari et al. 2020** (full text): in their indoor navigation task, subjects made "very few to no gaze shifts towards the ground" (qualitative).
- **Consistency check (Derived):** Thomas 2020 Table 2 gives a flat-indoor look-ahead of 6.37 s at 1.35 m/s, which is about 8.6 m ahead on the floor. From a 1.6 m eye that is atan(1.6/8.6) ≈ **−10.5° gaze-in-world**. Hessels 2020 gives eye-in-head −9.4°. If both hold, head pitch ≈ **−1° ± a few degrees**, i.e. level. This assumes their look-ahead is the floor distance to the fixated point, which is how I read the definition. It also assumes Thomas's zero, the standing straight-ahead posture, is itself level, per Pozzo.
- Hessels 2022 head pitch (median 6.63° vs 2.22°, relative to the glasses) cannot be made absolute (see W3).
- **Ergonomics convention, for context only:** a relaxed line of sight about 10–15° below horizontal is common in design guides. The search returned conflicting figures (glossary: 30° standing), so this is not used.

**Model value:** head pitch **0°** (sensitivity −5° to 0°), class **S-beh(ind)**, upgraded from Assump. Head-pitch SD: no source; use 0 and keep σ_v = 8° as the total (Assump).

### H.2 (Q2) Gaze elevation when seeking signs

**Answer:** **No source found** that reports gaze elevation (mean or σ in degrees) or wall hit heights during sign search, indoors or out. The available evidence is indirect:

- **Schneider et al. 2023** (JEMR, full text; crowded Swiss station; n = 9, all familiar with the station). Floor direction arrows were fixated by **66%** of participants, ceiling arrows by **33%**. Among those in standard wayfinding (n = 7), **71%** looked at the small ceiling-suspended departure monitor, 43% at the platform pictogram and 29% at the main monitor. At the entrance, **56%** used other pedestrians to choose a path and 45% looked at signs. Participants fixated a mean of 4 points of interest (SD 2). Floor-arrow gazes correlated with crowd density (r = −0.68). This suggests that seekers look at low and floor information freely and make a **separate, targeted upward look** for overhead displays. No angles or heights were reported.
- **Sun et al. 2022** (Sustainability, abstract; underground commercial street; screen and VR eye tracking, n not in abstract): visual prominence was greater at set heights of **2.56–2.75 m and 3.12–3.31 m**, and in the middle and upper areas of the space.
- **Buildings 2025, 15(20):3771** (VR metro evacuation signage, n = 164): height bands low 0–0.8 m and medium 0.8–2 m. The results were **not accessed** (MDPI returned 403). A separate *Buildings* 15(18):3281 VR study (n = 60, subway; search snippet only) ranked hanging evacuation signs above wall/column signs, and those above floor signs, for wayfinding efficiency.
- The dementia nursing-home study (search snippet only, not verified) found patients focused "predominantly" on the lower visual field and missed signage. This supports the idea that path monitoring and sign seeking compete for gaze.

**Model consequence:** seeking-mode elevation is **target-driven**, not a population distribution. When a sign is inside the azimuth cutoff (C4), inside its VCA (S1) and in line of sight, centre the kernel on the sign's centre with σ_v ≈ 4°. When no sign is in view, centre at 0° (horizon) with σ_v = 8°, per Foulsham's head-to-horizon result. Class: **Derived (Conv sign heights + S-phys eye height) + Assump (σ)**. No measured gaze supports these numbers.

### H.3 (Q3) Who seeks, when, and the switching rule

Evidence on the share of time on signs:
- **De Cock et al. 2019** (JEMR, full text; n ≈ 24 eye-tracked; building partly familiar, destinations unfamiliar; app-guided). Signage took **0.8–3.3% of route fixation time**, against 25–38% on the smartphone. Signage fixation count was 11–40 per route, and mean fixation duration on signage 211–351 ms.
- **Kwon et al. 2025, IJGI 14(10):406** (university building with counseling centres; 24 first-time visitors; mobile eye tracking + think-aloud; search snippets only). On the first floor, about **30% of attention went to doors/doorframes** and **< 5% to signage and room numbers**.
- **Xie 2011** (S2): sign detection inside the VCA was 38% for unfamiliar people against 30% for familiar people in open space, i.e. familiarity lowers noticing only modestly.
- **Wiener et al. 2012**: at choice points, gaze goes to geometry changes. **Schneider 2023**: at the entrance, about half followed other people rather than signs.
- No source gives a familiar-occupant sign-gaze share inside an office building. **Gap.**

**Proposed rule (all numbers Assump unless marked):**
- **Agent types.** Visitor, or occupant on a first trip to a destination: `seeker = true`. Regular occupant on a known route: `seeker = false`. A regular occupant enters seeking at a node with **p = 0.1** (Assump; Xie's familiar/unfamiliar detection ratio 30/38 is S-beh but measures noticing, not seeking).
- **Where it triggers** (seekers only). At route **decision nodes** (a branch in the walk-graph where the route turns or splits), on entering the building (first ≈5 m inside the entrance), on arriving at and leaving a lift lobby, and in the last ≈10 m before the destination door (room-number search).
- **Duration.** **1.5 s** per trigger (sensitivity 1–3 s). This is anchored to about 4 fixations of 0.2–0.35 s per point (De Cock 2019; Schneider 2023 mean 4 points) plus head-movement time, so it is S-beh(ind) + Assump. Optionally slow walking to 0.8× speed during seeking (Assump; no source read).
- **Validation band, not a parameter.** Across a visitor's whole route, kernel mass on sign faces should come out at about **1–5% of walking time** (De Cock 0.8–3.3%; IJGI < 5%). If it comes out much higher, triggers are too frequent.
- **Double-counting warning.** Xie's 38%/75% detection probabilities (S2) already include whatever gaze people used. Use either the S2 multiplier or the seeking-mode kernel for "expected noticings", not both.

### H.4 (Q4) Code and convention sign heights relevant to Vancouver

| Rule | Value | Status of my reading | Class |
|---|---|---|---|
| ADA 2010 §703.4.1 tactile characters | Baseline 1220 mm min (lowest) to 1525 mm max (highest) AFF | Access Board ch. 7 page, read | Conv |
| ADA §703.5.6 visual characters | ≥ 1015 mm AFF | read | Conv |
| ADA Table 703.5.5 | Mounting bands 1015–1780 mm, 1780–3050 mm and > 3050 mm set minimum character height (16 / 51 / 75 mm + 3.2 mm per 305 mm beyond 1830 / 4570 / 6400 mm viewing distance) | read | Conv |
| ADA overhead headroom (§307.2, 80 in ≈ 2030 mm) | ≥ 2030 mm clear | **not verified**: §307 is not on the page I read; value from vendor/secondary pages | S-2nd |
| CAN-ASC-2.4 *Wayfinding and Signage*, §12.6 (**draft**, Jan 2026; publication expected 2027) | Visual-only signs **1500 ± 50 mm**; tactile+visual installed 1150–1250 mm, top ≤ 1550 mm; overhead/blade clearance **≥ 2050 mm**; look-down pole signs 730–860 mm | read (first 100k of 176k characters) | Conv (draft) |
| NBC 2020 proposed change PCF 1571 → Art. 3.8.3.9.(2)(c); BCBC 2024 handout shows the same | Tactile signs **centred 1500 mm** AFF, edge ≤ 300 mm from door, latch side. Visual signs → CSA B651 cl. 4.5.2–4.5.4 | PCF page read (a 2022 proposal). Adopted BCBC 2024 text **not opened**; handout redirected | Conv (proposal / secondary) |
| CSA B651-18 cl. 4.5 | Not accessed (paywalled). Older summaries cite 1.5 m | not read | — |
| Vancouver VBBL | **Not checked** | — | — |
| Braille Literacy Canada 2024 guideline | 1400–1600 mm to the **bottom** of a print+braille sign | search snippet | S-2nd |
| ISO 23601 (escape plans) §9 | Plan centre ≈ 1.65 m AFF | vendor blog snippet; 2020 edition not seen | S-2nd |
| ISO 7001 | **No mounting height found** (it is a symbol standard) | — | — |
| Evidence-based optimum | Sun et al. 2022: 2.56–2.75 / 3.12–3.31 m most prominent (VR, underground street) | abstract | S-beh (VR) |

**Defaults for the sim (Conv):** wall sign centre **1.50 m**, overhead/blade sign centre **2.30 m** (bottom ≥ 2.05 m), and above-door exit sign centre **2.10 m** (Assump: no code height retrieved for exit signs).

### H.5 (Q5) Recommended two-mode gaze model

| # | Parameter | Path-monitoring (default) | Seeking | Class |
|---|---|---|---|---|
| H1 | Eye-in-head elevation centre | −10° | (absorbed in H3) | S-beh (Hessels 2020) |
| H2 | Head pitch | 0° (sens. −5° to 0°) | free; aims the kernel at the target | S-beh(ind) (Pozzo 1990; Thomas 2020; 't Hart 2012; Foulsham 2011; derived check) |
| H3 | Gaze-in-world elevation centre | −10° | sign-centre elevation if a sign is in view, VCA and LOS; else 0° | path: S-beh + S-beh(ind). Seeking: Derived (Conv + S-phys) |
| H4 | σ_v | 8° | 4° on a sign (sens. 3–5°); 8° when scanning | path: S-beh. Seeking: Assump |
| H5 | σ_h | 15° (W2) | 10° on a sign; 25–30° scanning (W4) | Assump (W2 eye part S-beh) |
| H6 | Who | everyone, all the time, except during seeking | visitors and first-trip occupants: all triggers. Regulars: p = 0.1 per trigger | Assump (direction S-beh: Xie 30 vs 38%) |
| H7 | Where / when | — | decision nodes, entrance (first 5 m), lift lobby arrive/exit, last 10 m to destination | S-beh(ind) (Wiener 2012; Schneider 2023) + Assump (distances) |
| H8 | Duration | — | 1.5 s per trigger (sens. 1–3 s) | S-beh(ind) + Assump |
| H9 | Validation | floor ≈ 35–50% (W7) | visitor sign share ≈ 1–5% of walking time | S-beh (De Cock 2019; IJGI 2025 S-2nd) |
| H10 | Determinism | Triggers are graph events (no random draw). The regular-occupant p = 0.1 uses the seeded RNG only. | same | Assump (spec §5) |

**UI phrasing for the height-band confidence.** Do not show one label for the whole band. Label the two parts separately:
- Walking band: *"Height from measured walking eye angle; head assumed level (indirect evidence: 3 studies + 1 secondary)."* Confidence: **medium**.
- Seeking band: *"Sign-seeking height aimed at code sign heights (1.5 m wall, 2.3 m overhead), not measured gaze."* Confidence: **low (assumed)**.
- Overhead signs: *"Overhead and above-door signs are mostly seen in seeking mode; their score depends on the visitor share and trigger assumptions."*
- Optional tooltip: *"No study measured how high people look when searching for signs; this band is a model assumption."*

### H.6 Not accessed / not found

- **Not accessed:** 't Hart & Einhäuser 2012 full text (Springer); Thomas 2020 Fig. 2 angle values (figure only); Pozzo 1990 full text (angle values); Matthis 2018 full text (press summary only: flat terrain, looked down about half the time, 1.5 s look-ahead); Schwarzkopf et al. 2017 (gaze-angle analysis, Taylor & Francis); Schrom-Feiertag et al. 2017; Schnitzler et al. 2016 (ETRA); Ghamari 2014 dissertation; IJGI 2025 full text (403); Buildings 2025 Changsha VR results (403); Honda/Hasenjäger figshare head-pitch dataset (403; zero set per participant from level walking, so not absolute anyway); CSA B651-18; BCBC 2024 adopted text; VBBL; ISO 23601:2020; arXiv 2510.02533 (low-vision urban head/eye control; PDF unreadable here).
- **Not found:** measured gaze elevation or wall hit heights during sign search; absolute head-pitch mean/SD for level indoor walking; familiar-occupant sign-gaze share in offices.

### H.7 Sources added in §H

- Pozzo, T., Berthoz, A., Lefort, L. (1990). Head stabilization during various locomotor tasks in humans. I. Normal subjects. *Experimental Brain Research* 82, 97–106. doi:10.1007/BF00230842 [abstract via search index].
- Thomas, N.D.A., Gardiner, J.D., Crompton, R.H., Lawson, R. (2020). Look out: an exploratory study assessing how gaze (eye angle and head angle) and gait speed are influenced by surface complexity. *PeerJ* 8:e8838. doi:10.7717/peerj.8838. https://pmc.ncbi.nlm.nih.gov/articles/PMC7134013 [full text; Fig. 2 not readable].
- 't Hart, B.M., Einhäuser, W. (2012). Mind the step: complementary effects of an implicit task on eye and head movements in real-life gaze allocation. *Experimental Brain Research* 223(2), 233–249. doi:10.1007/s00221-012-3254-x [via Thomas 2020 only].
- Foulsham, T., Walker, E., Kingstone, A. (2011). The where, what and when of gaze allocation in the lab and the natural environment. *Vision Research* 51(17), 1920–1931. doi:10.1016/j.visres.2011.07.002. https://repository.essex.ac.uk/1593/ [abstract].
- Kothari, R., Yang, Z., Kanan, C., Bailey, R., Pelz, J.B., Diaz, G.J. (2020). Gaze-in-wild: a dataset for studying eye and head coordination in everyday activities. *Scientific Reports* 10, 2539. doi:10.1038/s41598-020-59251-5. https://pmc.ncbi.nlm.nih.gov/articles/PMC7018838 [full text, first 100k chars].
- Matthis, J.S., Yates, J.L., Hayhoe, M.M. (2018). Gaze and the control of foot placement when walking in natural terrain. *Current Biology* 28(8), 1224–1233. doi:10.1016/j.cub.2018.03.008 [press summaries only].
- Schneider, A., Vollenwyder, B., Krueger, E., Mühlethaler, C., Miller, D.B., Thurau, J., Elfering, A. (2023). Mobile eye tracking applied as a tool for customer experience research in a crowded train station. *Journal of Eye Movement Research* 16(1):1. doi:10.16910/jemr.16.1.1. https://pmc.ncbi.nlm.nih.gov/articles/PMC10624146 [full text].
- De Cock, L., Michels, R., Viaene, P., De Wulf, A., Ooms, K., Vanhaeren, N., Van de Weghe, N., De Maeyer, P. (2019). Comparing written and photo-based indoor wayfinding instructions through eye fixation measures and user ratings as mental effort assessments. *Journal of Eye Movement Research* 12(1). doi:10.16910/jemr.12.1.1. https://pmc.ncbi.nlm.nih.gov/articles/PMC7903249 [full text].
- Kwon, J., Schmidt, A., Luo, C., Jun, E., Martinez, K. (2025). Visualizing spatial cognition for wayfinding design: examining gaze behaviors using mobile eye tracking in counseling service settings. *ISPRS Int. J. Geo-Information* 14(10), 406. doi:10.3390/ijgi14100406 [search snippets only; 403. 24 first-time visitors, university building with counseling centres].
- Sun, L., Xu, Y., Teng, S., Wang, B., Li, M., Ding, S. (2022). Research into the visual saliency of guide signs in an underground commercial street based on an eye-movement experiment. *Sustainability* 14(23), 16062. https://ideas.repec.org/a/gam/jsusta/v14y2022i23p16062-d990497.html [abstract].
- Li, Y., Men, T., Ran, J., et al. (2025). Assessment of visual effectiveness of metro evacuation signage in fire and flood scenarios: a VR-based eye-movement experiment. *Buildings* 15(20), 3771. doi:10.3390/buildings15203771 [snippet only].
- Viaene, P. et al. (2016). Examining the validity of the total dwell time of eye fixations to identify landmarks in a building. *JEMR* 9(3):4. https://bop.unibe.ch/JEMR/article/view/2526 [abstract; familiar participants, landmarks not signs; not used for values].
- U.S. Access Board. 2010 ADA Standards, ch. 7 (§703). https://www.access-board.gov/ada/chapter/ch07 [read].
- Accessibility Standards Canada. CAN-ASC-2.4 Wayfinding and Signage, §12 Signage (draft, Jan 2026). https://accessible.canada.ca/creating-accessibility-standards/can-asc-24-wayfinding-and-signage/12-signage [read, partial].
- NRC Canada. NBC 2020 Div. B proposed change 1571, Art. 3.8.3.9 (public review 2022). https://nrc.canada.ca/en/certifications-evaluations-standards/codes-canada/codes-development-process/public-review/2022/pcfs/nbc20_divb_03.08.02.10._001571.html [read].
- Braille Literacy Canada (2024). Accessible Signage Guidelines. https://www.brailleliteracycanada.ca/storage/standards/BLC%20Accessible%20Signage%20Guidelines%202024.docx [snippet].

### To record in decisions.md (§H)
- **Upgrade:** head pitch 0° while walking on flat floors moves from Assump to **S-beh(ind)**. There is still no absolute measured mean/SD.
- **Reframe:** the "wall hits at 0.0–1.1 m" problem concerned the centre ray. The walking kernel gives 1.5 m wall signs about 0.5–0.67 of peak density. The real under-count is **overhead and above-door signs within about 10 m**.
- **Assumption:** seeking mode is target-aimed (σ_v 4°) at code sign heights. No measured sign-search gaze elevation exists in the sources reached.
- **Assumption:** seeker = visitors and first-trip occupants; regulars p = 0.1; triggers at decision nodes, entrance 5 m, lift lobby, last 10 m; 1.5 s per trigger.
- **Convention:** sign centres 1.50 m wall (CAN-ASC-2.4 draft; NBC/BCBC tactile 1500 mm), 2.30 m overhead (≥ 2.05 m clearance). The exit-sign 2.10 m is Assump.
- **Not verified:** ADA 2030 mm overhead (§307.2 not read), CSA B651 and adopted BCBC/VBBL text, ISO 23601 1.65 m.
- **Decision needed:** use either the Xie S2 notice probabilities or the seeking-kernel sign share for "expected noticings", not both.
