# Independent targeted polish test — 2026-11-12

**Scoped polish: PASS.** Six requested suites passed **54/54 tests**. Typecheck and production build passed. The one batched live inspection passed all four viewport/motion combinations. No correction round was needed. No new UX score or whole-application review was performed.

Separate from the polish, the batch also included an additional W14 reading-report suite by filename match: **0/3 passed**. Overall command result was therefore **54 passed, 3 failed, six passing files and one failing file**. This is not a full-suite or phase-gate pass.

## Live inspection

Real office-morning, seed 1, Wednesday 100% attendance, 20% step-free: actual build **9e70ce2+dirty-422bf5efa5e8**, run app-office-morning-1794536463939. Real pinch, seed 1, was used for Results. No app state or completed evidence was fabricated. Cases: 1440×1000 and 390×844, each with normal and reduced motion.

| Check | Result | Evidence |
|---|---|---|
| Selected heading → Play | PASS in all four | Selection focuses H1; exactly one Tab reaches Play their day. persona-four-cells.json |
| Return to controls | PASS in all four | From the timeline, Tab/Enter on Back to playback controls focuses Play with a visible 2 px outline. Replay time stays 5581 after 350 ms; playback is not started. |
| End/Home | PASS in all four | Actual replay.time and frame time reach 10800 and 5581; INPUT focus remains. |
| Placement/occlusion | PASS in all four | Controls are static, before the views in DOM and geometry, with a 24 px gap. Focused Play passes the element-at-point occlusion check. No horizontal page overflow. |
| Collapsed explanation | PASS in all four | Class, count basis and sensitivity remain visible; long driver text is hidden. |
| Keyboard disclosure | PASS in all four | Native Assumptions & sources summary opens with Tab/Enter and visible focus. Three held-finding drivers and four queue drivers appear once, including sources and actual supplied-schedule scope. |
| Finding change | PASS in all four | Changing held-hold to queue-d-pinch refreshes the explanation to include actual door flow 2.25, leaf 2.2 and ceiling 3.1. No legacy office lunch recipe appears. results-four-cells.json |
| Navigation/detail | PASS | Four Workspace destinations remain. Plan & setup → Check plan → Review plan detail: Low / Mid / High opens the existing local editor. Low/Mid/High routes work and preserve run app-pinch-1794536537162; no simulation-fidelity claim. local-navigation.json |

Screenshots: persona-desktop-normal.png, persona-desktop-reduced.png, persona-mobile-normal.png, persona-mobile-reduced.png; corresponding results-*.png; local-detail-mobile.png. Full-page captures can reflect the current scroll position of fixed global chrome; the playback controls themselves are verified static and unobscured.

## Independent automated checks

One test invocation, maxWorkers=1:

- persona-ui.test.tsx
- persona-replay-order.test.ts
- results-study.test.tsx
- navigation-setup.test.tsx
- workspace-detail.test.tsx
- workspace-report.test.tsx

These six requested files passed all **54 tests**. The additionally included p6-reading-report.test.ts failed its three cases listed below. No rerun or test alteration concealed those failures.

- npm run typecheck -w packages/ui: **PASS**, exit 0.
- npm run build -w packages/ui: **PASS**, exit 0, 561 modules transformed. Existing Vite native-config extension and chunk-size warnings were emitted; no build error.

## Separate unchanged W14 gate failures

| Case | Expected | Actual |
|---|---|---|
| reading3d.voids_from_slabs | g2-shop@lv-l2 is not open to below | true instead of false, test line 55 |
| reading3d.report_every_element | readingHeader is a function | undefined, test line 61 |
| reading3d.fallback_when_absent | readingHeader is a function | undefined, test line 102 |

The gate file and native-3d/native-3d-v7 fixtures have an empty git diff against HEAD. Native review.ts, residentialContext.ts and contextRegistry.ts match the pre-polish source manifest. readingReport.ts is absent both before and after this polish. All sim-core source hashes also match the pre-polish manifest. These failures are outside the authorized polish and were preserved without implementation, fixture, test or gate edits. The coordinator confirmed that unresolved W14 work is already recorded in docs/04-decisions.md.

## Source stability

ux-manifest.json and source-audit.json record hashes. Only these UI source files differ from the pre-polish review manifest: DiagnosisPage.tsx, results-study.css, persona.css, PersonaDay.tsx and SetupWorkspace.tsx. No source drift occurred during this independent inspection. Evidence writes stayed in this directory; the retained independent browser driver was used for control. Browser parked afterward.

## To record in decisions.md

- nothing. No human gate approval or new score recorded.
