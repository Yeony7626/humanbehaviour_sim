# Fixture plans (Phase 1)

Hand-written `plan.json` files used by the test gates. Written against contract 1 in `docs/spec.md` (until then, the spec appendix in `docs/03-review-log.md`).

Minimum set:
- `two-rooms-one-door.json` — P1 gate: 1 graph edge, grid connects through the door, walls impassable elsewhere
- `two-levels-one-stair.json` — P1/P2 gates: levels linked at located points; 2-level travel time
- `office-floor.json` — ground + 1 typical floor, reception, café, meeting rooms, WC, 2 elevators, 1 stair, street entrance
- `residential-floor.json` — ground + 1 typical floor, units, elevator lobby, parcel room, parkade-elevator and street entrances
- `corridor-pinch.json` — P4 gate: 1 m door, 100 actors, throughput 2.0–2.25 p/s (brief §5)
- `typical-floor-no-entrance.json` — loader accepts; elevator + stair become entrances
- `no-entrance.json` — loader rejects (no entrance, no vertical link)
- `office-floor-cafe-moved.json` — P4 sensitivity test

Every plan must have at least one entrance or the loader rejects it.
