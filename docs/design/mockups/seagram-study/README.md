# Seagram design study

A disposable interactive comparison and A3 review sheet for closing the two café-side washroom connections. This is a design mockup, not a production UI change or a simulation result. The owner still judges its usefulness and visual acceptance.

## Reopen

From the repository root, with dependencies installed:

```powershell
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 8767 --strictPort
```

- Interactive study: http://127.0.0.1:8767/docs/design/mockups/seagram-study/
- Review sheet: http://127.0.0.1:8767/docs/design/mockups/seagram-study/review.html
- Exported PDF: [seagram-design-study.pdf](../../../../output/pdf/seagram-design-study.pdf), verified as one A3 landscape page during the parent session.

Use the local server: both pages fetch JSON and are not intended for direct `file:` opening. The review sheet's **Print / save PDF** button invokes browser printing; its stylesheet sets A3 landscape and 12mm margins.

## Files and provenance

`index.html` and `review.html` share `study.css` and `study.js`. `geometry.json` carries the existing Seagram mock export from [seagram-a.js](../seagram-a.js), associated with the ARCH540 private-office option A fixture. `demo.json` contains synthetic routes, journeys and heat counts produced by `generate-demo.mjs`.

Regenerate the illustrative data from the repository root:

```powershell
node docs/design/mockups/seagram-study/generate-demo.mjs
```

This rewrites `demo.json` and checks route-segment clearance against walls, furniture and the proposed closures. It does not regenerate `geometry.json` or run sim-core. Closure IDs are exactly `L02-d-wc-women-s` and `L02-d-wc-men-n`; the vestibule doors remain available.

There are no raster production assets. Plans, markers and icons are SVG; screenshots are generated captures, not source artwork. The font is the repository's local Manrope file.

## Evidence contract

The clip contains 32 scripted journeys over 180 seconds with matching origins, destinations, starts and speeds in both alternatives. The generator routes around geometry on a local grid; it does not model crowd response, queues or behavioural adaptation. Heat counts journeys visiting 1 m² cells across the complete clip, using identical 1–4, 5–8 and 9+ bands on both plans. Scrubbing changes people positions, not heat totals.

The archived 217 daily crossings annotation comes from [notes-data.js](../notes-data.js) and is linked through the historical findings. It is not a measurement of this demo. Neither the proposal nor its longer circulation paths establish a validated improvement, code compliance or capacity result. The next architectural decision requires production simulation and review.

## Controls and validation

Manual/smoke validation in the parent session covered heat, edits and route toggles; study/whole-floor focus; play/pause; timeline scrubbing; speed and reset; finding selection; mobile evidence visibility; and print replay legibility. This documentation pass sampled the corresponding source handlers and styles, without rerunning those UI checks.

Findings select scripted moments at 38, 78 and 108 seconds. Replay speeds cycle 1×, 2× and 4×. Reset pauses at zero. Both plans share focus, time and layers. Review-sheet frames enlarge people and fade heat for legibility, with an explanatory caption.

The finish-review disposition is **ship** after the scored corrections for visible mobile evidence and legible replay frames. This is not owner visual acceptance, a project phase gate or validation of simulated performance. Tests are manual/smoke for this disposable mockup.

## Documentation boundary

[DESIGN.md](DESIGN.md) records the actual local palette, typography, components and responsive/print rules, informed by [the direction contract](../../seagram-study-direction.md) and [PRODUCT.md](../../../../PRODUCT.md). It inherits the existing architectural world. No root design system, global sidecar, application code or phase decision is changed.
