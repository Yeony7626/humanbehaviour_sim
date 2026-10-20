# Gaze fixtures (Phase 6, gaze gate)

Hand-written plans and `GazeSample` batches for `packages/sim-core/test/p6-gaze.test.ts` (spec §13 P6 "Gaze", §11.1, §2.7, tolerances §12). Gate-author files (test agent, 2026-10-20): the coding agent builds against them and does not edit them. Each plan carries `meta` with the hand-computed expected values.

- `flat-wall.json` + `flat-wall.samples.json` — `gaze.flat_wall_height_distribution`: a 40 × 12 m lobby; one occupant walker facing the north wall at d = 2, 4, 8 m. `meta.expected` holds the closed-form floor / ceiling / 27 height-bin shares per d (Simpson hand calc; the test recomputes them with erfc and checks both).
- `two-rooms-wall.json` + `two-rooms-wall.samples.json` — `gaze.no_look_through_walls` (and the hand-batch half of `gaze.deterministic_and_read_only`): rooms A and B share x = 10 with no door; walkers and standers in A face it; B holds two obstacles.
- `office-corridor.json` + `office-corridor.samples.json` — `gaze.exposure_only_through_door_sightline`: a cellular room K with 8 desks above corridor C; door `dCK` between them (the test removes it for the no-door case). `meta.visible_desks_with_door` = the hand-derived set.
- `seated.json` + `seated.samples.json` — `gaze.seated_looks_never_reach_floor`: 15 state-6 samples in an open-plan room with stated desk headings; `meta.expected.worksurface` = 7.5 × 0.2 × F₀(0°).

Sample batch format: `{ note, ticks: [{ t_s, samples: GazeSample[] }] }` (flat-wall: `cases: [{ d, ticks }]`). A `GazeSample` is `{ id, x, y, level (level id), heading_rad, state, speed_mps, role, lead_xy?, remaining_m? }` (§11.1; `speed_mps` is carried from the §3.1 frame record and not read by the gate).

`gaze.deterministic_and_read_only` and `gaze.mass_conserved` also run `fixtures/plans/office-floor.json`, seed 1, 09:00–10:00, with k_meas 1 and `meta.p3.k_user`.
