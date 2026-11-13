# Confidence correction retest — material failures remain

Fresh actual build: 9e70ce2+dirty-b1007b0bd30e. Tested office-day Friday 50% attendance / 50% step-free, seed 1; and genuine pinch, 150 seconds, 100 scripted people, seed 1. No completed state or evidence was injected.

## PASS: applied bounded office explanation

Actual Q2 queue findings, reached through Maps → Crowding & queues → What this map shows, have confidence text matching the applied configuration: 7.5–8 hours of work, one 30–60 minute lunch, 70% arrival during 08:00–08:30 within 07:00–09:30, lunch halfway through work, eligible-worker scope and exclusions. The text explicitly calls these study assumptions. With 50% profile shares, standard door flow is 2 people/m/s, leaf-in-path flow takes precedence at 2.2, and the ceiling is 3.1. Geometry confidence stays separate. The downloaded report also matches. Evidence: live-config-and-confidence.json, applied-confidence-expanded.txt/.png, office-review.txt.

## FAIL: scripted behavior provenance

Open scene=pinch, seeds=1, then Results. Finding held-hold says its sourced behavior is driven by WC/café trip rates, dwell and lunch taken 90%, starting 12:15 for about 28 minutes. Finding queue-d-pinch additionally lists the lift model. The actual 100 explicit actors have two-point agendas, a 150-second recording, and no office_day setting. Generated office visits and lunch do not drive this scenario. This explains an actual result incorrectly; it is not presented as an unused parameter catalogue. Evidence: scripted-actual.json, scripted-results.txt/.png, scripted-queue-confidence.txt.

## FAIL: unsupported seated-person proposal rationale

On the same Results page, finding held-hold, option B proposes a clear 1.5–1.8 m walkway. Its hero and comparison narrative both say through-traffic stops clashing with seated people (estimated), although drawing facts show zero desk/seat destinations and the scripted agenda has no seating. Try a change correctly offered no validated adjustment for this finding in the earlier pass; Results retains the unsupported rationale.

## Scoring consequence

Current raw score: 8.9 (entry 1.9, language/provenance 1.5, changes 1.8, state 1.9, keyboard 1.8). Final score is capped at 8.0 for misleading evidence/design explanation. The prior provisional 9.3 is not a final passing verdict. Other completed matrices remain valid with their recorded build IDs and scopes. Final acceptance requires targeted scripted and bounded-office retests after correction. Browser is parked.

## To record in decisions.md

- nothing.
