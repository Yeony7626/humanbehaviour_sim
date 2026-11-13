# Product

<!-- impeccable:product-schema 1 -->

This is a non-normative design context record. `docs/spec.md` and the owner decisions remain authoritative.

## Platform

web

## Users

Yeony, an architectural designer using office, residential and mixed-use plans to inform design decisions.

## Product Purpose

Connect programme, movement, dwell and interactions to architectural decisions. The owner approved exploring support for programme diagrams, unfurnished plans and developed furnished plans on 2026-11-06. Implementation scope remains subject to the project specification and phase gates.

## Operating Context

The owner wants both an interactive result screen and a drawing-led review sheet. Drawings of possible design moves and their consequences lead; heatmaps and simulation replay supply connected visual evidence.

On 2026-11-06, Yeony approved the Seagram circulation study's graphics and suggestion format, then explicitly asked to carry its UX design style forward: "carry the ux design style too. this is much better". Use `docs/design/mockups/seagram-circulation/` as the reference for subsequent results experiences, alongside the inherited visual tokens in `docs/design/mockups/seagram-study/DESIGN.md`. Preserve the white drawing fields, restrained color, fine rules and clear typography; equally preserve the drawing-first hierarchy, adjacent plain-language findings, matched option comparisons, linked heatmaps/replay, simple controls and visible trade-offs. Adapt this approach to early, middle and developed design stages without assuming the same evidence is available at each stage. This records a presentation preference; production implementation remains subject to the current phase and specification.

## Capabilities and Constraints

The existing application uses TypeScript, React and a deterministic simulation core. Current work is Phase 6. The Seagram deliverables are separate development studies, not production-app changes. Proposed changes must be distinguished from changes tested by the simulation.

## Evidence on Hand

Seagram geometry: `fixtures/plans/arch540-a-private-offices.json` and its existing mockup export `docs/design/mockups/seagram-a.js`. Archived result annotations: `docs/design/mockups/notes-data.js`. The original `seagram-study` mockup uses explicitly illustrative animation. The subsequent `seagram-circulation` study uses 15 actual runs of a frozen production engine: three layouts and five matched seeds. Its evidence, definitions, uncertainty and gridlock limitation are archived in `docs/design/studies/seagram-circulation/`. Actual simulation output must still be distinguished from field-validated performance.

## Product Principles

- Make the spatial change and its consequences legible on the plan.
- Keep the drawing, finding and simulation evidence connected.
- Compare alternatives with matching viewpoints, legends and demand assumptions.
- State evidence limitations and leave selection to the architect.
