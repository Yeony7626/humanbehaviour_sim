# Main results / suggestions migration verification

Owner correction: match the approved Seagram mockup's icons, typography, colour scheme, plan rendering and comparison columns. The initial styling-only migration was rejected.

## Functional evidence

Independent test-agent results: 40 relevant UI tests and 1 browser render gate passed. Coverage: results-study 5; read-place 6; suggest-ui 3; p6-suggest 2; p6-whatif-tier2 3; p6-replay 1; review-round5 / floor-composite-render 20. An additional read-only probe passed 18 immutable-preview checks, including 13 plan-edit fixtures whose preview hashes equal the existing Test-this expansion.

After the shared drawing and compact replay correction, the independent tester reran typecheck, results-study, read-place, suggest-ui and replay: 15/15 plus the browser position gate passed. A locator cross-floor highlight defect was found by source inspection, fixed by filtering displayed levels, and confirmed resolved independently. The final SVG / hover changes also passed UI typecheck.

Browser checks: equal paired canvas widths at desktop and narrow sizes; both drawings nonblank; idle painting stable; no horizontal page overflow at 390 px. Selecting C updates the proposed drawing to C. Hovered selected option: white text on rgb(37,46,50). Three shared SVG arrows in the map / footer actions. Suggestion workspace closes with Escape, restores prior focus and body scrolling, and never applies an unrun option automatically.

Actual scene=three replay advanced 07:00:30 to 07:01:51; density legend showed 0 to >=0.01 mean people/m2. The compact Play button is rgb(37,46,50). This is real fixture evidence, not Seagram replay validation. The Seagram recorded day also completed once during review; later source refresh restarted it. Its warmup state remains labelled; the cached five-day finding remains available.

## Visual review

Fresh full review identified eight fidelity fixes. The first verdict marked seven resolved and controls partial, and identified a selected-hover contrast regression. A second correction replaced remaining visible map/footer text arrows with shared SVGs and fixed the selected hover/focus/active treatment. Final reviewer disposition: ship for the scored fixes; not whole-surface or owner approval.

Approved reference: seagram-circulation/desktop.png. Current captures: main-results-match-* and main-suggestions-match-* in this directory. Scoped reproduction state, spec, capture report and reference/implementation comparison live in main-results-match/.

## Boundaries

No simulation-core, spec, decisions or phase-gate files were changed for this work. Previews use actual existing edit expansion and validation without mutating the saved plan. Proposed heatmaps, replay and performance numbers are never fabricated. Missing whole-floor metrics are unavailable. Phase 6 and the owner's visual gate remain open. No deployment or commit was made.

Final production build: passed (521 modules, 2.90 s bundler time). One intervening build process exited with native Windows status 3221225725 during transform without a diagnostic; an immediate rerun of unchanged source passed. Existing chunk-size and native-config-loader warnings remain. No code was changed to suppress them.

Final Seagram handoff check: the actual recorded day finished. Average-crowding heatmap and replay were enabled; a seek reached10:00:00, then playback advanced to10:01:00 and paused. The scene remains arch540-a, seed1. Evidence capture: main-results-match-seagram-ready.png. This verifies live controls and data wiring, not model accuracy or a simulated proposal.
