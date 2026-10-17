# VGA reference (spec §7, §13 P5 `vga.integration_matches_depthmapx`)

`office-floor.depthmapx.csv`: depthmapX VGA of `fixtures/plans/office-floor.json`, level **L00** only, 1.0 m grid,
480 cells, centres at (0.5 + i, 0.5 + j) in the plan frame (the walk-grid origin is (0, 0)). Columns as depthmapX
exports them (`pointmap-data-csv`); the gate column is `Visual Integration [HH]` (global, radius n).

Generated 2026-10-17 with depthmapXcli 0.9.1 (`depthmapXcli_win64.exe`, official release
github.com/SpaceGroupUCL/depthmapX v0.9.1, SHA-256 04ce9cb67a151d40786ddc51b81c9f703ad75a879ce24c476b1fcf0054f52fcd),
owner-approved download. Recipe:

```
node plan2dxf.mjs ../plans/office-floor.json L00 office-floor-L00.depthmapx-input.dxf 0.5
depthmapXcli -m IMPORT  -f office-floor-L00.depthmapx-input.dxf -o l00.graph
depthmapXcli -m VISPREP -f l00.graph -o l00.graph -pg 1.0 -pp 6,9 -pm
depthmapXcli -m VGA     -f l00.graph -o l00.graph -vm visibility -vg -vr n
depthmapXcli -m EXPORT  -f l00.graph -o l00.csv -em pointmap-data-csv
```
then x and y each − 0.5 (back to the plan frame) → `office-floor.depthmapx.csv`.

Drawing choices (assumptions, A):
- Walls = every room polygon edge on L00 minus the interior door segments (plus obstacle edges; L00 has none).
- Exterior doors (segment on one room's boundary only: `L00-d-street`) are drawn closed. No cells exist outside the
  rooms, and a straight sight line cannot leave and re-enter through one opening, so indoor visibility is unchanged;
  closing it stops depthmapX's fill leaking outside the building.
- The drawing is shifted by +0.5 m in x and y because depthmapX centres grid cells on multiples of the spacing; the
  shift puts its centres on ours (0.5 + i) and keeps cell centres off the walls (walls lie on whole metres).
- depthmapX's visibility test is its own (not literally Bresenham); the ± 5 % per-cell tolerance is the spec's.
