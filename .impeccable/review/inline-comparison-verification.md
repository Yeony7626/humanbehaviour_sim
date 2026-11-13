# Inline comparison verification — 2026-11-06

Scope: Phase 6 results and design suggestions; no phase transition. The owner requested running comparisons, progress and actual consequences beside the approved architectural drawings.

## Independent verification

The separate read-only test-agent reported PASS after the final baseline-history correction:

- UI typecheck.
- `study-comparison.test.tsx`: 9/9.
- `results-study.test.tsx`: 5/5.
- Existing tier-2 gate: 3/3.
- Existing fidelity gate: 6/6.
- Builder's final suggestion UI and existing suggestion gate check: 5/5 (28 targeted tests total across the recorded checks).
- 13 plan-edit serialization cases: actual run plan hashes match drawing previews; frozen baseline inputs unchanged.
- Actual 800-second worker, map observers on/off: identical run records, 59 events, snapshots, held evidence and design metrics.
- Actual five-seed metrics-only SeedSet with Node worker transport: at most two simulation workers, stages 1/3/5, five records, zero full-map cache calls.

Two issues found and fixed during verification: missing sticky stage-instability history; and history captured against a lagging baseline. History now waits for matching baseline days and catches up through the base subscription even offscreen. Disposal releases that subscription.

## Actual Seagram browser run (builder-observed)

Route: `http://127.0.0.1:5173/?panel=read&scene=arch540-a`. Selected finding: Open Plan (east wing north), through circulation and held delay. Selected move B: screen seated people from the walkway with 1.5 m screens.

| Quantity | Actual result |
|---|---|
| Existing finding score | 26.0 person-min/day, five days |
| Proposal score | 25.4 person-min/day, five days |
| Paired change | −0.6 ± 0.8 person-min/day; 95% CI; five paired days |
| Classification | Within noise; no demonstrated improvement |
| Seating | 91 desks retained; other seats retained |
| New ranked findings | None at the completed five-day stage |

The first attempt using five full-map workers failed with `E_INTERNAL: Array buffer allocation failed`; the screen exposed the error and retry action. The completed run used two lanes and omitted unused map observers. The independent observer-equivalence test verifies that this does not change measured simulation outputs. Early days showed provisional results and uncertainty before the final result replaced them.

Navigation to Maps and back preserved the active run. Selecting C while B ran showed B's active status and disabled starting another comparison; returning to B restored its progress. Only B acquired measured values; C/D remained untested. Furniture run controls were verified above drawings/table, and preview replacement changed no saved plan.

## Visual evidence

- `inline-comparison-complete-desktop.png` and `inline-comparison-complete-mobile.png`: actual completed Seagram run, before a nonvisual baseline-lag edge correction. This case already had a complete baseline and is unaffected by that correction.
- `inline-comparison-mobile-control.png`: real running control immediately under option selection.
- `inline-caption-375.png`: final source at 375px viewport; content width 360px, title column right edge 344px (16px inset), no text overflow.
- `inline-layout-controls.png`: run action precedes drawings and comparison table.
- `inline-instability-fixture.png`: clearly labelled synthetic UI fixture using the actual ComparisonControl component. It demonstrates warning presentation, not a Seagram simulation result.

The independent finish reviewer scored all five requested fixes resolved and returned **ship**, scoped to that fix list. Scoped documentation was checked separately; existing DESIGN.md and sidecar remain the visual authority. Human visual approval remains with Yeony.

## Limits retained

Heatmaps/replay show the existing plan's recorded day. Proposed geometry has no invented heat or replay. Whole-floor time lost is not supplied by the finding and remains unavailable. Tests do not apply a move or alter the saved What-if draft. Results live with the current baseline session; browser reload or replacing that baseline discards this comparison workspace. Metrics-only results do not enter the full-map run cache. Robustness to changed assumptions is not established by paired seeds.

Final production build passed (523 modules). Existing Vite native-config and large-chunk advisories remain unchanged.
