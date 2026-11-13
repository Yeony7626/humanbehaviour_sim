# Usability polish — approved navigation preserved

Owner request: shorten explanations, make playback controls easier to reach, and clarify Low/Mid/High without changing the approved navigation.

## Changes

- Replay controls precede the recorded views and event list in both DOM and visual order. Play/Pause is the first control after the selected person's heading. A local “Back to playback controls” button focuses it without starting playback or seeking. Existing playback/seek guards remain intact.
- Controls use normal document flow, avoiding the former sticky footer overlay. Desktop and narrow layouts retain the existing palette, type and responsive wrapping.
- Results retain measurements, counting basis, confidence class and sensitivity status in the initial view. “Assumptions & sources” is a native keyboard-operable disclosure containing each complete applied driver/source once, plus any artefact and confidence note. No parameter, measurement or export provenance changes.
- Person chooser and plan-check explanations are shorter without changing their factual scope.
- The existing Check plan action is labelled “Review plan detail: Low / Mid / High.” Adjacent text names programme diagram, unfurnished and furnished views and clarifies that simulation inputs stay the same. The four main destinations, route and local placement are unchanged.

## Verification

Builder: 21/21 focused tests and UI typecheck passed. A behavioral regression checks playback precedes the views and that returning focus causes neither playback nor a seek.

Independent verification: **54/54 requested tests**, UI typecheck and production build passed. Actual desktop/mobile × normal/reduced-motion checks passed with no correction round: one Tab from the selected heading reaches Play; returning to controls does not advance time; actual End/Home seeks retain focus; disclosures preserve each applied source; all four main destinations and the local Low/Mid/High route retain their run context. See [independent report](ux-test-report.md) and adjacent screenshots.

An additionally selected W14 building-import suite reported three unrelated failures (open-to-below classification and two missing readingHeader cases). Its source is unchanged from before this polish; gate files and fixtures are unchanged. These failures are recorded, not treated as a full-suite pass or expanded into this task.

Follow-up, 2026-11-12: the owner subsequently requested those import fixes. They are resolved in the [building-import follow-up](../import-fixes-2026-11-12/IMPLEMENTATION.md), which records the separate verification and preserves this original failure history. The follow-up's explicit six-file usability collection contains 48 tests; the earlier 54-test tally above is historical and is not reused as the current collection count.

This is a bounded polish pass, not a fresh whole-product score or a Phase 6 human approval. Existing gate files, fixtures and decisions.md remain unchanged.

## To record in decisions.md

Nothing. No new product or simulation assumption.
