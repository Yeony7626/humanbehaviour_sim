# More distinct people and accessible replay — proposed scope

Owner request: people in “Follow one person's day” look alike; add more characters and accessibility. Owner clarified both diverse simulated people and accessible controls. Owner approved this version on 2026-11-12: “yes, build this version for the characters and accessibility too. then run the architect and picky ux reviewer on everything together until both are above 9/10”. Implementation is combined with the approved office work/lunch/arrival correction and navigation changes for final independent review. Status: approved for implementation; no completion claimed.

## Intended experience

The chooser shows a broader selection of actual people recorded in the current day, with visibly different appearances and readable route needs. Selecting someone opens their recorded journey. The portrait, plan marker and eye-level character remain recognisably the same person. The complete list stays searchable. Keyboard and reduced-motion users can select, play, seek and return without losing their place.

Keep the approved drawing style and navigation. This is a local improvement to Maps & replay → Follow one person's day. Low/Mid/High remain local plan-detail presentations, as the approved navigation requires.

## Character variety

- Extend the existing pixel drawing with independent, deterministic traits: hair shape/colour, skin tone, clothing shape/colour, body silhouette and optional glasses/accessories. Do not infer age, gender, disability, role or movement speed from appearance.
- Use the same appearance function for the portrait, plan person and eye-level sprite. Appearance must not consume simulation random streams or change any trajectory.
- Show up to eight distinct recorded people initially, covering available activity groups and step-free requirements, then contrasting trip counts within those groups. Eight is a builder choice. If fewer people are recorded, show only those available.
- Provide an explicitly labelled search by person number/space and filters for activity group and recorded route requirement. Preserve selection and filters while navigating within the same study; reset or explain when the plan/scenario/run changes.
- Continue to label appearances as illustrations and every story as one recorded simulated person. No synthetic composite journey, invented resident or fake completed run.

## Mobility-aware first version

Use the existing simplified step-free routing model, with no new medical or demographic inference.

- People & day gains an optional “People requiring step-free routes” share. Default is “Use source settings”; changing it is an explicit scenario assumption and does not apply until Run.
- Build overrides from the complete resolved role profiles, preserving population shares, access, presence and all other fields. Set the chosen `mobility.impaired_share` and ensure the existing `impaired_always_lift` rule is enabled when claiming step-free routes. Keep all calculations in the existing simulation path.
- State coverage clearly: regular occupants/residents and office visitors/staff are covered by these profiles. Added public customers and residential visitors/couriers are not currently covered by this setting. A source with explicitly scripted actors uses its supplied individual settings instead; do not silently rewrite it.
- Disclose the existing linked door-flow assumption when the share reaches 5%. The input changes the existing scenario model, not just character badges.
- Put the applied share and its scope into setup, URL restoration, report/download and evidence identity. Keep draft settings separate from recorded results.
- Retain `impaired` / `always_lift` metadata from the already deterministic roster reconstruction. Display a text badge such as “Step-free route required”; show that group in the chooser when actual recorded members exist. The count is the recorded sample, not a promised exact percentage.
- Do not assign a wheelchair identity from the generic impairment flag. Specific wheelchair/cane subtypes, wheelchair footprint/turning clearance, or a mixed subgroup of slower walkers require further model design. The first version makes no physical-accessibility compliance claim. A role-wide speed multiplier exists but is not an honest substitute for a mixed mobility population.

## Accessible controls

- Deliberate visible focus: selecting a person focuses the replay heading; returning focuses the originating person or a stable list heading if filtering changed. No disappearing control may strand focus on BODY.
- Keyboard-operable, labelled search, filters, Play/Pause, previous/next moment and time slider. The slider exposes a human clock value. Keep time/event text readable without the canvases; avoid announcing every animation frame.
- Honour reduced motion in portraits, plan sprites and eye-level sprites. Disable decorative limb animation while retaining playback explicitly requested by the user. No automatic playback.
- Use readable text labels and shape/outline cues alongside colour. Maintain usable touch targets, narrow-screen layout and browser zoom without losing controls.
- If the eye-level renderer is unavailable, retain the plan and text timeline. Do not substitute another person's camera.

## Acceptance evidence

1. Actual recorded people only; up to eight unique choices, stable identity across all three drawings and repeated renders.
2. Appearance changes leave simulation inputs, random streams, records and trajectories unchanged.
3. Step-free input preserves complete profile objects, default/source behaviour and explicitly scripted populations; validated finite share; applied/draft/URL/report scope is consistent.
4. Mobility badges agree with generated/source actor metadata and the configured routing rule; no arbitrary wheelchair or slow-walker claim.
5. Keyboard select → play/pause → seek → next/previous → return → filter chain at desktop and 390px, normal/reduced motion; focus visible and meaningful throughout.
6. Search/filter empty states, no recorded people, run pending/error, changed scenario, reload and unavailable eye-level rendering are honest.
7. Independent UX and architect checks use the integrated acceptance plan plus these new cases. Existing navigation scores cannot be used as evidence for untested additions.

## Builder choices and boundaries

Exact trait palettes, eight-card ordering and control spacing may be settled within the existing visual direction. New behaviour, empirical population percentages and disability-specific physics are not left to illustration choices. No new dependencies, phase transition or changes to existing gate fixtures are proposed. The owner’s current workday correction remains a separate implementation and must be verified on its own.
