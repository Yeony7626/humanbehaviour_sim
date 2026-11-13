# Approved navigation walkthrough integration

Owner: Yeony, 2026-11-11: “okay, i think this update is good for now. integrate on the main tool.”

Implement the approved `docs/design/mockups/navigation-walkthrough` direction in the existing Phase 6 UI, preserving live analysis and prior workspace changes. Use subagent-driven development for bounded tasks and an independent read-only tester. No commits, core changes, gate edits or phase advancement.

## Tasks

- [x] Entry and setup: unified source choice, clear check-plan and people/day steps, actual import paths preserved.
- [x] Main shell: four persistent destinations (Plan & setup, Results, Maps & replay, Try a change), one Review sheet & export action; detail stages local to editing. Preserve browser history and in-progress sessions.
- [x] Results and changes: live results with readable units/context; suggested adjustments first, exact preview and actual matched comparison, secondary manual editing. Retained decision/report must not confuse selected room or untested draft with evidence.
- [x] Verification: typecheck/build, relevant UI and gate tests, real-browser desktop/mobile entry/setup/results/maps/change/report and navigation tests; independent read-only review. Correct material issues before handoff.

## Rulings

- The walkthrough is a design reference, not a production data source. Archived Seagram tables and mock-only setup restrictions are excluded.
- Existing dirty working-tree changes are the integration baseline and must be preserved. Work in this workspace; do not create a clean checkout that loses them.
- Prototype review scores apply only to that prototype; no inherited production score or human legibility approval.
- Use the existing validated suggestion/edit engine; do not invent universal table-removal recommendations.
- Live maps remain available, including specialist detailed maps and recorded replay.

## Verification record

- Independent test-agent: final eight-file regression suite 48/48, UI typecheck and real Chrome walkthrough pass. Earlier bounded checks: places/comparison/settings tests, existing import gate, replay seek gate, Chrome rendered-position gate, and core determinism/forbidden-API tests pass; gate files unchanged.
- Production build passes. Existing Vite native-config compatibility and large-chunk advisories remain.
- Browser regression: `docs/design/mockups/navigation-walkthrough/verify-integration.mjs`; evidence under `output/navigation-integration/`. Four destinations, Back/Forward, map floor/room/layer, draft settings through source cancellation, kept-original report, four mobile overflow checks and unified entry passed independently.
- Browser review found a Back/Forward listener race; listener now remains registered and invokes the latest callback. No worker/session remount on internal navigation or source cancellation.
- Matching record identity is required before showing result overlays. The old presentation test's incomplete mock was corrected and a stale-seed rejection added. No phase-gate test changed.
- A report note and display preferences persist within a session. New sessions start a fresh review. Comparison keyboard focus moves to a stable labelled region while its start button disappears.
- Existing main-tool maps are live; no archived walkthrough metrics or mock maps were copied into product code.
- The final prototype scores do not transfer to this integration. Owner visual legibility review remains open; no Phase 6 gate or later phase is recorded here.
- Additional real ARCH540 one-day browser run completed and presented validated screen/walkway suggestions. The optional full comparison browser script initially inspected before React had rendered those controls and stopped; its locator wait was corrected, but a complete browser test → keep-tested-option → download cycle is **not claimed**. Actual-run comparison/retention and report-download behavior are covered by the independent regression suite; the complete browser walkthrough verifies kept-original report behavior.
