# Pixel persona replay — approved mockup implementation

Owner approved `docs/design/mockups/persona.html` and requested building it with the existing pixel characters (2026-11-11). Phase 6 UI work; model fixes are merged (`docs/04-decisions.md`, 2026-11-04). Preserve the current uncommitted workspace work. No simulation contract, gate file, or core change.

1. Derive a brief and deterministic representative candidates from this session's log and trajectories. Groups use real room programme/role; representative is nearest median trip count, actor id breaks ties. Never manufacture a persona or use mockup numbers.
2. Implement brief, pixel cards, selected-person replay, plan, eye-level view, event navigation and playback. Use the existing worker replay; serialize seeks and playback; hide absent/vertical-transit actors rather than substituting another person. Respect reduced motion; dispose rendering resources on exit.
3. Integrate Maps → Follow one person's day into the current workspace, retain room-specific legacy stories.
4. Verify data rules, replay lifecycle and browser behaviour; ask a separate read-only reviewer/test agent to check changes. Deliver screenshots and working preview.

Assumptions: grouping by use/role (not personality); typical = median trips; first-person eye height matches existing view (1.6 m standing, 1.2 m seated). Whole-building brief, labelled first simulated day. Pixel appearance is illustrative; movement and positions are recorded. Unsimulated accessibility personas are omitted. New flow does not repeat stale pre-model-fix caveats from old day stories.
