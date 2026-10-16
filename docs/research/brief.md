# Phase 0 — Design brief (working document)

Status: criteria written · Researcher A pending · Researcher B pending · Decision pending · Critic pending · Owner approval pending

## 0. Decision criteria (owner: Yeony — written before any paper is read)

An approach passes if it:

1. covers all five goals: speed · dwell · path choice · programme-driven behaviour · interactions;
2. can be built as a browser tool (TypeScript, Web Worker sim core) by a coding agent in a reasonable time;
3. has a credible validation path a designer can execute (count sheet in one reference building + face-validation);
4. stays legible to a designer (inputs they can supply, outputs they trust — the observational study speaks to this);
5. takes its inputs from a Rhino / massing-tool plan export (plan.json).

Researcher A may propose revisions to these criteria from the observational study; the owner accepts or rejects them.

## 1. Researcher A — paper comparison table

| Template row | Observational study | Computational framework | Actor profiling |
|---|---|---|---|
| Core abstraction (actor · event · space · narrative) | | | |
| Inputs required | | | |
| Outputs produced | | | |
| Validation method and result | | | |
| Metrics reported | | | |
| How interaction / encounter is defined | | | |
| What is left unsolved | | | |
| Borrowable directly | | | |
| Inspiring only | | | |

### Questions for Researcher B (3–7, bounded)

## 2. Researcher B — answers with sources

- Q1 parameter data the papers model but do not quantify (dwell by programme, walking speed, encounter distance):
- Q2 open code implementing these frameworks:
- Q3 what citing literature has done since:
- Q4 what observed data a designer can realistically collect (validation data):
- Q5 how the framework resolves event conflicts:
- Q6 how spaces are represented (semantic zones vs geometry):
- Q7 what validation the papers actually performed:
- Outputs: parameter table with sources · code / tool list · gap list · candidate validation datasets

## 3. Decision maker — scoring

| Criterion | Event / narrative | Crowd-dynamics | Hybrid (default) |
|---|---|---|---|
| 1 five goals | | | |
| 2 buildable | | | |
| 3 validation path | | | |
| 4 designer-legible | | | |
| 5 Rhino inputs | | | |

Decision: confirm / reject default hybrid — reason —
Gaps sent back to Researcher B (if any):

## 4. Critic

Arguments against the chosen approach:
Claims that do not trace to a source or a stated assumption:
Goals not answered:
Verdict: holds / does not hold — named issues:

## 5. The one-page brief (final)

- Backbone paradigm:
- What is borrowed from each paper:
- Parameter table with sources (speeds, density→speed, door/stair/elevator capacities, dwell distributions, encounter r and T):
- Room-semantic vocabulary (programme tags, access classes, zone tags, building-type presets):
- Encounter definition (planned / chance / co-presence):
- Metric list (static plan metrics, simulated metrics, residential metrics):
- Known gaps and how each is handled:
- Validation plan: three tiers, observation protocol (count sheet, 3 windows × 2 days), tolerances per metric:
- Residential note: chance encounters in corridors ≈ 0 by design; co-presence is the corridor metric.

Owner approval: ☐ brief OK (date)
