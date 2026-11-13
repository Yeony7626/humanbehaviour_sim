# Persona and accessibility implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Read the approved design first.

**Goal:** Make actual recorded people visually distinct, expose supported step-free scenario needs, and make the replay usable with keyboard and reduced motion.

**Architecture:** Preserve the existing React/Canvas/Three presentation and simulation contracts. Pure deterministic appearance traits feed all three character renderers. The existing generated role-profile mobility field flows through the same applied-config, cache, URL and evidence path as attendance; the recorded-person reader supplies truthful route badges.

**Tech stack:** Existing TypeScript, React, Canvas, Three, Vitest and Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-11-persona-accessibility-design.md` (owner approved 2026-11-12). Integrates with `2026-11-11-office-day-duration-design.md` and preserves the approved navigation direction.

## Constraints

- Phase 6 only; no gate, fixture, decisions or unrelated changes. No commits in this integration session.
- Preserve all existing working-tree edits. Explicit file ownership and no simultaneous edits to leased files.
- No invented people, journeys, wheelchair identities, slow-walker mixtures, physical accessibility compliance or performance outcomes.
- Source settings remain default. Custom step-free share is an explicit applied scenario assumption, with stated coverage and existing door-flow effect.
- Appearance consumes no simulation random streams. All drawings represent the same selected actor consistently.
- Low/Mid/High remain local plan presentations. Do not promote them to a new global navigation item.

## Review focus

- Zero/one recorded person and empty filters must not create sample characters.
- Imported or explicitly scripted populations must retain their supplied settings and truthful route scope.
- Changing scenario, rerunning and reloading must not reuse another run's people or kept evidence.
- Keyboard focus must survive selection, returning, filtering and disappearing controls at 390px and desktop.
- Reduced motion must cover every character surface while retaining deliberate replay; unavailable eye-level rendering keeps the text/plan usable.

## Task 1: Distinct consistent character rendering

Files: `landing/pixelPeople.ts`, `persona/PixelPerson.tsx`, `persona/PersonaPlan.tsx`, `persona/PersonaEye.tsx`; optional new adjacent appearance helper and non-gate appearance tests. Own no PersonaDay/data/settings/CSS files.

Interface: retain existing draw signatures; expose a pure `appearanceFor(id)` or equivalent for tests and shared traits. Separate stable independent hair, skin, clothing, silhouette and accessory choices; drawings share the same traits. Do not label traits as simulated physiology.

- [x] Add meaningful regressions for deterministic traits, independent combinations and cross-render identity; no random-stream or core input mutation.
- [x] Implement the approved visual variety within existing pixel style and canvas bounds.
- [x] Apply reduced-motion preference consistently to portrait, plan and eye-level decorative limb motion; clean up listeners/timers.
- [x] Verify narrow/desktop renderings and no clipping or invalid dimensions; run focused tests and typecheck. Actual desktop/mobile and reduced-motion evidence includes sixteen successful floor transitions, shared character identity and the actual crowded eye-level view.

## Task 2: Actual-person chooser, mobility settings and accessible replay

Files: `persona/data.ts`, `persona/PersonaDay.tsx`, `persona/persona.css`, `quiet/stories.ts`, `workspace/settings.ts`, `workspace/SetupWorkspace.tsx`, `workspace/scenarioReceipt.ts`, `App.tsx`, relevant non-gate tests. Begin only after the office-day UI worker releases or continues the lease.

Interfaces: extend WorkspaceSettings with optional step-free share; read/write applied URL value only when Run applies it. Preserve complete resolved role profiles, set existing impaired_always_lift for explicit step-free override, and keep default/source configuration unchanged. Roster retains configured route flags; each selected story remains an actual recorded actor. Up to eight distinct candidates, searchable/filterable complete list, no synthetic fill.

- [x] Add regressions for default/source preservation, full-profile copying, scripted/population exclusions, invalid share, draft versus applied values, URL/report/reload and combined office-day configuration.
- [x] Implement optional step-free share in People & day with coverage and existing ≥5% door-flow assumption disclosed. Disable inappropriate overrides of explicitly scripted populations.
- [x] Add truthful route badges and recorded sample counts; expand real candidates and complete-list search/filters, including zero/one/empty cases.
- [x] Preserve chooser state only within the exact study; implement selection/return/filter focus, clock-valued slider text, deliberate playback and accessible status messaging.
- [x] Run focused UI/roster/replay/settings/report tests and typecheck, accommodating Task 1's shared renderer. Builder: 73 focused tests passed; live independent acceptance remains below.

## Task 3: Combined independent acceptance

- [x] Finish and independently verify bounded office occupants **and reception staff**, actual lunch records and clock-window handling. Keep absence compatibility and existing gate fixtures unchanged. Independent focused core check: 40/40, no retry, typecheck passed; live main-tool acceptance remains in the final review below.
- [x] Run relevant core regressions, UI regressions, typechecks and production build in a separate read-only test session. Independent combined UI: 150/150 in 24 files, typecheck and production build passed. Unchanged core: 40/40 and typecheck passed. See `docs/design/navigation-integration-review/VERIFICATION-2026-11-12.md`; these are bounded checks, not a full gate.
- [x] Freeze the combined source and extend the integrated acceptance plan additively for characters, route settings, workday and detail-level retention. Keep original score dimensions and caps. Combined source frozen after Task 2; TEST-PLAN.md v3 adds T14–T17.
- [x] Architect and picky UX reviewers independently operate the actual app, inspect recordings and downloads, and report evidence and deductions. Cover desktop/mobile and normal/reduced motion. Final reports explicitly separate fresh execution from unchanged-source carryforward.
- [x] Fix material defects, rerun affected checks, and repeat until both scores are strictly above 9/10. Final build `8d10214a5d5c`: architect **9.2/10**, picky UX **9.3/10**, neither capped. Reports: `docs/design/navigation-integration-review/architect/round-4.md` and `ux/final-review.md`. Material findings were independently retested; no inherited prototype score or human Phase 6 approval.

The owner approved the scoped feature; no further design approval is needed for routine implementation choices within it. Wider mobility physics remains outside this version.
