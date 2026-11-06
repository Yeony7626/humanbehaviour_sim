# Navigation: Three Places Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the seven studio tabs, the setup row, the plan's layer chips and the scattered panels with three places (What the plan does · Maps · Try a change) plus one Plan & setup menu.

**Architecture:**
- A pure module `places.ts` owns three things: the place/map vocabulary, URL parsing (with the old `?panel=` values as aliases), and the finding→map table.
- `App.tsx` keeps its existing `view` / `tab` state and drives it from a place + map. That way every existing view body (QuietPlan, DiagnosisPage, Flow, Gaze, Replay, WhatIf, AbView) is reused, not rewritten.
- Three small new components carry the new surfaces: `SetupMenu`, `MapsGallery`, `ChangeChooser`.

**Tech Stack:** React 19, TypeScript, Vite, vitest (node environment; components are tested with `react-dom/server` `renderToStaticMarkup`, as `test/empty-population.test.ts` does), Playwright for `.pw.ts`.

**Spec:** `docs/superpowers/specs/2026-11-03-navigation-design.md`. Read it first. The owner decided its builder-check answers 1, 3 and 5.

## Global Constraints

- Only `packages/ui` changes. Never edit gate files `packages/ui/test/p[0-9]*` or `packages/sim-core/**`. At the end, `git diff 0cafe6f -- packages/ui/test/p[0-9]* packages/sim-core` must be empty.
- `main.tsx` routing for `?panel=import`, `?panel=connect`, `?test=1` and `?debug=1` is unchanged (gate `p6-render.pw.ts` uses `?test=1`).
- The label and behaviour of **"Test this →"** on a template move are unchanged (spec §13 `diagnosis.move_templates_and_variant_cards`).
- Tab labels, verbatim: `What the plan does`, `Maps`, `Try a change`. Menu button: `Plan & setup`.
- Map card titles, verbatim:
  - `Where do people walk?`
  - `Which doors carry the most people?`
  - `Where do people stay?`
  - `Where is it crowded at the busiest hour?`
  - `What can people see, and who sees them?`
  - `Follow one person's day`
  - `Watch the day play`
- Model notes summary, verbatim: `Model notes, not about your design (n)`.
- Quiet palette: reuse `app.css` tokens and classes (`chip`, `link`, `seg`, `ghost`). No new colours.
- Node 24. Commands, run from `packages/ui` in the worktree:
  - `npx vitest run <file>`
  - `npm test`
  - `npm run typecheck`
  - `npm run test:render`

## Review Focus

1. An old bookmark (`?panel=flow`, `gaze`, `replay`, `ab`, `whatif`, `diagnosis`, `1`) must land in the matching place, never on a blank page. Covered by the `parsePlace` alias table in Task 1.
2. A plan with no partner: the "Compare with option B" card is absent, and `?panel=ab` falls back to Try a change / move. Covered in Tasks 1 and 6.
3. Before the simulation finishes: the three tabs render, Maps cards that need results show "available when the day is simulated" rather than opening an empty view, and the findings column shows its existing empty/loading state. Covered in Task 5.
4. Public-study plans: What the plan does shows `PublicStudyEvidence` in the right column. Covered in Task 4.
5. A finding whose kind has no map: no "See it on the map" link is rendered. Covered in Tasks 1 and 4.

---

### Task 1: `places.ts`: vocabulary, URL aliases, finding→map table

**Files:**
- Create: `src/app/places.ts`
- Test: `test/places.test.ts`

**Interfaces (produces):**
```ts
export type Place = 'read' | 'maps' | 'change';
export type MapId = 'walk' | 'doors' | 'stay' | 'crowded' | 'see' | 'day' | 'play';
export type ChangeMode = 'move' | 'compare' | 'draw';
export interface Where { place: Place; map: MapId | null; change: ChangeMode }
export interface MapCard { id: MapId; title: string; line: string; needs: 'run' | 'gaze' | 'none' }
export const MAP_CARDS: readonly MapCard[];            // order and titles = Global Constraints
export function parsePlace(search: string, hasPartner: boolean): Where;
export function placeQuery(w: Where): { panel: Place; map?: MapId; change?: ChangeMode };
export function mapForProblem(kind: string): MapId | null;
/** The existing App view a map opens. */
export function mapView(id: MapId): { view: 'flow' | 'gaze' | 'replay' | 'plan'; field?: 'los'; layer?: 'stay'; story?: true; peak?: true; callouts?: true };
```

