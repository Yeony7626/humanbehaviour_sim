# Bounded office day

Owner requirement, 2026-11-11: “7.5-8 working hour + lunch 30mins to 1hr”. The preceding example was an individual arriving at 07:00 and leaving at 18:50. This correction concerns that individual's schedule, not the building's observation window.

Owner clarification in the same session: arrivals around 07:00 are acceptable, but the main morning rush should be 08:00–08:30. This supersedes the initial design's proposal to preserve the legacy initial-arrival times.

Phase 6 model correction. Architect design only; no implementation or gate pass is claimed. The owner has selected the functional ranges. Distribution, placement and compatibility choices below are labelled assumptions (A). This document does not change the navigation design, detail-level placement, residential model or human approval status.

## Result and compatibility

With the explicit office-day setting, a generated office occupant or eligible generated office reception staff member has 7.5–8 hours of scheduled work and a scheduled 30–60 minute lunch. Planned elapsed time from arrival to final departure intent is therefore 8–9 hours. A 07:00 arrival normally begins final departure between 15:00 and 16:00. Physical travel to an exit and its queue remain simulated; they are not replaced by a teleport or a fabricated exit record.

Work duration means the shift excluding lunch, including ordinary office activities such as meetings, coffee, toilet trips and circulation. It does not claim 7.5–8 hours seated at a desk or measured productive work.

The existing §8 / §9.1 C4 rule makes an individual's presence follow the hourly building occupancy curve. Exact preservation of that curve conflicts with the owner's bounded individual day and chosen rush period. In this explicit mode, individual arrivals and bounded departures take precedence. Population totals and attendance retain the existing rules; all generated office occupants in that total receive a shift, and overlap with the observation window determines who is observable. The resulting occupancy is an output of those individual shifts. The unchanged mode remains available by omitting the new field.

## Contract 2 addition

Optional, stated-only `parameters.office_day`:

```ts
{
  work_s: [number, number];
  lunch_s: [number, number];
  arrival_window_s: [number, number];
  rush_window_s: [number, number];
  rush_share: number;
}
```

All fields are required when the object is present. Work/lunch pairs contain exactly two finite positive durations in seconds, lower ≤ upper; identical endpoints mean a fixed duration. Arrival/rush pairs are absolute clock seconds with finite values satisfying `0 ≤ arrival_window_s[0] < rush_window_s[0] < rush_window_s[1] < arrival_window_s[1] ≤ 86400`. `rush_share` is finite in [0,1]. Reject malformed objects/pairs and invalid bounds with a `RangeError` naming the field. Do not silently fill missing fields or clamp invalid values.

Absence adds no key or default to the resolved configuration and uses the byte-identical legacy path. A stated value participates in `config.hash`, population pairing and caches through the normal contract. No plan, worker-protocol, frame or run-record field is added.

The main tool explicitly supplies `{work_s:[27000,28800], lunch_s:[1800,3600], arrival_window_s:[25200,34200], rush_window_s:[28800,30600], rush_share:0.7}` for its generated office studies. The 07:00–09:30 overall span and 70% rush / 15% early / 15% late probabilities are A, chosen to realize the owner's rush requirement, not a calibrated arrival survey. Preserve a deliberately stated valid source value rather than overwriting it. Do not transform generated people into `population.actors`; that bypasses the generator and its meetings and appended populations.

## Generation rule

1. Scope: generated `occupant` actors anchored to `open-plan` or `cellular` rooms, plus legacy generated reception staff on plans containing an office anchor. This staff extension follows the owner's 2026-11-12 clarification that the office-day rule covers office employees, including reception staff; the observed ARCH540 staff must not retain 07:00–19:00 schedules. Keep existing staff count/post allocation. Their post may be a target or point; use the same per-actor schedule helper, a finite post deadline, a genuine lunch and the same window-clipping rules. Explicitly scripted people, unit residents, office visitors, non-office reception staff, public customers/staff and residential visitors/couriers retain their existing schedule rules. Identify eligible staff from generation identity or an exact shared predicate, not role alone, and share that decision with the UI. No worker/run-record field is required. Existing office population/attendance/headcount allocation still determines P; do not additionally remove office occupants through the old hour-instant rank-presence filter. Absent `office_day`, all legacy outputs, including reception staff, remain byte-identical.
2. Each eligible office actor receives one full-clock shift. Its initial arrival is sampled from the configured morning bands; one lunch does not create a second work shift, and the old late occupancy-curve departure is not preserved. Relative `arrive_s` and agenda times are derived by subtracting `scenario.window.start_s` from their absolute clock times, not by resetting a pre-window arrival to a new full shift at time zero.
3. Draw from a construction-only `hashedStream(config.run.seed, "office-day:" + actorId)` in this fixed order: band uniform, position-within-band uniform, work uniform, lunch uniform, location uniform. Band probabilities are `rush_share` for the rush window and `(1-rush_share)/2` for each adjoining tail. Draw position uniformly within the selected band. Draw W within `work_s` and L within `lunch_s`, consuming a draw even for identical endpoints. Location uses the existing lunch weights. These are independent of the six runtime streams and not keyframed. This mixture/order is A and fixed; small populations need not realize the exact probability shares. Without `office_day`, create no such stream and change no existing draw order.
4. Let A be absolute arrival, W work duration and L lunch duration. Final departure intent is A+W+L; set `depart:true` and a finite final anchor-goal `until_s` in simulation-relative seconds. Lunch starts at A+W/2 and ends L seconds later (midpoint A). The same L must define the scheduled lunch and the total shift; never draw or add a second unrelated duration.
5. Construct shift bounds before desk allocation so assigned/hot-desk decisions use the intended presence intervals. Keep the existing desk-selection rules. After desk placement is known, reserve lunch and create its event or exit/re-entry agenda. Outside lunch uses the existing labelled lunch-exit mechanism; inside lunch uses the existing lunch event. Existing location weights remain applicable; absent café falls back to the desk. If desk lunch has no target (a perch), use outside lunch and an explicit fallback warning (A), avoiding a new event destination contract. Silently adding a duration for an uncreated lunch is forbidden.
6. In this mode lunch participation is one reserved lunch per eligible actor. `parameters.office_day.lunch_s` owns duration; legacy lunch probability/start/duration distributions do not cancel, move or redraw it. Existing location weights still apply. Exclude a reserved lunch interval from meeting-participant eligibility, in addition to existing presence and overlapping-meeting checks. Do not discard lunch because a generated meeting overlaps it. Preserve meeting start/size rules and the existing insufficient-participant warning. Lunch's recorded outcome must remain truthful if routing or runtime conflict prevents completion; a planned duration is not proof of a completed activity.
7. Observation-window clipping does not change the full-clock schedule. A shift ending before the recording begins is not respawned. An arrival before the window with a still-active shift starts already present at the active anchor (A initialization), with no fabricated new entrance crossing. If an outside lunch spans recording start, keep the person outside until its scheduled return. A lunch already in progress has only its remaining interval simulated/recorded; do not restart a full L at time zero. Past lunch is not replayed. A shift/lunch that ends after the recording ends remains censored; do not shorten it, extend observation automatically, label window end as a departure, or invent future records. Describe pre-window presence as already present when recording began, and missing final exit as not observed.

