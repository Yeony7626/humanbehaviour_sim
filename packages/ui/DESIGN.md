---
name: behavior-sim
description: White architectural drawing surfaces with concise live evidence.
colors:
  surface: "#fff"
  ink: "#252e23"
  secondary-ink: "#52604c"
  muted: "#626d5d"
  rule: "#dce1d7"
  primary: "#2c3427"
  primary-hover: "#43573a"
  hover: "#f3f6ef"
  landing-ink: "#232624"
  landing-rust: "#bf462d"
  nav-rust: "#b64a31"
  selection: "#a52957"
  selection-wash: "#fff7fa"
  difference-better: "#1f4e79"
  difference-worse: "#93652f"
  evidence-over: "#b3261e"
  evidence-ok: "#2e6b3a"
  evidence-caution: "#8a560f"
typography:
  display:
    fontFamily: "Manrope, sans-serif"
    fontSize: "clamp(52px,5.4vw,84px)"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-.04em"
  headline:
    fontFamily: "Manrope, sans-serif"
    fontSize: "31px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-.035em"
  title:
    fontFamily: "Manrope, sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1.22
    letterSpacing: "-.025em"
  body:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "14px"
    lineHeight: 1.5
  label:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "12px"
rounded:
  chip: "4px"
  compact: "5px"
  control: "6px"
  panel: "8px"
spacing:
  tight: "6px"
  control-gap: "8px"
  label-gap: "12px"
  panel-gap: "16px"
  section-gap: "24px"
  review-gap: "36px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.secondary-ink}"
    padding: "2px 6px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "4px 6px"
  finding-selected:
    backgroundColor: "{colors.selection-wash}"
    textColor: "{colors.selection}"
    rounded: "{rounded.compact}"
    padding: "8px 11px"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.panel}"
    padding: "10px 12px"
---

# Design System: behavior-sim

## Overview

**Creative North Star: "White architectural workspace"**

The actual floor plan is the subject. White surfaces, green-black controls and concise typography leave room for movement, routes and findings. Small pixel people add playfulness while spatial evidence leads.

This records the approved code-led transfer from interactive HTML prototypes. Landing uses a labelled frozen ARCH540 Option A recording; Design review, A/B compare and Replay use the existing live application pipeline. The earlier generated architectural hero was rejected. This document records presentation and confers no phase-gate approval.

**Key Characteristics:**
- Pure white page and drawing surfaces.
- Self-hosted Manrope headings and DM Sans interface.
- Semantic evidence colors remain distinct from navigation accents.
- One selected finding, its location and next move; secondary evidence remains accessible.
- Top-down pixel people in plan, full-body blocks in 3D.

## Colors

White and green-black form the interface; rust marks emphasis and navigation while evidence retains its own semantics. Frontmatter preserves actual source values, including the separate landing and studio palettes.

### Primary

Studio green-black fills primary actions. Landing ink serves its headline, brand and filled action. Landing rust marks punctuation, links and focus; studio navigation uses its separate rust token.

### Secondary

Selection pink connects the chosen finding to its location and selected tab. Comparison blue and brown mark better and worse values. Evidence red, green and amber identify overload/artifact, robust/positive evidence and caution respectively; accompanying labels retain meaning without color alone.

### Neutral

Surface is white. Ink, secondary ink and muted divide reading from supporting context. Rule draws fine panel boundaries; hover is a pale interaction fill, not a page background.

**The Evidence Color Rule.** Keep pink selection and blue/brown comparison semantics separate from green-black actions and rust navigation accents.

## Typography

**Display Font:** Manrope, with sans-serif fallback.
**Body Font:** DM Sans, with sans-serif fallback.

Both are self-hosted WOFF2 files under `public/fonts`, declared in `src/app/fonts.css` with `font-display: swap`. Manrope covers weights 400–800; DM Sans covers 400–700. Tight heading tracking contrasts with normal interface text; there is no uniform mathematical type scale.

### Hierarchy