- [ ] **Step 1: Write the failing test** `test/places.test.ts`:
  - `parsePlace` aliases. Each case is `(search, hasPartner) → {place, map, change}`:

    | search | hasPartner | → place | map | change |
    |---|---|---|---|---|
    | `''` | false | read | null | move |
    | `?panel=plan` | false | read | | |
    | `?panel=diagnosis` | false | read | | |
    | `?panel=1` | false | read | | |
    | `?panel=read` | false | read | | |
    | `?panel=flow` | false | maps | walk | |
    | `?panel=gaze` | false | maps | see | |
    | `?panel=replay` | false | maps | play | |
    | `?panel=maps` | false | maps | null | |
    | `?panel=maps&map=doors` | false | maps | doors | |
    | `?panel=maps&map=bogus` | false | maps | null | |
    | `?panel=whatif` | false | change | | move |
    | `?panel=ab` | true | change | | compare |
    | `?panel=ab` | false | change | | move |
    | `?panel=change&change=draw` | true | change | | draw |
    | `?panel=nonsense` | false | read | | |
  - `placeQuery(parsePlace(x))` round-trips for `read`, `maps/doors` and `change/compare`.
  - `MAP_CARDS.map(c => c.title)` equals the seven titles in Global Constraints, in order.
  - `mapForProblem`:
    - `held`, `through-dwell`, `pinch`, `egress`, `core`, `far`, `amenity`, `encounter` → `'walk'`
    - `queue`, `vertical-wait`, `cafe`, `overfull` → `'crowded'`
    - `rooms` → `'stay'`
    - `exposed` → `'see'`
    - `'unknown-kind'` → `null`
  - `mapView`:
    - `('crowded')` → `{ view: 'replay', field: 'los', peak: true }`
    - `('stay')` → `{ view: 'plan', layer: 'stay' }`
    - `('day')` → `{ view: 'plan', story: true }`
    - `('doors')` → `{ view: 'flow', callouts: true }`
    - `('walk')` → `{ view: 'flow' }`
    - `('see')` → `{ view: 'gaze' }`
    - `('play')` → `{ view: 'replay' }`
- [ ] **Step 2:** Run `npx vitest run test/places.test.ts`. Expect FAIL: cannot find module.
- [ ] **Step 3: Implement `src/app/places.ts`.** Pure: no React, no `window`; `parsePlace` takes the search string. Write residential `ProblemKind`s into the same table, mapped to the nearest card (read `src/app/diagnosis/residential.ts` for its kinds).
- [ ] **Step 4:** Run `npx vitest run test/places.test.ts`. Expect PASS.
- [ ] **Step 5:** Commit: `UI: places vocabulary, ?panel aliases and finding→map table`.

### Task 2: `SetupMenu`: one menu for every setup action

**Files:**
- Create: `src/app/SetupMenu.tsx`
- Modify: `src/app/App.tsx`: the header `headtools` span (~:727), the `#exports` blocks (~:824-832, ~:930-944) and the library footer (~:995)
- Test: `test/setup-menu.test.ts`

**Interfaces:**
```ts
export interface SetupMenuProps {
  onOpenPlan?: () => void; onConnect?: () => void; connectLabel: string;   // 'Connect Rhino / Revit' | 'Sync model floor'
  onSettings: () => void;                       // opens #studio-settings (today's Run settings toggle)
  exports: React.ReactNode;                     // today's export buttons, moved as-is
  jobs: React.ReactNode;                        // <JobsPanel/>
  glossary: React.ReactNode;                    // <GlossaryButton/>
  library: React.ReactNode;                     // <LibraryPanel/> (today's footer)
  running: boolean;                             // shows a small "running" dot beside the button while jobs run
}
export function SetupMenu(p: SetupMenuProps): JSX.Element;
```

- [ ] **Step 1: Failing test.** `renderToStaticMarkup(createElement(SetupMenu, {...stubs, open: true}))`. If you prefer `defaultOpen` over `open` for the test, add that prop to the interface. The output contains these, in order:
  1. `Open your plan`
  2. `Connect Rhino / Revit`
  3. `Who is in the building`
  4. `Export`
  5. `Jobs`
  6. `Words used here`
  7. `Programme library`

  The button text is `Plan & setup`. With `running: true` the markup contains `data-testid="setup-running"`.
