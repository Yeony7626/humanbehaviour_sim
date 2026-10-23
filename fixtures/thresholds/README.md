# Threshold, grade-level, exit, count-line and import fixtures (P6 step 1)

Gate fixtures for spec §13 P6 "Thresholds, grade levels, exits, counting lines, import" (owner 2026-10-22, D1–D10, step 1). Gate-author files (test agent, 2026-10-23): the coding agent builds against them and does not edit them. Each file carries `meta` with the hand-computed expected values; tolerances are spec §12.

| file | gate line(s) | what it is |
|---|---|---|
| `legacy-pins.json` | `thresholds.legacy_plans_unchanged`, `egress.street_exits_counted` (ARCH540), `countline.flow_equals_hand_count` (office-floor config) | Pins computed on the pre-build HEAD `abfcdcb` (Node v24.19.0): `plan.hash` / `walkHash` of every `fixtures/plans/*.json` (`no-entrance`: its error codes), SHA-256 of frames and events for six 1-h seed-1 runs with the stated configs, `office-floor` `encodeGaze`, the what-if base hashes and edit-case variant hashes, ARCH540 A / B egress (per-level `exit_m`, per-desk `exit.m`, exit-stair door points). |
| `loader-cases.json` | `thresholds.loader_rules` | Two bases (ground + typical; typical floor) and patches: ten invalid cases, one code each; two valid cases (one-room glazed / half on a non-grade level → `"outside"`; stated fields kept as stated). |
| `threshold-cases.json` | `thresholds.walk_crossing_by_kind`, `thresholds.sight_by_kind` | Two rooms A / B sharing x = 10; one case per kind on the shared wall (1.0 m, ends on 0.25 m cells); the one-room `merged` drawing with the wall remains as solid segment elements and the `equivalent` element per kind; the flat-wall walker sample batch. |
| `opening-pinch.json` | `thresholds.opening_no_cap` | `corridor-pinch` drawn three ways: 1.0 m door, 1.0 m opening, one room with a 1.0 m pinch between two segment elements; pinch ends on walk-cell boundaries. |
| `steps-ramp.json` | `thresholds.steps_ramp_time_and_wheelchair` | Plan with steps (rise 0.6, default length 0.96 m) and a ramp (rise 0.3, default length 3.6 m, speed factor 0.9); hand times 13.940299 s and 14.925373 s. |
| `two-grade.json` | `levels.multi_grade_loader`, `egress.street_exits_counted` | L00 ground + L01 typical `grade: true`, a street entrance on each, an exit stair; arrival config (≥ 1000 actors); exit points and Euclidean hand egress per desk, with and without the street exits. |
| `countline-frames.json` | `countline.flow_equals_hand_count` | A plan with three drawn lines (diagonal, vertical, the same vertical on L01) and one threshold; hand-written frames and records; per-minute + / − and p/min, p/min/m by hand. |
| `import-errors.json`, `import-errors/*` | `import.round_trip_and_errors` | Four files the import entry must refuse (unparsable text → `E_JSON` line 5 column 15; `E_THRESHOLD_KIND`; `E_THRESHOLD_FIELD`; `E_EXIT` + `E_COUNT_LINE`) and their expected codes and entity paths. |

`fixtures/rhino/threshold-lines.json` (gate `analyzer.open_lines_become_openings`, `tools/rhino/test_thresholds.py`) holds the plain-data Rhino drawing format that `tools/rhino/thresholds.py` reads (`meta.format`) and the expected door entries and levels.