- **Display:** landing headline; 54px at 1100px, 62px/1.05 at 760px, and 54px at 370px.
- **Headline:** comparison heading; review instead uses 30px/1.2, weight 600, tracking -.025em, reducing to 26px at 1100px and 25px at 780px.
- **Title:** next suggested move, reducing to 24px at 1100px.
- **Body:** studio reading. Landing description uses 16px/1.65 and a desktop width of 325px.
- **Label:** controls and supporting context. Evidence labels use 11px and landing captions 10px; these are existing metadata, not a body-copy prescription.
- **Numbers:** clocks, comparison values and finding counts use tabular numerals.

## Layout

Landing uses 4.5% horizontal margins and a hero capped at 1800px, with 36/64 introduction/drawing columns. Drawing height is 590px, 510px at 1100px, 440px at 760px, and 680px from 1550px. At 760px the hero becomes a single column with the guide after the drawing. Secondary header links and duration hide while primary navigation and time controls remain.

Studio gutters are 34px, reducing to 22px at 1100px and 18px at 720px. Review and comparison cap at 1700px. Review places a flexible drawing beside a 300px next-move column with a 36px gap; at 1100px this becomes 270px/24px, and at 780px stacks. Replay uses a similar 300px column, narrowing at 1100px and stacking at 720px.

A/B drawings remain equal-width columns on mobile, with a smaller gap and 245px canvases against 360px desktop canvases. At 720px compact comparison values become labelled two-column metric groups with a visually hidden table header. Detailed trade tables retain horizontal scrolling. Navigation moves to a full-width row at 720px; base shell positioning becomes non-sticky at 900px. Two-level plan layouts stack below 1500px. Mobile drawing-detail disclosures and wrapping legends expose long room names outside the canvas.

## Elevation & Depth

White surfaces, thin borders and disclosure rules carry the main hierarchy. The landing drawing and review/compare figures are flat. Existing chart tooltips use a soft shadow (`0 2px 8px rgba(0, 0, 0, 0.08)`). Focus and selection outlines convey state. The brand's offset pixel square is figure geometry, not a hard-offset card shadow.

**The Drawing First Rule.** Keep the actual plan dominant; disclose secondary evidence, alternative moves and detailed tables without discarding them.

## Shapes

Modest rounding uses the chip, compact, control and panel tokens. Navigation tabs are square with a bottom rule. Circular playback controls and small location markers are functional exceptions. Pixel people retain rectangular construction and pixelated canvas rendering. Arrows and playback icons use drawn SVG paths.

## Components

### Buttons

Studio primary and secondary buttons share control rounding and padding, with a 32px minimum height. Primary hover uses primary-hover; secondary hover uses hover. Ghost controls are transparent. Disabled studio controls use 0.45 opacity and a default cursor. Landing's primary uses landing ink, 17px 20px padding and 6px rounding; hover is `#42503c`. Review study and primary move controls have a 44px minimum height.

Focus remains visible: global outline is 2px rust (`#8a412e`) with 4px offset; studio buttons/summaries use 3px offset; landing uses 3px landing-rust with 5px offset; review uses 2px selection pink with 3px offset. These are scoped variants.

### Chips

Confidence chips use thin borders and chip rounding. Assumptions have dashed borders; artifact chips use evidence red. Finding tabs expose pressed state; selection uses pink and selection-wash. Coarse pointers increase review tabs, segmented controls and summaries to a 44px minimum height.

### Cards / Containers

Auxiliary panels retain panel rounding and thin rule borders. Selected review findings and next moves are unboxed; secondary evidence and moves use native disclosures with top rules. A/B option figures have equal scale and paired captions. Preserve uncertainty and trade-off text when compacting results.

### Inputs / Fields

Studio selects and number/text inputs use white, rule borders, control rounding and 4px 6px padding, with visible labels and inherited focus treatment. Landing time uses a native range input with a 3px rail and 12px thumb, plus textual elapsed time. Playback is disabled while loading.

### Navigation

Single-plan design review is the default studio route. The main navigation contains Design review and Replay. Comparison opens from Design review → Explore more tools → Compare with another plan; it has no main tab. Active navigation uses a nav-rust bottom border and stronger text. Run settings and advanced tools remain available through disclosures. Landing prioritizes Open your plan, with Try the example as a secondary action and a skip link.

### PDF preparation