- [ ] **Step 2:** Run it and confirm it FAILs.
- [ ] **Step 3: Implement.** Use a `<details className="setup">` with a `<summary>` button (native disclosure, keyboard-accessible, no new dependency). In `App.tsx`:
  - replace the `headtools` span with `<SetupMenu>`;
  - move the two `#exports` blocks' contents into its `exports` slot and delete the blocks;
  - move `<LibraryPanel/>` out of the `library-footer`, keeping `data-testid="library-footer"` on its new wrapper.

  "Who is in the building" calls the existing `setSettingsOpen(true)`.
- [ ] **Step 4:** Run `npx vitest run test/setup-menu.test.ts && npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit: `UI: Plan & setup menu holds open, connect, settings, export, jobs, glossary, library`.

### Task 3: Three tabs in the top bar, driven by `Where`

**Files:**
- Modify: `src/app/App.tsx`: `view` / `tab` initial state (~:129, ~:144), `navigate` (~:560), `navTabs` (~:699-707) and the nav render (~:724)

**Interfaces:**
- **Consumes:** `parsePlace`, `placeQuery`, `mapView` (Task 1).
- **Produces:** inside App, `go(w: Partial<Where>)`. It does three things:
  1. sets `where`;
  2. derives `view` / `tab` / Replay field / QuietPlan layer from `mapView`, using the existing `goTab`, `setTab` and `setLegend` / field setters;
  3. writes `placeQuery(w)` to the URL with `history.replaceState`.

  `navigate(target)` stays as a thin adapter, because PixelGuide and LandingPage still call it with `GuideTarget | 'plan' | 'flow' | 'gaze' | 'whatif'`: it maps the target through the alias table and calls `go`.

- [ ] **Step 1:** Initialise `where` with `parsePlace(location.search, pair)`. If `pair` is not known at first render, re-run `parsePlace` once when it resolves. Derive the initial `view` / `tab` from it.
- [ ] **Step 2:** Replace `navTabs` with three tabs:
  - `What the plan does`, testid `tab-read`;
  - `Maps`, testid `tab-maps`;
  - `Try a change`, testid `tab-change`.

  Keep the existing badges (gaze %, A/B running) on `Maps` and `Try a change` respectively. Clicking a tab calls `go({ place })`: Maps opens the gallery (`map: null`), and Try a change opens its chooser.
- [ ] **Step 3:** Remove the `{!(tab==='review'&&view==='plan') && <div className="studio-context">…` condition's dependence on `view==='plan'`. Show the context strip on Maps and Try a change only.
- [ ] **Step 4:** Run `npm run typecheck && npm test`. Expect PASS. Ordinary tests that break are fixed in Task 7; gate tests must pass now.
- [ ] **Step 5:** Commit: `UI: three places replace the seven tabs; old ?panel links still land`.

### Task 4: What the plan does: quiet plan + one findings column

**Files:**
- Modify: `src/app/quiet/QuietPlan.tsx`. Add these props:
  - `layer?: 'off' | 'go' | 'stay' | 'eyes'` (controlled; default `'off'`);
  - `showLayers?: boolean` (default `true`);
  - `showCaveats?: boolean` (default `true`);
  - `onNote?: (room: string) => boolean` (return `true` when the note was handled).

  Add `openStory?: boolean` (when true, opens `+ person` on mount).
- Modify: `src/app/diagnosis/DiagnosisPage.tsx`. Add `compact?: boolean`. When it is on:
  - no `plan` drawing slot;
  - no self/other toggle;
  - no variant cards.

  Also add `mapLink?: (p: Problem) => React.ReactNode`, rendered under the selected problem's Move.
- Modify: `src/app/App.tsx`: the `view==='plan'` and `isDiag` bodies (~:769-835) merge into one read layout.
- Test: `test/read-place.test.ts`

- [ ] **Step 1: Failing test, rendered with `renderToStaticMarkup`:**
  - `DiagnosisPage` with `compact` and the props fixture already used in `test/empty-population.test.ts`:
    - the markup has no `Axonometric` and no `aria-label="Plan shown"`;
    - with `mapLink` returning `<a>See it on the map: Where do people walk? →</a>`, the markup contains that text;
    - `Test this →` is still present when the fixture has a template move.
  - A pure helper `noteToProblem(room: string, problems: Problem[]): string | null`, exported from `places.ts`:
    - returns the lowest-`rank` problem whose `rooms` contains `room`, else `null`;
    - test 2 problems sharing a room, plus a miss.
  - A pure helper `mergeModelNotes(quiet: [string, string][], findings: string[]): string[]`, in `places.ts`:
    - deduplicates on the first element / string, case-insensitively;
    - test an overlap.
- [ ] **Step 2:** Run it and confirm it FAILs.
- [ ] **Step 3: Implement.** When `where.place === 'read'` (and `tab === 'review'`), render a two-column `main.run.read`:
  - **Left:** `<QuietPlan showLayers={false} showCaveats={false} onNote={(room) => { const id = noteToProblem(room, problems); if (id) { setDiagSel(id); return true; } return false; }} … />`. When `onNote` returns `false`, QuietPlan opens its room card as today.
  - **Right:**
    - for a public-study plan, `PublicStudyEvidence`, whose two buttons call `go({ place: 'maps', map: 'play' | 'walk' })`;
    - otherwise `TierStrip` + `<DiagnosisPage compact sides={{ self: diagData.self }} … mapLink={(p) => { const m = mapForProblem(p.kind); return m && <button className="link" onClick={() => go({ place: 'maps', map: m })}>See it on the map: {MAP_CARDS.find(c => c.id === m)!.title} →</button>; }} />`;
    - below it, one `<details>` whose summary is `Model notes, not about your design (n)`, filled from `mergeModelNotes(facts.notes, findingsArtefactNotes)`.

  "Test this →" keeps its handler and also calls `go({ place: 'change', change: 'move' })`.
- [ ] **Step 4:** Run `npx vitest run test/read-place.test.ts && npm run typecheck && npm test`. Expect PASS (gate files included).
- [ ] **Step 5:** Commit: `UI: What the plan does — quiet plan with pencil notes beside the one findings list`.

### Task 5: Maps: the gallery and the open map

**Files:**
- Create: `src/app/MapsGallery.tsx`
- Modify: `src/app/App.tsx`: the `main.run` body (~:836-993), the `detailsTabs` (~:708-719) and the Evidence drawer (~:957-991)
- Modify: `src/app/DesignPanels.tsx`: FindingsPanel gets a `heading?: string` prop; the Maps rail passes `'What this map shows'`
- Test: `test/maps-gallery.test.ts`

**Interfaces:**
```ts
export function MapsGallery(p: { ready: boolean; gazeReady: boolean; usedBy: Record<MapId, number[]>; onOpen: (id: MapId) => void }): JSX.Element;
```
`usedBy` comes from `mapForProblem` over the current problems: their 1-based ranks per card.

- [ ] **Step 1: Failing test (static render):**
  - All seven titles render.
  - With `usedBy.walk = [3, 4]` the walk card says `used by findings 3, 4`.
  - With `ready: false`, every card with `needs: 'run'` shows `available when the day is simulated` and has `aria-disabled="true"`.
  - With `gazeReady: false`, the `see` card shows `takes its own pass over the day` and stays enabled, because opening it offers the existing "Work it out".
- [ ] **Step 2:** Run it and confirm it FAILs.
- [ ] **Step 3: Implement.**
  - **Gallery:** when `where.place === 'maps' && where.map === null`, render `<MapsGallery>` (text cards, no thumbnails, per spec "left to the builder").
  - **Open map:** when `where.map !== null`, render a `← all maps` ghost button (`go({ map: null })`), the card title as `h2`, and the existing view body chosen by `mapView`:
    - `field: 'los'` selects the Replay LOS field;
    - `peak` seeks the replay to the busiest hour, read from the same source the QuietPlan day strip uses for "(most)";
    - `layer: 'stay'` renders `<QuietPlan layer="stay" showLayers={false}>`;
    - `story` renders QuietPlan with `openStory`;
    - `callouts` keeps the Movement door callouts visible.
  - **Replay** keeps its `FIELDS` picker (owner).
  - **Numbers fold:** move the matching `Question` table, with its `QControls`, the Evidence drawer and FindingsPanel (`heading="What this map shows"`) into one `<details className="numbers"><summary>numbers ▸</summary>` at the foot. Card → Question:
    - walk / doors → the walking-distance question;
    - stay / crowded → the crowding question;
    - see → the gaze question.

    Read the four Question titles in `design/` to bind them, and write the binding as a const in `places.ts`.
  - **Remove:** the `detailsTabs` bar and the `back-diagnosis` button.
- [ ] **Step 4:** Run `npx vitest run test/maps-gallery.test.ts && npm run typecheck && npm test`. Expect PASS.
- [ ] **Step 5:** Commit: `UI: Maps — every map named by its question; numbers fold under each`.

### Task 6: Try a change: three ways in

**Files:**
- Create: `src/app/ChangeChooser.tsx`
- Modify: `src/app/App.tsx`: the AbView mount (~:768) and the WhatIf body inside `main.run`
- Test: `test/change-chooser.test.ts`

**Interfaces:**
```ts
export function ChangeChooser(p: { mode: ChangeMode; partner?: string; fromFinding?: string; onPick: (m: ChangeMode) => void }): JSX.Element;
```

- [ ] **Step 1: Failing test (static render):**
  - With `partner: 'B · open-plan benching'`, three cards render: `Try a move from a finding`, `Compare with option B`, `Draw your own change`.
  - Without `partner`, the compare card is absent.
  - `mode: 'move'` marks its card `aria-current="true"`.
  - `fromFinding: 'Screen the seated people…'` appears in the move card.
- [ ] **Step 2:** Run it and confirm it FAILs.
- [ ] **Step 3: Implement.** Under the chooser:
  - `move` / `draw` render the existing WhatIf body. `draw` clears the preloaded edit list using the existing what-if reset.
  - `compare` renders `<AbView>`, then the full `DiagnosisPage` (not compact; `sides` with `other`, self/other toggle, variant cards) with `plan={null}`.

  The headline sentence for an unsimulated variant reads `not yet known; run the day on this change` wherever the WhatIf rail today shows an estimate as its headline. Leave estimate details in their fold.
- [ ] **Step 4:** Run `npx vitest run test/change-chooser.test.ts && npm run typecheck && npm test`. Expect PASS.
- [ ] **Step 5:** Commit: `UI: Try a change — move from a finding, compare with B, or draw`.

### Task 7: Cleanup and ordinary tests

**Files:**
- Delete: `src/app/Workflow.tsx` (imported nowhere)
- Modify ordinary tests only:
  - `test/native-intake.pw.ts`: `name: 'Design review'` → `'What the plan does'`. `'Connect Rhino'` → `'Plan & setup'` then `'Connect Rhino / Revit'`. `'Sync Rhino floor'` → `'Sync model floor'`.
  - `test/perf-smoke.pw.ts`: the `/^Compare/` tab → `Try a change`, then the `Compare with option B` card. The `/Design review/` tab → `What the plan does`. Replace the wait for `main.run` with `main.run.read`.
  - `test/pdf-intake.pw.ts`: the `panel` expectations `'plan'` → `'read'`.
  - `test/review-round5.test.ts`: the expected summary `Model notes (not design findings)` → whatever FindingsPanel renders now. If FindingsPanel no longer renders model notes, assert `mergeModelNotes` instead.

- [ ] **Step 1:** Apply the edits. `grep -rn "Design review\|tab-plan\|tab-diagnosis\|Workflow" src test` must return no live hits. Gate files are excluded from edits; there should be none in them.
- [ ] **Step 2:** Run `npm run typecheck && npm test && npm run test:render`. Expect PASS.
- [ ] **Step 3:** Run `git diff 0cafe6f --stat -- "test/p[0-9]*" ../sim-core`. Expect empty output.
- [ ] **Step 4:** Commit: `UI: retire Workflow strip; tests follow the three places`.

### Task 8: Verify in the running app

- [ ] **Step 1:** Start the dev server from this worktree. Add a `.claude/launch.json` entry `ui-nav` that runs `npm run dev -w packages/ui -- --port 5174 --strictPort` with cwd at the worktree root. Open `/?scene=arch540-a&seeds=1`.
- [ ] **Step 2:** Screenshot each of these, after the day finishes:
  - What the plan does;
  - Maps gallery;
  - Maps → Where is it crowded at the busiest hour?;
  - Try a change (move and compare);
  - Plan & setup open.

  Save them to `docs/design/mockups/shots/built-nav-*.png` in the main checkout.
- [ ] **Step 3:** Open the old links `?panel=flow`, `?panel=ab` and `?panel=diagnosis`. Each lands in the matching place.
- [ ] **Step 4:** Check the console: no errors (the favicon 404 is fine).
