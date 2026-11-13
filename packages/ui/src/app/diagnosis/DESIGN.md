---
name: Results and design suggestions
description: Scoped architectural comparison system extracted from the shipped results and suggestions workspace.
colors:
  ink: "#252e32"
  muted: "#5b666b"
  line: "#d8dedf"
  accent: "#b84424"
  soft: "#f3f5f4"
  teal: "#206875"
  warning: "#75452a"
  paper: "#ffffff"
  object: "#e9edeb"
  object-stroke: "#96a4a0"
  wall: "#52615e"
typography:
  headline:
    fontFamily: "Manrope, sans-serif"
    fontSize: "28px"
    letterSpacing: "-.035em"
  title:
    fontFamily: "Manrope, sans-serif"
    fontSize: "16px"
    fontWeight: 750
  body:
    fontFamily: "Manrope, sans-serif"
    fontSize: "13px"
  control:
    fontFamily: "Manrope, sans-serif"
    fontSize: "11px"
    lineHeight: 1.5
rounded:
  control: "4px"
spacing:
  control-gap: "8px"
  drawing-gutter: "22px"
  page-gutter: "30px"
  mobile-gutter: "16px"
components:
  option:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    typography: "{typography.control}"
    padding: "8px 12px"
  option-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
  replay-play:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
    padding: "9px 12px"
---

# Design System: Results and design suggestions

## Overview

**Creative North Star: "Architectural comparison"**

The owner-approved Seagram study supplies the graphic language for live results and design suggestions: drawings carry the argument, ruled evidence supports it, and controls stay quiet. This scoped record describes the final source, including its responsive overrides, rather than copying the mockup's dimensions or simulated evidence.

This system covers the results workspace and its shared suggestions presentation. It does not replace the app-wide DESIGN.md. Source evidence is `results-study.css`, `ResultsDrawing.tsx`, `StudyCanvas.tsx`, `DiagnosisPage.tsx`, `movePreview.ts`, `../../layers/studyPlan.ts`, `../../whatif/suggest/SuggestPanel.tsx` and `../../replay/Timeline.tsx`. Direction and capture records remain in `docs/design/main-results-direction.md` and `.impeccable/review/main-results-match/` at repository root. Human visual approval remains open.

**Key Characteristics:**
- White paired drawing fields with fine charcoal geometry and pale objects.
- Rust geometry changes, numbered observations and a whole-floor locator.
- Five-column evidence tables with explicit unmeasured or unavailable states.

## Colors

### Primary

Rust (`accent`) identifies changed geometry and finding annotations. Ink carries selected controls and primary actions; orange does not imply an improvement.

### Secondary

Teal identifies keyboard focus, replay position and clearance overlays. Warning brown identifies untested proposals and model limits. Heat colors retain the existing renderer's measurement semantics; the mockup's journey-count palette and thresholds are not transferred.

### Neutral

Paper supports drawings, soft separates controls, line divides regions, and muted supports descriptions. Object and object-stroke distinguish furniture from the stronger wall linework.

**The Evidence Color Rule.** Geometry annotations and measured overlays keep separate meanings; a proposed drawing receives no baseline heat or replay.

## Typography

Manrope is the scoped UI and drawing face, loaded by the app's font stylesheet. The results shell adds Segoe UI and sans-serif fallbacks. The frontmatter records the headline, reading title, base and control roles. Plan titles use 13px, finding headings 12px/750, and the comparison heading 18px. Table cells use 12px with tabular numerals. The results headline reduces to 23px at the narrowest breakpoint; the suggestions headline is 24px on desktop and 21px on narrow screens after the final cascade.

Supporting descriptions and captions currently use 10–11px; those observed dense sizes are not a minimum legibility standard for future surfaces. The clock uses 13px/600 tabular numerals. Icons are shared inline SVG shapes rather than glyph characters.

## Layout

Desktop results pair an equally divided drawing area with a 322px reading rail, reduced to 270px at 1100px. The rail moves below the drawings at 800px; paired drawings stack at 520px. Drawing height is 382px, 470px above 1600px, 335px below 1100px, 360px below 800px, and 315px below 520px. The locator is 112px square.

Suggestions fill the screen as a single scrolling review workspace with 24px by 30px padding, reduced to 18px by 16px on narrow screens. Its two plans share the drawing system and stack on mobile. The five-column table retains a 760px minimum width inside its own horizontal scroll area.

**The Matched View Rule.** Existing and proposed plans use shared bounds and matching framing; geometry alone may be compared before a proposal has been simulated.

## Elevation & Depth

Final results and suggestions surfaces are flat. Fine rules, pale supporting regions and white drawing fields supply hierarchy. The final suggestions override removes the earlier panel shadow and translucent backdrop; those superseded declarations are not system tokens.

## Shapes

Drawing fields and table regions are rectangular. Controls have small rounded corners; plan letters use outlined squares and numbered observations use outlined circles. Walls use fine scale-aware strokes, objects pale fills, and desk/seat targets hollow circles. Changed geometry uses solid additions and dashed removals; the same distinction appears on both sides of a comparison.

## Components

- **Options and framing:** white bordered controls become ink-filled when selected. Selected option hover, focus and active states retain the ink fill and white text. Focusable controls receive a 2px teal outline with 3px offset.
- **Layers and fields:** native checkboxes control drawing overlays; native selects control finding, floor and replay speed. Small bordered selects keep the control typography and white field.
- **Reading rail:** numbered ruled observations connect location, evidence and the proposed move; a small whole-floor locator provides context. The primary move uses an inline SVG arrow.
- **Drawing pair:** shared canvas rendering preserves actual geometry, pale objects, hollow targets, change annotations and labels. Unsupported preview actions receive an explicit editor or new-plan message.
- **Evidence table:** design move, finding/room time lost, change from existing, whole-floor time lost and seating cost form five columns. Missing whole-floor statistics are explicitly unavailable; untested rows remain unmeasured. A pale selected row links the table to its drawing option.
- **Replay:** compact play/pause, range slider, tabular clock and speed select share the existing recorded-day clock. Mobile moves the slider onto its own row. Proposed geometry never receives the existing run's replay.
- **Suggestions:** shared paired drawings precede consequences and explicit actions. Keeping the existing layout remains valid; preview does not apply an edit. Generation settings are disclosed on demand.

## Do's and Don'ts

- **Do** preserve matched framing, source geometry and shared SVG icon language.
- **Do** keep recorded-day overlays distinct from multi-day findings and untested proposals.
- **Do** show unavailable whole-floor evidence explicitly in the five-column table.
- **Don't** interpret rust marks or a geometry preview as measured benefit.
- **Don't** transfer illustrative mockup statistics into live results.
- **Don't** promote this scoped layout or dense caption sizes into global application rules.

Not canonized or repaired: dense 10–11px supporting text remains a readability constraint, and pre-existing app-wide DESIGN.md/sidecar drift remains outside this authorized scope. This record does not certify the Phase 6 human visual gate.
