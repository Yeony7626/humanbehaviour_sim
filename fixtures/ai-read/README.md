# AI read gate fixtures (spec §13 P6 "AI read at import", §11.9)

Gate-author fixtures (test agent, 2026-11-04) for `packages/ui/test/p6-ai-read.test.ts`. The coding agent may not edit
them. No test needs a key or the network: `fetch` is stubbed to throw, and the bridge call is a test function that resolves
to the recorded `text`.

Each file is `{ meta, text }`. `text` is the model's response body, recorded verbatim. Wire shape (gate-author reading, A;
§11.9 gives the proposal fields, not the transport): `{"proposals": [{ "id", "path", "value", "reason", "evidence": [native
ids] }]}`; the `model` of a proposal is the request's model (AI6), recorded by the UI.

| file | case | expected (`meta`) |
|---|---|---|
| `valid.json` | four whitelisted proposals on `native-capture.json` `meta.plan` | all open; decisions and final values in `meta` |
| `geometry-path.json` | polygon, stops, door segment, level elevation, target point | 5 × `AI_PROPOSAL_REJECTED` |
| `unknown-id.json` | a room id not in the plan | 1 × `AI_PROPOSAL_REJECTED` |
| `out-of-range.json` | bedrooms −2, tag "spaceship", capacity 2.5, access "everyone" | 4 × `AI_PROPOSAL_REJECTED` |
| `malformed.json` | text cut off mid-proposal (not JSON) | one review note, no proposal |

The draft is `fixtures/whole-building/native-capture.json` `meta.plan` (coordinates offset by (100, 200) m so that no plan
coordinate pair equals an elevation, area or count pair in a request).
