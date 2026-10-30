# fixtures/plan-edits — tier-2 what-if gate (P6)

Gate-author fixtures (test agent, 2026-10-22) for the nine spec §13 P6 "Tier-2 what-if" lines. The coding agent builds
against them and must not edit them. Gate files: `packages/sim-core/test/p6-plan-edits.test.ts`,
`packages/sim-core/test/p6-whatif-tier2.test.ts`, `packages/ui/test/p6-whatif-tier2.test.ts`.

| file | what | used by |
|---|---|---|
| `office-floor-stated.json` | `plans/office-floor.json` with every room's `tag` stated (the tag its label already maps to), `L00-cafe` `area_m2: 60`, `L00-d-cafe` `rooms` + `width_m`, and 14 drawn desks in `L01-work` (`L01-desk-01..14`) instead of auto desks; `meta.p3.k_user` as office-floor | every office-floor case |
| `two-rooms-corridor.json` | corridor C, café A and meeting room B sharing the wall x = 8, an L-shaped open office L behind a 0.5 m gap; every room states `tag` + `area_m2`, every door `rooms` + `width_m`; A states capacity 4 and four seats | shared wall, outside wall, split, merge, door / target ops, rule 1–3, every error case except UNREACHABLE / REF |
| `edit-cases.json` | 17 valid cases (expected stated file as `expect.set` / `expect.removed` against the base, `dropped_targets`, `reasons`) · 18 invalid cases (`code`) · `grow` meta (target counts, inset boxes, carve anchors) | `planedit.*`, `whatif.tier2_classification`, `whatif.tier2_run_equals_fresh_plan`, `whatif.tier2_neutral_edit_zero_difference`, `whatif.tier2_pairing_reported` |
| `whatif-pins.json` | tier, sim_tier and `variant_hash` of every `whatif/edit-lists.json` list, pinned on `b672122` (sim-core identical to the `c2757c3` gate PASS) | `whatif.tier2_classification` |
| `paired-runs.json` | 6 base + 5 variant run records (seed 6 base only), hand Δ̄ / s_Δ / CI per summary metric | `runset.paired_difference_ci` |
| `move-templates.json` | template cases (template, params, expected edit list, hand), the new-plan titles and note, the title → template table | `diagnosis.move_templates_and_variant_cards` |
| `diagnosis-cards.json` | base / variant / quick-look card sets (per-seed scores) and the expected status of each card | `diagnosis.move_templates_and_variant_cards` |
| `split-room-cases.json` | three single-level plans (owner 2026-10-29 amendment 6): meeting-room capacity vs seats disagree, the largest-capacity room has the fewest seats (< 10), an equal-capacity tie; each case names the expected split-space room with its hand text | `diagnosis.move_templates_and_variant_cards` (split-room clause) |

Hand calculations sit next to each value (`hand`, `meta.hand_calc`). Key numbers:

- t₀.₉₇₅,₄ = 2.776445105197799 (R `qt(0.975, 4)`; the 4-df closed form 2√(q − 1), q = cos(⅓ arccos √a) / √a, a = 4p(1 − p), agrees to 2e-15).
- Café grown 1 m into the corridor: 70 m² → ⌊70 / 10⌋ = 7 auto seats (base 6). The corridor keeps both the moved and
  the fixed vertex at the inserted end point (20, 6), so it stays one rectilinear simple polygon.
- Carve 3.6 × 3.0 m from L01-work (160 m²): 149.2 m², P = ⌊149.2 / 20 × 1 × 1.5⌋ = 11 (base 12); drops desks 02 and 03.
- Card status: geometry ±60 person-s a day (≥ 60 counts); simulated by the paired 95 % CI; one paired seed → "1 seed — direction only".

Readings the gate makes where the spec leaves a choice (recorded in the gate-author report): polygons from carve / split /
merge / a yielding neighbour compare as counter-clockwise cyclic sequences without collinear vertices; arrays compare by
id; template placement choices are explicit `params`; door widening is centred.
