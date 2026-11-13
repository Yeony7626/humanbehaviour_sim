# Assessment B — detector and browser evidence

Evidence-only independent assessment, 2026-11-11. No design score. Target: `packages/ui/src/app/App.tsx`, `packages/ui/src/app/workspace`, and `packages/ui/src/app/diagnosis`; live URL `http://127.0.0.1:5175`. No architect/UX review findings were read. This report is held for parent synthesis after Assessment A completes.

## Deterministic scan

Executed the actual bundled Windows entry point:

```text
C:/Users/yeoni/.agents/skills/impeccable/scripts/impeccable.cmd detect --json packages/ui/src/app/App.tsx packages/ui/src/app/workspace packages/ui/src/app/diagnosis
```

Twelve directly scoped markup files, plus their discovered CSS. Raw complete JSON: `cli.json`; count/file summary: `cli-summary.json`. The command returned exit **0** while emitting **243 findings**; therefore exit 0 must not be described as a clean scan for this run.

| Rule | Count | Severity |
|---|---:|---|
| design-system-font-size | 145 | advisory |
| design-system-color | 88 | advisory |
| design-system-radius | 9 | advisory |
| side-tab | 1 | warning |

| Finding file, under packages/ui/src/app | Count |
|---|---:|
| workspace/detail-workspace.css | 18 |
| workspace/maps-workspace.css | 35 |
| workspace/navigation.css | 3 |
| workspace/plan-intake-review.css | 10 |
| workspace/review-sheet.css | 40 |
| workspace/suggested-changes.css | 21 |
| workspace/workspace.css | 27 |
| diagnosis/diagnosis.css | 31 |
| diagnosis/results-study.css | 58 |

