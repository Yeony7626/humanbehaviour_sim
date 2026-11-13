# Independent picky UX review — integrated main tool, round 2

Yeony — role: independent senior UX reviewer. Frozen build reviewed independently; no architect score or detector output read. Expert-agent judgment, not a human usability study or Phase 6 gate.

## Verdict

**9.0/10, raw9.0, no 8-point cap. Strictly greater than9 target NOT met.** The three round1 material failures are corrected and verified. One material keyboard failure remains: Undo preview removes the focused control and leaves focus on BODY. It reproduced in all four width×motion combinations, so T10 fails. Missing round1 keyboard execution is now completed.

| Fixed dimension | /2 | Evidence and remaining deduction |
|---|---:|---|
| Entry/navigation | 1.9 | Fresh source chooser/import review/rejected file/cancel regression passes. Minor discoverability: the setup action Review plan detail does not advertise the available Low/Mid/High levels. Their actual review controls remain present. |
| Language/data hierarchy | 1.8 | Applied weekday/attendance/preset/desks, observation window, repeated-day meaning, physical-object costs and exact source geometry now accompany measured evidence. Remaining density is real: manual tools and the review sheet ask substantial reading; some technical wording could be shorter. |
| Change ease/reversibility/manual route | 1.9 | Two validated changes tested independently, exact geometry receipts, real manual wall edit+undo, choice/original/download paths all work. Minor repeated explanation between preview and report. |
| State/history/recovery | 1.9 | Retained tested choice/evidence, note and applied Friday50% scenario survive reload. Draft settings cannot change export identity. Room/layer/history retain context and do not restart run. Saved-state scope is explicit. Minor long provenance presentation. |
| Keyboard/responsive/semantics | 1.5 | Full four-cell keyboard matrix executed. Test-start focus transfer/status and compact responsive action work; reduced motion has no active animations. Undo leaves BODY with no visible focus in every cell: material failure. |

## Tested scope and evidence identity

Chrome channel via @playwright/test; same independent persistent profile, separate round2 evidence directory. New frozen source hashes in round2/manifest.json were rechecked unchanged at end. Actual run build: 9e70ce2+dirty-a4152566da9c. Source plan hash d1178df31fbecd34049f0b9ddc6f4e30179013eb04dd25e64cc1dcbc184ca738. Baseline applied config hash e03017fe2fd0f68daa05c34fdcdc43c26676309e707086afcd511a0256623bef. Completed ARCH540 A scenario: Friday,50% attendance,assigned desks,office preset,07:00–19:00,seed1,one day. Matching worker comparisons have their own resolved config hashes listed in actual summaries. No evidence or completion state was injected.

Four full keyboard chains: desktop1440×1000 normal; desktop1440×1000 reduce; mobile390×844 normal; mobile390×844 reduce. Each selected a validated option, pressed Test by Tab/Enter, waited for actual completion/rendered enabled Keep, retained it, navigated to report/download, returned, retained original, downloaded original, returned, reselected and activated Undo preview. Note entry is ancillary and used its normal textarea. Four tested-option summaries and four original summaries are preserved. Key traces are cumulative:98,216,364,472 focus transitions. They must not be summed as independent counts.

## Cases

| Case | Status | Round2 execution |
|---|---|---|
| T01 Entry/source | PASS | Fresh independent context showed clear PDF/model/prepared JSON routes. Prepared repository office-floor-furnished.json again reached explicit geometry review. Original full confirmed-import run remains in round1 evidence; round2 canceled before replacing active study. round2/01-source-review.png;step1003.json. |
| T02 Review/setup | PASS | Invalid JSON rejected with13 concrete problems and unchanged-plan message. Valid geometry review still shows15 outlines/14doors, explicit Mid suggestion and all Low/Mid/High choices; Back to import review returns cleanly. Draft Monday25%3days retained on returning to setup, while applied Friday50%1day remains unchanged. |
| T03 Draft/recording | PASS | Unapplied Monday25%3day draft leaves report and URL Friday50%1day. Returning retains draft. Actual downloaded unapplied-draft-summary.txt states applied Friday50%,seeds1,one completed ofone requested. Reload restores applied config, not draft. Actual application of Friday50% was verified in round1 and frozen-build direct-link restoration was independently verified now. |
| T04 Maps/manual | PASS | Real manual wall[39,44]→[39.5,44] on ARCH540 accepted as one edit; Undo restored zero. Map Cafe selection and modeled-stop layer survive Results→Back. Replay Play/Pause advances slider11340→11402.5, matching completed recorded data. |
| T09 Retain/report/download | PASS | Both screen and walkway completed actual matched comparisons, retained/downloaded in all keyboard cells. Retained walkway summary stayed byte-identical after unkept screen preview plus browsing Cafe and Results/history. Retained region remains Open Plan east wing north. Tested and original decisions download correctly. Note,choice,evidence and scenario survive reload; source geometry remains unchanged. |
| T10 Keyboard | FAIL | All four complete chains executed. Focus after Undo is BODY/no outline in every cell, including after250ms in desktop-reduced. No trap, but users lose their place and next navigation begins again near page start. Test→progress focus transfers correctly to SECTION; status is perceivable. round2/matrix.json and four *-keyboard.json files. |
| T11 Recovery | PASS | Applied scenario and retained choice/evidence/note survive actual reload and direct URL. Back/Forward preserves map room/layer; run_id unchanged across ordinary navigation. Source cancel works. Unapplied draft cannot rewrite restored applied scenario. round2/before-reload.txt,after-reload.txt and recorded step outputs. |
| T12 Narrow output | PASS | Both mobile motion modes complete real comparison→keep→report/download. Button44.1px high,SVG16×16; pagewidth390 with scrollWidth375 (scrollbar). Names/actions wrap, plan scale+locator visible, report controls precede document on narrow layout. Report tables use local horizontal scrolling rather than page overflow. round2/04-mobile-normal-preview.png,05-mobile-final-report.png,06-mobile-report-viewport.png and two mobile summaries. Keyboard Undo failure is separately T10. |