Provide the pure exported helper `officeDaySchedule(config: RunConfig, actorId: number): OfficeDaySchedule | null`. It returns null when the setting is absent; otherwise it returns `{arrival_clock_s, work_s, lunch_s, lunch_start_clock_s, lunch_end_clock_s, departure_clock_s, lunch_location_u}` from the same fixed construction draws. The generator and persona reader use this helper; no UI sampling of the movement stream and no new record metadata are needed. The caller must still check shared eligibility for a generated office occupant or the scoped legacy office reception staff.

## UI and evidence

Show the applied work/lunch ranges and morning rush window in People & day and the report/summary. Explain the arrival mixture as a scenario assumption. The observation window remains a separate labelled value. Replace the current blanket “individual work-shift lengths are not constrained” message when this setting is active; retain that statement only for the legacy mode.

In the person's replay, report the recorded arrival, actual final exit if observed, and recorded lunch interval where present. Planned rules and observed moments must be distinct. Do not count an out-of-building lunch exit as the final departure. If the run stops first, say that departure was not observed. Cache/build identity must prevent old long-day recordings appearing as the corrected run. Update source scenario labels only when Run applies the new settings.

## Verification, separate from existing phase gates

Add non-gate regressions; do not rewrite existing gate fixtures or baseline hashes.

- `office_day.validates_stated_bounds`: missing/malformed/nonfinite/nonpositive/reversed pairs reject; invalid/non-nested arrival windows and shares reject; fixed duration pairs accept; omitted block remains absent.
- `office_day.arrivals_peak_in_requested_window`: deterministic multi-actor/multi-seed sample has the configured main concentration in 08:00–08:30, with nonzero early and late tails inside 07:00–09:30; sampling is independent of observation-window start.
- `office_day.bounds_each_generated_office_shift`: several seeds and arrivals have final scheduled elapsed time W+L, W ∈ [27000,28800], L ∈ [1800,3600], and elapsed ∈ [28800,32400]. Check a 07:00 fixture explicitly.
- `office_day.lunch_matches_added_duration`: actual planned lunch event or labelled out-of-building interval uses the same sampled L; in-room, café fallback, outside and no-desk cases do not add a phantom break.
- `office_day.meetings_respect_lunch_and_departure`: no generated meeting participant spans their reserved lunch or final scheduled departure; unavailable pools produce the existing warning.
- `office_day.scope_and_legacy_unchanged`: source absence preserves outputs; scripted people, residential people and appended populations are unaffected; changed office options do not introduce unrelated random-stream consumption.
- `office_day.reception_staff_share_bounded_day`: on an office plan, actual legacy reception staff have the same work/lunch/rush bounds, a real lunch and a finite final post deadline; target and point posts are covered. Check the recorded day for the actual ARCH540 reception staff. Non-office reception staff, explicitly scripted staff and appended public/residential staff retain their existing rules, and the absent-option staff output stays identical. The UI's eligibility agrees with the generator.
- `office_day.seeded_and_window_censored`: same input reproduces byte-identical output; matched plan variants preserve applicable sampled day lengths; morning/afternoon windows preserve full-clock slots, already-present/ongoing-lunch states and remaining lunch duration; a shorter recording does not create a false arrival or departure.
- Independent full-day replay on an actual office plan: inspect several people's arrival, lunch and final departure; verify the 07:00 person's final exit is around 15:00–16:00 plus recorded egress, and that the user is viewing the new build/configuration.

The builder chooses local helper/file structure. The individual work/lunch bounds, explicit scope, deterministic draw order, truthful recording and absence compatibility are not implementation discretion.