Representative locations: `workspace/detail-workspace.css:1` (13px), `workspace/maps-workspace.css:3` (#d8e7e5), `workspace/review-sheet.css:2` (3px rust left border), `diagnosis/results-study.css:310` (10px), `diagnosis/results-study.css:323` (21px). The raw JSON preserves every location and snippet.

Interpretation: 242 findings concern divergence from recorded design tokens; they do not independently establish poor legibility or an accessibility failure. Both `packages/ui/DESIGN.md` and the narrower `packages/ui/src/app/diagnosis/DESIGN.md` exist, with different documented type scales and colors. Preserve that scope when reconciling the advisories. No individual token finding was proven false during this assessment.

The sole `side-tab` warning describes `.review-retained-decision`, not a repeated generic card motif. A retained-decision callout has a functional emphasis purpose. Treat the detector's broad “AI-generated UI” interpretation as a contextual false positive, not evidence of a user-facing defect; the literal border observation is accurate.

## Browser evidence

Native Playwright MCP successfully created a fresh isolated `navigation-detector` tab. The path was landing → **Try the example** → Plan & setup → Results → Maps & replay. Used desktop 1440×1000 and narrow 390×844. The example launched the normal five-day ARCH540 Seagram simulation; this assessment captured geometry/progress states while the recording was still running. No completion or comparison result was fabricated, and no application stores were injected.

Artifacts:

- `setup-desktop.png`, `setup-mobile.png`, `setup-desktop.yml`, `setup-mobile-dom.json`.
- `results-desktop.png`, `results-mobile.png`, `results-desktop.yml`.
- `maps-desktop.png`, `maps-mobile.png`, `maps-mobile.yml`, `maps-mobile-dom.json`.
- `browser-console.log`, `source-hashes.json`.

Observed accessibility evidence:

- Workspace skip link exists. Maps' active navigation control has `aria-current="page"`; inactive controls do not. Navigation moved focus to `div#workspace-content[tabindex="-1"]`. Pointer-triggered focus had no outline; source explicitly provides `:focus-visible` styling in `workspace/navigation.css:19`, so the pointer observation is not evidence of a keyboard-focus defect.
- Maps' inspected visible controls had **zero unnamed buttons** and **zero controls shorter than 24 CSS pixels**. This is a bounded DOM check, not a complete accessible-name or target-size conformance audit.
- Progress appeared in a status region; Results' waiting heatmap/replay controls were disabled and accompanied by explanatory copy. Maps marked quantities as awaiting recording rather than displaying zero measurements.
- **Semantic gap:** Maps exposes a named region and h1, but its saved accessibility tree has no `main` landmark. Setup and Results have `main`. The outer content wrapper at `App.tsx:937` is a plain div. A screen-reader user's main-landmark shortcut is therefore inconsistent across these surfaces. The skip link remains an alternative. Recommend a consistently exposed main landmark without nesting existing mains.
- **Copy inconsistency:** Maps simultaneously displayed “Recording the day · 50%” and “Run this plan to add recorded movement and replay,” while the action read “Simulation in progress” and was disabled. Recommend changing the pending-state instruction to waiting language. This is recorded in `maps-mobile.yml`; it is not a claim that recording failed.

Observed responsive evidence:

- Setup and Maps narrow layouts had document `clientWidth=375`, `scrollWidth=375` at a 390px viewport (15px browser scrollbar). No page-wide horizontal overflow was measured in those states.
- Setup's room table remains 580px wide inside a 359px `.workspace-table` with `overflow-x:auto`; its containing section is 375px wide. This is internal scrolling, not clipped page overflow. Keyboard scrolling of this region was not tested.
- Maps narrow screenshot shows wrapped title and question controls, room/floor selectors, extent controls, and progress fitting the viewport. Setup narrow screenshot shows the review guidance and next action promoted above the drawing. These are layout observations, not evidence that the full narrow comparison/keep/report flow passes.
- Results desktop screenshot shows a legible progress/geometry-only distinction, disabled replay explanation, and full-floor geometry. No claim is made about completed heatmap readability or metric accuracy from this pending state.

Console: one favicon 404 plus React DevTools informational output; no application exception observed. Full keyboard chain, reduced motion, completed comparison, retained decision/report/download, and 200% browser zoom were outside this detector assessment and are **not tested**, not passed.

## Overlay attempt and limits

Mutable injection preflight succeeded: document title changed to `[Human] behavior-sim detector review`; an appended inline script set `window.__impeccablePreflight=true`. This only proves preflight, not detector execution.

Two actual `impeccable live-server --background` attempts, first ordinary and then with local-process permission, both returned “Timed out waiting for live server to start.” No connection port was supplied. `live-server stop --keep-inject` then returned “No running live server found.” No source HTML injection was performed. Consequently `detect.js` was not loaded, no browser detector console findings exist, and no reliable user-visible overlay is available. Native screenshots, accessibility trees, DOM measurements, and the CLI JSON are the fallback signals.

Two automation locator misses were corrected or abandoned without attributing them to the product: an invented “Set up the day” heading did not exist (actual heading was “Plan & setup”), and an exact Maps button name stopped matching at desktop because its accessible name also included descriptive text. A prefix locator successfully opened Maps.

## Run accounting

- Target slug: `packages-ui-src-app-app-tsx` (helper output).
- Ignore list: `.impeccable/critique/ignore.md` absent.
- Assessment independence: maintained; no score supplied and no peer output consulted.
- CLI: completed once, raw output retained in full.
- Browser: fresh isolated tab; native captures inspected. No separate browser presentation/visibility API was used or verified; do not claim an owner-visible overlay.
- Overlay: preflight succeeded; helper startup failed twice; detector script not injected.
- Live helper cleanup: stop reported no running helper. Existing application server left intact.
- Browser cleanup: isolated review tab closed; only the pre-existing blank tab remained.
- Temp cleanup: no temporary report body created; retained files are intentional evidence. The native browser provider also generated its own routine `.playwright-mcp` logs.
- Source boundary: no product, test, spec, or decisions edits. Explicit evidence writes confined to this detector folder.
- Questions skipped: Assessment B evidence task; parent owns synthesis and user follow-up.

## To record in decisions.md

Nothing. No product assumption or phase decision was changed.
