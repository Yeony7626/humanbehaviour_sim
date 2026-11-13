# Seagram circulation evidence

Development study requested by Yeony, 6 November 2026. No production model, fixture, phase gate or approval record is changed.

## Finding

The north open work area has the largest modeled density-blocked time among the four open work areas: 26.0 ± 6.6 person-minutes per day. It also carries 330.8 ± 35.7 sampled through-visits per day. More passing traffic alone does not establish a bottleneck.

Two table-clearance hypotheses were tested. Clearing the western aisle removes two informal tables and eight seats; clearing both internal aisles removes four tables and sixteen seats. Both retain all 91 desk targets and every room boundary and door.

The paired changes in north-area blocked time are +1.2 ± 3.9 and +0.1 ± 3.0 person-minutes per day respectively (95% Student-t intervals, five seeds). Neither demonstrates a reliable reduction. Keep the existing layout as a valid choice; inspect remaining desk-edge hotspots and the grid representation before sacrificing seating.

## Limits

These are actual simulation records, not observed building performance. Repeated W_GRIDLOCK events invoke the model's 30-second escape into a full cell. This makes stop-time magnitudes sensitive to grid and furniture representation. Confidence intervals describe seed variation only, not model error. Unchanged generated populations and schedules control demand, but subsequent behavior can still diverge by layout.

Through-visits are sampled room visits entering from one room and leaving for a different room with no intervening sitting/standing sample. They are not exact doorway events. Heatmaps show five-seed daily mean moving or density-blocked person-minutes in 1 m² cells, using the same absolute bands across plans. Replay shows seed 1's recorded trajectories, one-second samples, moving positions interpolated for display. The common three-minute window is selected deterministically from the baseline's busiest blocked-time 15-minute north-room bin; see `summary.json` for the exact rule and time.

## Evidence and reproduction

- `engine.mjs`, `build.json`: frozen production engine and SHA-256. Retain this bundle to reproduce this study; running `freeze.mjs` again would capture a different current build.
- `*.plan.json`, `*.loaded.json`, `variants.json`: exact layouts and removed object IDs.
- `baseline-1.json` through `both-5.json`: all 15 run records, warnings and measurements.
- `*-replay.json.gz`: full seed 1 trajectories for each layout.
- `summary.json`: metrics, paired differences and replay-selection provenance.
- `../../mockups/seagram-circulation/results.json`: compiled presentation data; digest in `results.sha256`.

From the repository root, regenerate presentation data and check the archived study:

```powershell
node docs/design/studies/seagram-circulation/compile.mjs
node docs/design/studies/seagram-circulation/check.mjs
```

To reproduce individual simulations using the preserved engine:

```powershell
node docs/design/studies/seagram-circulation/run.mjs baseline 1
```

Repeat for `baseline`, `selective` and `both`, seeds 1–5, then compile and check. `batch.mjs` is the historical remaining-12-run launcher; it presumes baseline seeds 1–3 already exist. `initial-default-scenario-*` records are an excluded exploratory run with different occupancy/grid settings and must not enter this comparison.

Configuration matches the existing arch540-a office-day app scene: 07:00–19:00, one-person-per-desk occupancy scenario, 0.25 m walk grid, 0.1 s time step. Production held-time and independent room observation use 0.5 s samples. All paired runs share generated population, resolved configuration apart from seed identity, and engine hashes. `check.mjs` verifies those invariants, unchanged structural fields/desks, heat/room held-time conservation, replay integrity, and paired differences. It does not replace a phase gate or field validation.

## Deliverables

Interactive screen: `../../mockups/seagram-circulation/index.html`. Review sheet: `../../mockups/seagram-circulation/review.html`, selectable option B or C. Static PDF: `../../../../output/pdf/seagram-circulation-study.pdf` (option B drawings, all three options in the table).
