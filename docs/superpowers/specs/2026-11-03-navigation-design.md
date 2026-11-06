# Navigation restructure: three places — design

Date: 2026-11-03 · Owner: Yeony · Branch `claude/nav-restructure` (cut from the front-door branch `claude/peaceful-pasteur-0bc66e`) · Mockups: `docs/design/mockups/navigation.html` (`?v=current`, `?v=a1&notes`, `?v=a2`, `?v=a3`, `?menu`) and `shots/nav-*.png` in the main checkout.

## Why

A designer opening the tool cannot tell what it offers or where to look. Today, five things ask for the first look:
- seven tabs named after the machinery (Plan, Design review, Movement, Gaze, Replay, Compare, What-if);
- a row of setup buttons beside the reading;
- layer chips that reach the same maps again;
- findings in two places, worded differently (pencil notes on Plan, the ranked list on Design review);
- model notes and the programme library mixed in with the findings.

The users are designers (the owner and office colleagues). They read plans fluently but are new to the tool. They need two things, in the owner's words:
- to understand what the data means from the design perspective;
- to find where the map visuals live.

## Goals

1. Three places, named by what the designer wants to do: **What the plan does**, **Maps**, **Try a change**. They replace the seven tabs. *(owner: Option A)*
2. Every number sits under a design sentence. Numbers, tables and "how computed" are folded beneath the sentence or map they back up, never beside it.
3. Every map lives in one place (Maps), named by the question it answers, and is reachable in one click from a finding.
4. All setup actions live in one **Plan & setup** menu, apart from the reading.
5. On the plan in "What the plan does", findings appear as the front door's **pencil notes** (quiet, ungraded), not numbered pins. *(owner)*

## Non-goals

- No change to `packages/sim-core`, metrics, findings logic or finding wording. Use the sentences the app already produces (DiagnosisPage, pencil notes).
- No landing-page redesign, beyond mapping its "open studio" targets to the new places.
- No 3D rework. The 2D/3D switch stays wherever it is today inside a view.
- No new map types.

## Anti-goals (a failure even if it works)

- Any gate file under `packages/ui/test/p*` or `packages/sim-core/test/p*` edited. Gate files are untouchable, and none of them references tabs (checked).
- Two routes to the same map. Each map has exactly one home, in Maps. The single owner-approved exception is Replay's field picker (builder-check answer 3).
- A raw table or metric shown at the top level with no design sentence above it.
- Loud or graded presentation on the plan. The quiet, plan-first rule stands.

## The three places

**Top bar:** brand (home) · plan title and day chip · the three tabs · a **Plan & setup ▾** menu at the right. A small "running" indicator sits beside the menu while jobs run, so job status stays visible without opening it.

### 1. What the plan does (default)

- **Left / main:** `QuietPlan` as today. It keeps the pencil notes, room and door cards, "+ person" day stories, the day strip and the model-notes line. The layer chips (`LAYERS`: Plan only / Where people go / stay / eyes go) are removed from this view. Those maps move to Maps.
- **Right column:** the findings as design sentences, in the order DiagnosisPage ranks them. Each one shows:
  - its title sentence and its Move;
  - a folded **numbers ▸** (the existing tables and "how computed" for that finding);
  - a **See it on the map: \<map question\> →** link that opens that map in Maps;
  - the existing **Test this →** (spec §13 `diagnosis.move_templates_and_variant_cards`; the label and behaviour must not change), which opens Try a change with the move preloaded.
- **Model notes:** one folded line, "Model notes, not about your design (n) ▸", below the findings.
- Clicking a pencil note selects the matching finding on the right, where one exists.

### 2. Maps

A gallery of cards. Each card has a question title, one line on what it shows, and "used by finding n" where a finding links to it. Clicking a card opens the map full size. A "← all maps" crumb returns to the gallery. Cards map to the views that exist today:

| Card (question) | Existing view it opens |
|---|---|
| Where do people walk? | Movement (`view='flow'`): flow lines and walker trails |
| Which doors carry the most people? | Movement with the door callouts in front |
| Where do people stay? | QuietPlan with layer `stay` |
| Where is it crowded at the busiest hour? | the existing crowding (LOS, A–F) view |
| What can people see, and who sees them? | Gaze (`view='gaze'`) |
| Follow one person's day | QuietPlan + DayStories |
| Watch the day play | Replay (`view='replay'`) |