## Round1 fixes verified

- UX-1: desktop Test button292.5×44.1px,SVG16×16; mobile343×44.1px,SVG16×16. The prior266px SVG no longer dominates the decision area.
- UX-2: downloaded summaries explicitly state Friday50% attendance,office preset,assigned desks,07:00–19:00 observation window,walk grid,one completed day/seed1 and repeated-scenario interpretation. Exact edit IDs/coordinates/physical-object costs are included. Those claims remain applied-scenario values while a different draft is pending.
- UX-3: actual reload restores retained walkway,matching tested comparison,note and Friday50% config. UI/summary explicitly says stored in this browser until browser data is cleared. A second reload with a different unapplied draft again restored the retained applied context.

## Remaining material failure: UX-4 — Undo preview loses keyboard focus

Reproduction in any of the four configurations: keyboard select suggested option; test; keep; report; return; retain original; reselect an option; Tab to Undo preview; Enter. The preview is removed and document.activeElement is BODY, with computed outline none. Desktop-reduced capture waits250ms, so this is not merely a React-frame timing observation. The normal desktop and both mobile traces confirm the same state. The user loses position after a reversible action; focus should move to a stable meaningful control, such as the original-choice card or suggestion heading. Preserve the original/retained decision semantics while fixing focus.

The fixed rubric forbids >9 with this unresolved material issue. No misleading conclusion,lost retained decision or blocked core task remains observed, so the round1 cap8 no longer applies.

## Independent design assessment

The corrected comparison action restores a useful desktop three-part reading order: choice,drawing,consequence. Mobile uses the same semantic order and the added scale/locator makes the selected region legible. The application remains specific to architectural review rather than a generic dashboard. Exact edit receipts and physical-workstation caution improve trust; report and manual-editor density remain minor deductions. Low/Mid/High functionality is present, but its setup entry could name it more directly. No detector output informed this judgment.

## Limits and next retest

The record covers one-day directional comparisons, not multi-day statistical validity or behavioral calibration. Round1 imported fixture five-day evidence remains separate. First source steps reused stable capabilities with fresh-context regression rather than repeating an unnecessary entire fixture run. The review was frozen during testing. A label-exactness timeout during the second chain was a harness selector mismatch caused by the textarea label including its saved-state help; it was corrected by targeting the visible placeholder, and the chain was completed. No product failure is claimed from that timeout.

After the focus correction, rerun all four Undo paths with focus assertions and a narrow report/layout check; retain the existing completed comparison/download evidence unless source changes affect it. Any newly added persona or mobility functionality belongs to its own explicit validation scope and must not be inferred from this score.

## Owner follow-up: Low / Mid / High placement

Independent source review supports preserving progressive disclosure. docs/superpowers/plans/2026-11-11-navigation-integration.md explicitly records four persistent destinations, one Review action, and detail stages local to editing. docs/design/live-workspace-direction.md distinguishes plan-detail presentation from simulation fidelity and keeps controls near drawings. This is a reason for those controls to recede when the user reviews results; they have not been removed.

I opened Plan & setup → Check plan → Review plan detail in the frozen application and operated High → Low → Mid. All three presentations remain available; the completed run_id did not change. Optional refinement: name Low / Mid / High in the existing local button or its helper copy. Keep that action in Check plan/local editing. Do not add a permanent fifth destination or reopen the approved primary navigation. This is a minor discoverability opportunity, not an acceptance failure or a settled instruction to move controls.

## To record in decisions.md

- nothing. No phase gate or human approval is recorded.
