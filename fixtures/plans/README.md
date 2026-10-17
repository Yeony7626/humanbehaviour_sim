# Fixture plans (Phase 1)

Hand-written `plan.json` files used by the test gates, written against contract 1 in `docs/spec.md` §1. Each file carries `meta` with the hand-computed expected values its gate tests read.

- `two-rooms-one-door.json` — P1: 1 room–room graph edge, grid connects through the door only, walls impassable elsewhere (also has a street door + entrance, required by rule 3). P2: straight-corridor travel time (`meta.p2`)
- `two-levels-one-stair.json` — P1: stair stops located on both levels. P2: 2-level travel time = horiz / 1.34 + stair / 0.48 (`meta.p2`)
- `office-floor.json` — ground + 1 typical floor, labelled rooms (synonym table), reception, café, meeting, WC, 2 elevators, 1 stair, street entrance; circulation ratio hand calc. P3 (`meta.p3`): anchor population 20 with k_meas 1 / k_user, hourly presence, meeting-room graph costs, stair-vs-elevator cost (the P3 bookable-room test re-labels `L01-wc` as "Meeting Room 2" in-test)
- `residential-floor.json` — ground + 1 typical floor, 6 units, elevator lobby, parcel room, street + parkade-elevator entrances; circulation ratio + residential static hand calc. P3 (`meta.p3`): residents per unit = `unit_capacity` (CoV rule), surge 67 ⇒ 1005 actors for the entrance-share gate
- `corridor-pinch.json` — P4: 1 m door, 100 actors, throughput 2.0–2.25 p/s/m (spec §12, S8)
- `typical-floor-no-entrance.json` — loader promotes 2 elevators + 1 exit stair to entrances (two identical typical levels, written when every link needed ≥ 2 located stops; since 2026-10-17 a plan with no ground level may give a link one stop — see `typical-floor-single.json` — while a ground plan with a one-stop link is still `E_LINK`)
- `typical-floor-single.json` — one upper floor alone: core links with one stop each (continue off-plan), promoted to entrances; lift arrivals in car batches (P4 typical-floor tests)
- `no-entrance.json` — loader rejects with `E_NO_ENTRANCE`
- `office-floor-cafe-moved.json` — P4 sensitivity: office-floor with the café and the L01 meeting room swapped (`meta.gain_segment` / `meta.lose_segment`, hand count, seeds)
- `corridor-pinch.json` is also the P4 Kladek, corridor-density and RiMEA 4 / 12d scene; `two-levels-one-stair.json` the stair-capacity / LOS scene

Every plan must have at least one entrance or vertical link, or the loader rejects it.
