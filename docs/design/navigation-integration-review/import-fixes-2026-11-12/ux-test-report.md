# Independent live import-fix regression — 2026-11-12

**PASS for the bounded live checks, including the final source-floor marker correction.** No new UX score and no whole-application re-review. Implementation, tests, fixtures, specifications and decisions were not changed by this reviewer.

## Source and method

Actual installed Chrome, one persistent context, app at http://127.0.0.1:5175. Reviewed build **9e70ce2+dirty-a3e84bf009cc**. The broad pass is tied to this actual recorded build. A final source snapshot is saved in ux-final-source-snapshot.json. The earlier ux-manifest / source-end files have empty file maps due to a reviewer filename-filter mistake; they are not valid evidence of hash stability. The parent froze source for each pass and identified the intervening change as the isolated source-floor matching correction. Broader usability results are carried forward unchanged rather than claimed as rerun on the final correction.

The connector was explicitly **synthetic**, labelled SYNTHETIC FIXTURE — NOT LIVE REVIT in the UI. Browser interception served the unmodified fixtures/whole-building/native-3d.json meta.draft_3d with separate status captureVersion 8, then native-3d-v7.json meta.plan with separate status captureVersion 7. No live Revit was accessed; this does not validate extraction in Revit. Connection and Sync floor used the actual application controls and import pipeline. The mock was removed afterward. No completed simulation state was injected.

## Import checks

| Check | Result |
|---|---|
| Report placement and default disclosure | PASS. Read in 3D directly below Whole ground floor heading/counts; What was read initially collapsed. |
| Captured inventory | PASS. Eleven groups, 87 rows: rooms13, room pieces14, doors11, stairs7, stair runs10, stair landings4, slabs13, chairs10, table1, other furniture3, plumbing1. Exact used/dropped counts and reason totals match source report. Non-primary design-option count retained. |
| Dropped rows | PASS. Six omissions retain source labels, IDs, reasons, explicit floor names or Floor unknown; computed row text color rgb(164,49,38). See import-3d-rows.json and import-3d-omissions-mobile.png. |
| Keyboard | PASS. Enter opens/closes outer disclosure; Tab moves to first nested SUMMARY; Enter operates nested groups. Native disclosure semantics retained. |
| Local review tabs | PASS. Rooms, Doors and Arrival switch selected state and remain present for both capture formats. |
| Older capture | PASS. Separate v7 status yields Read by levels: capture version 7: no room heights or floors above grade; re-capture with the current add-in. Fallback counts explicitly say this is not a full 3D inventory; 24 rooms,9 doors,8 targets,15 obstacles,4 entrances. |
| Responsive review | PASS at1440×1000 normal and390×844 reduced motion. No horizontal document overflow; labels wrap and controls remain usable. |
| Source positions and marker | PASS after the narrow correction. Selecting the existing L3 office shows exactly one red Planter circle and label at actual source XY [8,22] (SVG cx=8, cy=-22). L2 and ground selections have no dropped markers; all five unlocated omissions remain explicit list rows. |

**Final focused correction retest:** The first browser pass exposed a canonical floor mismatch: source levelId lv-l3 plus phaseId ph was not matched to reading row lv-l3:ph. After the isolated correction, the same unmodified fixture was re-imported through the synthetic connector and the existing Selected room control selected 301 · Office (l3-office). At1440×1000 normal and390×844 reduced motion, the circle stroke and text fill both compute to rgb(164,49,38); the title retains the precise omission reason. No horizontal overflow. Selecting l2-u201 and g-cafe yields zero dropped markers; returning to l3-office yields only Dropped: Planter. All six omission rows remain available, including the five without XY. Evidence: planter-marker-retest.json, planter-desktop-normal.png, planter-mobile-reduced.png. No wrong-phase or coordinate data was fabricated for this live retest; automated tests own wrong-phase exclusion coverage.

## Approved polish regression

Actual office-morning run **app-office-morning-1794542679163**, seed1, Wednesday100%, default0% step-free, Person4. Actual pinch run **app-pinch-1794542756217**, seed1. The extra unsupported stepFreePercent URL text used by the harness did not configure accessibility; the UI correctly reported0%, so no20% coverage is claimed.

- **Four persona cells passed:**1440×1000 and390×844, each normal/reduced motion. Selecting Person4 focuses H1; exactly one Tab reaches Play their day. Back to playback controls from the late timeline focuses Play and never starts playback: actual replay time remains5581 after350ms. End/Home complete at actual10800/5581. Controls remain static, before views in DOM, with no horizontal overflow. persona-regression.json and persona-*.png.
- **Results passed** at desktop normal/mobile reduced. Native Assumptions & sources opens by keyboard. Held finding retains three complete supplied-scenario drivers; queue finding refreshes to four, including actual2.25 door rate,2.2 leaf precedence,3.1 ceiling,100 supplied actors,0–9.9s arrivals and150s observation. Changing findings closes the disclosure; reopening shows correct new evidence. No generated lunch timetable is incorrectly attributed to scripted actors. results-regression.json and results-queue-confirmation.json.
- **Navigation passed:** exactly four global Workspace destinations. Plan & setup → Check plan → Review plan detail: Low / Mid / High remains a local route. All three stages preserve the same pinch run identity. local-navigation.json and local-detail-mobile.png.

No material failure was observed within these checks. A harness-only undefined Node window reference and an absent main locator were corrected during inspection; neither was an application failure. Browser was parked at about:blank between passes. After the final marker retest, mock routes were removed and only this task-owned browser context was closed.

## Automated checks

This live reviewer did not rerun suites. Completion update from the parent: the separate automated tester verified **140/140 across 17 files**, UI typecheck and production build after the final coordinate correction. See that tester's report for authoritative command output. The previous polish report's 54-test count is historical and is not asserted for the current collection.

## To record in decisions.md

Nothing. The synthetic connector and marker coverage limitation are test scope, not product decisions.