The white drawing surface stays beside a compact control column, stacking above controls on small screens. Four steps cover page selection, scale, rooms/access and final review. Automatic suggestions use blue wall lines and faint room fills; accepted outlines use green, with stronger selected-room boundaries and draggable white corner handles. Text labels and handles retain a usable screen size as the drawing scales. Keyboard arrows adjust a selected corner. Split, merge, remove, add and undo support corrections without retracing the whole plan.

Rooms, Access and Furniture inspectors expose one task at a time; the readiness strip and Review action remain available. Users can choose a crop while automatic area analysis is still running, see the full sheet when setting scale, and fit the plan within both canvas dimensions. Source drawing, model outlines, wall evidence, furniture and access have independent visibility controls. Labels use verified interior points, including concave rooms. Validation issues persist until rechecked and link to the relevant object or connection. Door rows name the connected rooms and width, and select the corresponding threshold. The two review/fix rounds used simulated first-time-user and architect perspectives, not human participants.

Page selection highlights the suggested plan area and dims the rest of the sheet. Alternative areas, a two-corner adjustment and a whole-sheet option remain available. Later steps enlarge only the selected area while retaining the same drawing coordinates. Recognized room names appear on outlines and in editable room controls; a small source label distinguishes PDF text from scanned text. Suggested programmes require a separate confirmation. Scan reading shows progress and a skip action that preserves geometry.

Furniture footprints use a rust outline and translucent fill, separate from green room outlines. A dedicated control group exposes source layers, object selection, name, type, assumed height, movement, corner editing, removal and undo. Users can add missing footprints manually. Detection failures that withhold room outlines appear beside the result, not only inside the settings disclosure. Review explicitly includes furniture geometry and height. Imported furniture shapes supply the plan/3D furniture drawing; programme-estimated destinations do not add generic furniture marks.

Detection is provisional. The interface discloses geometric limits and adjustable gap closing, requires room programme choices, validates access, and asks for final geometry confirmation before simulation. Advanced detection notes stay in a disclosure. This visual record does not establish detection accuracy.

### Recorded plan and live views

Landing Plan/3D, play/pause, speed, restart, scrub, paths, closer view and person selection are interactive. The frozen example is 480 seconds with half-second frames and seed 11, labelled as scripted recorded simulation. Geometry and frames are validated before display. Loading/error overlays supply text and retry; 3D loading disables view changes and 3D errors appear inline. Actors use actual recorded coordinates. Live studio drawings and comparisons continue to use loaded models and the existing worker pipeline.

Canvas controls have accessible names, keyboard handlers and described help; selection feedback uses a polite live region. This does not claim full text equivalence for canvas graphics. Reduced-motion users start the landing paused; preference changes pause playback. Studio animations/transitions reduce to .01ms; deliberate playback controls remain available.

### Pixel guide

The shared guide is an authored task navigator. Explore, Compare and Replay expose pressed state and update a polite answer region; its action navigates or focuses the selected person/area. The decorative mascot is hidden from assistive technology and displays at 48×40px. The guide caps at 340px on desktop and expands on mobile. Its .25s ease-out task nudge is removed under reduced motion. These prompts are not generated analysis.

## Do's and Don'ts

### Do:

- **Do** preserve provisional, confidence and trade-off labels beside their evidence.
- **Do** retain labelled controls, visible keyboard focus and reduced-motion behavior.
- **Do** label the recorded landing example and tie live review data to loaded models.
- **Do** keep guide prompts authored and contextual, with explicit navigation or focus actions.

### Don't:

- **Don't** replace semantic evidence colors with interface accents.
- **Don't** restore the rejected generated hero or substitute invented metrics.
- **Don't** turn every finding or secondary explanation into a raised card.

Source evidence: `src/app/fonts.css`, `app.css`, `landing/landing.css`, `pixel-guide.css`, `diagnosis/diagnosis.css`, `PixelGuide.tsx`, `landing/HeroCanvas.tsx`, `landing/recording.ts`; provenance: `PRODUCT.md` and `.impeccable/studio-direction.md`.

Not canonized or repaired: retained chart-local system-ui text and differing legacy view-specific styles are outside this documentation pass; no system display-face rule or universal tiny-caption rule is inferred. This record does not approve Phase 6's human gate.