Inside an open map, its numbers (the "Details: metric tables" sub-tabs Q1–4, the Evidence drawer, the legend's "how computed") sit in a folded **numbers ▸** at the foot. They are not top-level tabs.

### 3. Try a change

Three ways in, shown as three cards at the top:
- **Try a move from a finding** (default; preloaded when arriving from "Test this →"): opens What-if.
- **Compare with option B**: opens the existing A/B view. Only offered when the plan has a partner.
- **Draw your own change**: opens What-if with an empty edit list.

The result area keeps today's What-if / A/B content. Its headline is worded as what the change does to people. Values not yet simulated read "not yet known; run the day on this change", never an estimate dressed as a result.

### Plan & setup menu

- Open your plan
- Connect Rhino / Revit (or Sync model floor)
- Who is in the building: today's Run settings, opening `#studio-settings`
- Export: plan PNG, one-page summary, CSV; today's export blocks, moved here
- Jobs
- Words used here: glossary
- Programme library: today's footer

## URL and routing

- Keep the `?panel=` query parameter. It now names a place, plus an optional map: `?panel=read|maps|change` and `?map=<id>`.
- Old values keep working as aliases:
  - `plan` and `diagnosis` → read
  - `flow` → maps/walk
  - `gaze` → maps/see
  - `replay` → maps/day-play
  - `ab` → change/compare
  - `whatif` → change/move
- `?panel=import|connect`, `?test=1` and `?debug=1` routing in `main.tsx` is unchanged. Gate `p6-render.pw.ts` depends on `?test=1`.
- `PixelGuide` / LandingPage targets (`'diagnosis'|'ab'|'replay'|'plan'`) map through the same aliases.

## Constraints

- Only `packages/ui` changes. The model-fix build runs in parallel on sim-core.
- Ordinary tests that use old labels are updated to the new ones:
  - `test/native-intake.pw.ts`: the 'Design review' tab, plus its already-stale 'Connect Rhino' / 'Sync Rhino floor' labels;
  - `test/perf-smoke.pw.ts`: the 'Compare' and 'Design review' tabs;
  - `test/pdf-intake.pw.ts`: the `panel` value 'plan'. The alias keeps it valid, or update it to `read`.
  - `review-round5.test.ts` expects the summary text 'Model notes (not design findings)' from FindingsPanel. Keep that string where FindingsPanel renders it, or update the ordinary test.
- `app/Workflow.tsx` (WorkflowStrip, WelcomeCard) is imported nowhere today. Delete it.
- Node 24. Commands: `npm test -w packages/ui`, the playwright `test:render`, and the ui typecheck if one exists.

## Done means

- The three places, the Plan & setup menu and the old-URL aliases work on ARCH540 A in the dev server.
- Screenshots of each place are taken and sent to the owner.
- `npm test -w packages/ui` and `test:render` pass. No gate file changed: `git diff` against the branch base is empty for `packages/*/test/p*`.
- The owner's "legible" check remains the owner's. It is a human gate, not something the build or the owner-proxy agent signs off.

## Left to the builder

- Component split: whether to add a `Places` shell or reshape `App.tsx` in place.
- How the "Details" sub-tabs and the Evidence drawer fold.
- Card visuals in Maps. Text cards with a small drawn icon are acceptable for v1. Live thumbnails are not required.
- Styling, within the quiet palette already in `app.css`.

## Builder-check answers (architect agent's calls, for the owner to check)

1. **One findings list** *(owner confirmed 2026-11-03: "Yes, demote them")*.
   - DiagnosisPage `Problem`s are *the* findings, shown in What the plan does.
   - FindingsPanel's `Finding`s (`app/design/findings.ts`, carrying q 1–4 and pins) are not shown as findings anywhere. Inside an open map they become **"What this map shows"** readings, in that map's numbers fold. Their `pick()` view-jumping is dropped.
2. **One model-notes line.** It merges QuietPlan's `facts.notes` with FindingsPanel's artefact notes (deduplicated), shown once under the findings in What the plan does. Drop QuietPlan's own bottom-left caveats line from the read view. `warnings.ts` stays where it is (run warnings, not model notes). `review-round5.test.ts` is an ordinary test: update its expected string to the new summary.
3. **Replay keeps its field picker** *(owner 2026-11-03: "Keep the picker", after seeing `navigation.html?v=r`)*. "Watch the day play" keeps its "Drawing layers" fold: none / dwell / density / flow / how crowded / how visible. This is the one owner-approved exception to the anti-goal "two routes to the same map". The cards stay the named front doors:
   - The *crowded* card opens Replay with the LOS field selected and the playhead at the busiest hour. It is not a new map type.
   - The *walk*, *stay* and *see* cards open their own views as in the table above.
4. **Finding → map links:**
   - `held`, `through-dwell`, `pinch`, `egress`, `core`, `far`, `amenity` → *walk*;
   - `queue`, `vertical-wait`, `cafe`, `overfull` → *crowded*;
   - `rooms` → *stay*;
   - `exposed` → *see*;
   - `encounter` → *walk*.

   Residential kinds follow the nearest of these. A finding whose kind is unmapped shows no map link rather than a wrong one.
5. **DiagnosisPage extras** *(axon placement owner-confirmed 2026-11-03: "Only inside Maps")*:
   - **Stay in What the plan does:** the empty state ("Check who uses this floor").
   - **Move to Try a change:**
     - the A/B self/other partner toggle and partner move testing (under *Compare with option B*);
     - the tier-2 variant cards / `variant-statuses`.
   - **Dropped from the read view:** DiagnosisPage's own plan/axon drawing with numbered pins (QuietPlan replaces it); the axon stays reachable from the open map's 2D/3D switch.
   - Before moving anything, check `diagnosis.test.ts` and the gate `p6-whatif-tier2.test.ts`. If a gate file pins a location, the gate wins and the item stays where the gate needs it.
6. **Public-study plans:** What the plan does shows `PublicStudyEvidence` in the right column, in place of the findings. Its "View recorded journeys" and "circulation" buttons open the *watch the day* and *walk* cards.
7. **Q1–4:** each open map shows only its matching question table, with that question's `QControls` (for example the amenity picker), in its numbers fold. A question that matches no card goes to the nearest card. The builder records which.
8. **Pencil note → finding:** a note selects the highest-ranked finding whose `rooms[]` contains the note's room. If no finding lists that room, it opens the room card as today.

## Calls made by the architect agent (not owner decisions)

- Workflow strip and welcome panel removed (dead code already).
- "How computed" folds under numbers.
- Built on the front-door branch.
- Old `?panel` values kept as aliases.
- Layer chips removed from the plan, their maps moved to Maps.
- Compare is offered only when a partner plan exists.
