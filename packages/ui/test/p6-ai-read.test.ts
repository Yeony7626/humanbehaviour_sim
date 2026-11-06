// P6 gate, "AI read at import" (owner 2026-11-04, "Yes, add AI read"; spec OK 2026-11-04, "Spec OK both, defaults"; spec
// §13 P6, §11.9, AI1–AI6 at the defaults; §12 "AI read" row: byte-identical / deep-equal). Lines here: ai_read.off_path_unchanged,
// ai_read.never_alters_geometry, ai_read.every_proposal_flagged_and_reviewable, ai_read.accepted_frozen_rerun_identical,
// ai_read.payload_limited. Fixtures: fixtures/ai-read/* (recorded responses) and fixtures/whole-building/native-capture.json
// meta.plan (the building draft). `fetch` is stubbed to throw in every test; no test needs a key or the network.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or fixtures/ai-read/*.
//
// API assumed (§11.9 names only the place, packages/ui/src/import/ai/*; every name below is the gate author's reading,
// recorded in the gate-author report). Module '../src/import/ai/index', loaded per test so each line fails on its own:
//   AI_READ_MODEL: string — the AI6 default model id, 'claude-opus-5-5'.
//   buildAiReadRequest(draft, { enabled: true, model }): a JSON-serialisable request (built, not sent) with `model`.
//   runAiRead(draft, { enabled, model }, send: (request) => Promise<string>): Promise<{ proposals, notes } | null> — null and
//     `send` never called when enabled is false (AI read off, AI3); otherwise one request, one `send`, then the parse below.
//     (`send` stands for the authenticated local-bridge call of AI1; the recorded response text is what it resolves to.)
//   parseAiReadResponse(draft, text, model): { proposals: AiProposal[], notes: { code, path?, reason }[] } with
//     AiProposal = { id, path, value, reason, evidence, model, state: 'open' } (§11.9 "Proposal"); a dropped proposal is a note
//     with code 'AI_PROPOSAL_REJECTED', its path and a reason; a malformed response is one note and no proposal.
//   applyAiDecisions(draft, proposals, decisions): NativeDraft — decisions[id] = { decision: 'accepted' | 'rejected' } |
//     { decision: 'edited', value }; decided values are written into their fields and every decided proposal into
//     native_source.ai_read as { id, path, proposed, reason, model, decision, final }; an undecided proposal stays open and
//     prepareNativeReview(draft) then returns no opened plan (it blocks the run as missing details do).
//   Recorded response wire shape (fixtures/ai-read/README.md): `text` = '{"proposals":[{id, path, value, reason, evidence}]}'.
//   Paths: 'rooms/<id>.<field>' with field tag | access | capacity | unit.bedrooms (§11.9 whitelist).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createSim, hashOf, loadPlan, type Plan } from '@behavior-sim/sim-core';
import { prepareNativeReview, readNativeDraft, type NativeDraft } from '../src/import/native/review';
import { exportPlanJson, importPlanText } from '../src/import/importPlan';

const FX = new URL('../../../fixtures/', import.meta.url);
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(rel, FX), 'utf8'));
const NC = fx('whole-building/native-capture.json');
const SEL: string = NC.meta.expected.selection;
const RESPONSES = ['valid', 'geometry-path', 'unknown-id', 'out-of-range', 'malformed'] as const;
const R = Object.fromEntries(RESPONSES.map((n) => [n, fx(`ai-read/${n}.json`)])) as Record<(typeof RESPONSES)[number], any>;
const FILE = 'whole-building fixture';
const AI_PATH = '../src/import/ai/index';
const draft0 = (): NativeDraft => readNativeDraft(structuredClone(NC.meta.plan), SEL);
/** The AI module; null when it does not exist yet. */
const loadAi = async (): Promise<any | null> => import(/* @vite-ignore */ AI_PATH).catch(() => null);
const needAi = async () => { const ai = await loadAi(); if (!ai) throw new Error('packages/ui/src/import/ai/index does not exist (§11.9 "Where")'); return ai; };
/** Value at a whitelisted path 'rooms/<id>.<a>.<b>' of a draft or plan. */
function at(d: any, path: string): unknown {
  const m = /^rooms\/([^.]+)\.(.+)$/.exec(path)!;
  let v: any = d.rooms.find((r: any) => r.id === m[1]);
  for (const k of m[2].split('.')) v = v?.[k];
  return v;
}
/** Everything AI read may never touch (§11.9 "Never"). */
const geometry = (d: NativeDraft) => ({
  polygons: d.rooms.map((r) => [r.id, r.level, r.polygon]), doors: d.doors, links: d.vertical_links, levels: d.levels,
  targets: d.targets, obstacles: d.obstacles, entrances: d.entrances, zones: d.zones, service_points: d.service_points,
});
const allAccepted = (ps: any[]) => Object.fromEntries(ps.map((p) => [p.id, { decision: 'accepted' }]));

let fetchCalls = 0;
beforeEach(() => {
  fetchCalls = 0;
  vi.stubGlobal('fetch', (..._a: unknown[]) => { fetchCalls++; throw new Error('network is not available in the AI read gate'); });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('P6 AI read at import (spec §13 P6 "AI read at import")', () => {
  it('ai_read.off_path_unchanged', async () => {
    const ai = await loadAi(); // a missing module is AI read off: the rules-only path is the only path
    const d0 = draft0();
    const rules = prepareNativeReview(structuredClone(d0), FILE);
    let sent = 0;
    let d1: NativeDraft = structuredClone(d0);
    if (ai) {
      const r = await ai.runAiRead(structuredClone(d0), { enabled: false, model: ai.AI_READ_MODEL }, async () => { sent++; throw new Error('no request may be sent with AI read off'); });
      expect(r, 'AI read off: no result').toBeNull();
      d1 = ai.applyAiDecisions(structuredClone(d0), [], {});
    }
    expect(d1, 'AI read off: the review draft is the rules-only draft').toEqual(d0);
    const off = prepareNativeReview(structuredClone(d1), FILE);
    expect(off.issues, 'AI read off: the same review issues').toEqual(rules.issues);
    expect(off.opened ? exportPlanJson(off.opened.rawPlan) : null, 'AI read off: the exported plan is byte-equal to the rules-only export').toBe(rules.opened ? exportPlanJson(rules.opened.rawPlan) : null);
    expect([sent, fetchCalls], 'AI read off: no request is built or sent').toEqual([0, 0]);
  });

  it('ai_read.never_alters_geometry', async () => {
    const ai = await needAi();
    const d0 = draft0(), before = geometry(d0);
    for (const name of RESPONSES) {
      const { proposals, notes } = ai.parseAiReadResponse(structuredClone(d0), R[name].text, ai.AI_READ_MODEL);
      if (name === 'malformed') {
        expect([proposals.length, notes.length], 'malformed response: one review note, no proposal').toEqual([0, R[name].meta.notes]);
        continue;
      }
      const sent = JSON.parse(R[name].text).proposals as any[];
      const rejected = notes.filter((n: any) => n.code === 'AI_PROPOSAL_REJECTED');
      expect(rejected.length, `${name}: AI_PROPOSAL_REJECTED notes`).toBe(R[name].meta.rejected ?? 0);
      for (const n of rejected) {
        expect(sent.map((p) => p.path), `${name}: the note names the proposal's path`).toContain(n.path);
        expect(typeof n.reason === 'string' && n.reason.length > 0, `${name}: the note gives a reason`).toBe(true);
      }
      expect(proposals.length + rejected.length, `${name}: every proposal is kept or dropped with a note`).toBe(sent.length);
      const after = ai.applyAiDecisions(structuredClone(d0), proposals, allAccepted(proposals));
      expect(geometry(after), `${name}: accept all leaves every polygon, segment, point, door, link, stop, level, target, fixture, obstacle and entrance`).toEqual(before);
    }
    expect(fetchCalls, 'no network').toBe(0);
  });

  it('ai_read.every_proposal_flagged_and_reviewable', async () => {
    const ai = await needAi();
    const d0 = draft0();
    const { proposals } = ai.parseAiReadResponse(structuredClone(d0), R.valid.text, ai.AI_READ_MODEL);
    const sent = JSON.parse(R.valid.text).proposals as any[];
    expect(proposals.map((p: any) => p.id).sort(), 'each valid proposal appears once').toEqual(sent.map((p) => p.id).sort());
    for (const s of sent) {
      const p = proposals.find((x: any) => x.id === s.id);
      expect({ path: p.path, value: p.value, reason: p.reason, evidence: p.evidence, model: p.model, state: p.state }, `${s.id}: open, with its value, reason and evidence`)
        .toEqual({ path: s.path, value: s.value, reason: s.reason, evidence: s.evidence, model: ai.AI_READ_MODEL, state: 'open' });
    }
    // Accept, edit and reject each set the field as stated; reject keeps the rules-only value.
    for (const s of sent) {
      const accepted = ai.applyAiDecisions(structuredClone(d0), proposals, { [s.id]: { decision: 'accepted' } });
      expect(at(accepted, s.path), `${s.id} accepted: ${s.path} = the proposed value`).toEqual(s.value);
      const editValue = s.path.endsWith('.tag') ? 'open-plan' : s.path.endsWith('.access') ? 'occupant' : 7;
      const edited = ai.applyAiDecisions(structuredClone(d0), proposals, { [s.id]: { decision: 'edited', value: editValue } });
      expect(at(edited, s.path), `${s.id} edited: ${s.path} = the user's value`).toEqual(editValue);
      const rejected = ai.applyAiDecisions(structuredClone(d0), proposals, { [s.id]: { decision: 'rejected' } });
      expect(at(rejected, s.path), `${s.id} rejected: ${s.path} = the rules-only value`).toEqual(at(d0, s.path));
    }
    // An open proposal blocks the run; with every proposal decided the review opens.
    const open = prepareNativeReview(ai.applyAiDecisions(structuredClone(d0), proposals, {}), FILE);
    expect(open.opened, 'every proposal open: the run is blocked').toBeNull();
    expect(open.issues.length, 'every proposal open: a review issue').toBeGreaterThan(0);
    const oneOpen = { ...R.valid.meta.decisions }; delete oneOpen[sent[0].id];
    expect(prepareNativeReview(ai.applyAiDecisions(structuredClone(d0), proposals, oneOpen), FILE).opened, `${sent[0].id} still open: the run is blocked`).toBeNull();
    expect(prepareNativeReview(ai.applyAiDecisions(structuredClone(d0), proposals, structuredClone(R.valid.meta.decisions)), FILE).opened, 'every proposal decided: the review opens').not.toBeNull();
    expect(fetchCalls, 'no network').toBe(0);
  });

  it('ai_read.accepted_frozen_rerun_identical', { timeout: 600_000 }, async () => {
    const ai = await needAi();
    const d0 = draft0();
    let sent = 0;
    const read = await ai.runAiRead(structuredClone(d0), { enabled: true, model: ai.AI_READ_MODEL }, async () => { sent++; return R.valid.text; });
    expect(sent, 'one request per import (AI4)').toBe(1);
    const decided = ai.applyAiDecisions(structuredClone(d0), read.proposals, structuredClone(R.valid.meta.decisions));
    const ready = prepareNativeReview(decided, FILE);
    expect(ready.opened, 'decided: the review opens').not.toBeNull();
    const exported = exportPlanJson(ready.opened!.rawPlan), file = JSON.parse(exported);
    // The exported plan holds the final values and native_source.ai_read with every record and decision.
    // Amended 2026-11-06, (c) (owner, "Yes, all five"; D2): a final on a kept room is read from the exported `rooms`; a final on
    // a W11 context room (listed in native_source.residential_context.rooms, absent from `rooms`) from its ai_read record.
    const ctxIds = new Set<string>(((file.native_source?.residential_context?.rooms ?? []) as any[]).map((r) => r.id));
    const exportedIds = new Set<string>((file.rooms as any[]).map((r) => r.id));
    const branch: Record<string, 'rooms' | 'context'> = {};
    for (const [path, v] of Object.entries<any>(R.valid.meta.finals)) {
      const id = /^rooms\/([^.]+)\./.exec(path)?.[1] ?? '';
      if (exportedIds.has(id)) { branch[id] = 'rooms'; expect(at(file, path), `exported ${path} (${R.valid.meta.finals_why})`).toEqual(v); continue; }
      expect(ctxIds.has(id), `${path}: ${id} is in the exported rooms or in native_source.residential_context.rooms`).toBe(true);
      branch[id] = 'context';
      expect(exportedIds.has(id), `${path}: rooms holds no room ${id}`).toBe(false);
      const rec = (file.native_source?.ai_read ?? []).find((r: any) => r.path === path);
      expect(rec?.final, `${path}: the ai_read record's final (${R.valid.meta.finals_why})`).toEqual(v);
    }
    expect(branch, 'native-capture.json: u301 and u205 are W11 context rooms, w2-office and b-retail kept').toEqual({ 'w2-office': 'rooms', u301: 'context', u205: 'context', 'b-retail': 'rooms' });
    const recs = file.native_source?.ai_read;
    expect(Array.isArray(recs), 'native_source.ai_read is written').toBe(true);
    const want = (JSON.parse(R.valid.text).proposals as any[]).map((p) => ({
      id: p.id, path: p.path, proposed: p.value, reason: p.reason, model: ai.AI_READ_MODEL,
      decision: R.valid.meta.decisions[p.id].decision, final: R.valid.meta.finals[p.path],
    }));
    const pick = (r: any) => ({ id: r.id, path: r.path, proposed: r.proposed, reason: r.reason, model: r.model, decision: r.decision, final: r.final });
    expect([...recs].map(pick).sort((a, b) => a.id.localeCompare(b.id)), 'every record and decision').toEqual(want.sort((a, b) => a.id.localeCompare(b.id)));
    // Reloading gives the same plan.hash; a seed-1, 1 h run from the reload is byte-identical to the run before export.
    const reload = importPlanText(exported);
    expect(reload.ok, 'the exported plan reloads').toBe(true);
    if (!reload.ok) return;
    expect(reload.hash, 'reload: same plan.hash').toBe(ready.opened!.hash);
    expect(hashOf(loadPlan(JSON.parse(exported)) as Plan), 'reload through loadPlan: same plan.hash').toBe(ready.opened!.hash);
    const cfg = { preset: 'office', run: { seed: 1, duration_s: 3600 } } as any;
    const a = createSim(ready.opened!.plan, cfg), b = createSim(reload.plan, cfg);
    while (!a.done) a.step();
    while (!b.done) b.step();
    expect(Buffer.compare(Buffer.from(b.log.bytes()), Buffer.from(a.log.bytes())), 'frames: run from the reload vs the run before export').toBe(0);
    expect(Buffer.compare(Buffer.from(JSON.stringify(b.events)), Buffer.from(JSON.stringify(a.events))), 'events: run from the reload vs the run before export').toBe(0);
    expect([sent, fetchCalls], 'export, reload and re-run build no request').toEqual([1, 0]);
  });

  it('ai_read.payload_limited', async () => {
    // packages/sim-core/src imports nothing from ui/src/import/ai/* and contains no fetch (checked first: it holds today).
    const core = new URL('../../sim-core/src/', import.meta.url);
    const walk = (u: URL): URL[] => readdirSync(u).flatMap((n) => { const c = new URL(n, u); return statSync(c).isDirectory() ? walk(new URL(n + '/', u)) : /\.ts$/.test(n) ? [c] : []; });
    for (const f of walk(core)) {
      const src = readFileSync(f, 'utf8');
      expect(/\bfetch\s*\(/.test(src), `${f.pathname}: no fetch in sim-core`).toBe(false);
      expect(/import\/ai\b|ui\/src\/import\/ai/.test(src), `${f.pathname}: no import from ui/src/import/ai`).toBe(false);
    }
    const ai = await needAi();
    const d0 = draft0();
    expect(ai.AI_READ_MODEL, 'AI6 default model id').toBe('claude-opus-5-5');
    const req = ai.buildAiReadRequest(structuredClone(d0), { enabled: true, model: ai.AI_READ_MODEL });
    expect(req.model, 'the request carries the AI6 model id').toBe('claude-opus-5-5');
    const text = JSON.stringify(req);
    // No number pair that is a coordinate of the plan (polygons, segments, points, stops, targets, obstacles).
    const coords = new Set<string>();
    const add = (p: unknown) => { if (Array.isArray(p) && p.length >= 2 && typeof p[0] === 'number' && typeof p[1] === 'number') coords.add(`${+p[0]},${+p[1]}`); };
    for (const r of d0.rooms) r.polygon.forEach(add);
    for (const o of d0.obstacles) (o.polygon ?? o.segment ?? []).forEach(add);
    for (const d of d0.doors) d.segment.forEach(add);
    for (const l of d0.vertical_links) l.stops.forEach((s) => add(s.point));
    for (const t of d0.targets) add(t.point);
    const found: string[] = [];
    const scan = (v: unknown) => {
      if (Array.isArray(v)) {
        for (let i = 0; i + 1 < v.length; i++) if (typeof v[i] === 'number' && typeof v[i + 1] === 'number' && coords.has(`${+v[i]},${+v[i + 1]}`)) found.push(`[${v[i]}, ${v[i + 1]}]`);
        v.forEach(scan);
      } else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if (typeof o.x === 'number' && typeof o.y === 'number' && coords.has(`${o.x},${o.y}`)) found.push(`{x: ${o.x}, y: ${o.y}}`);
        Object.values(o).forEach(scan);
      } else if (typeof v === 'string') {
        for (const m of v.matchAll(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/g)) if (coords.has(`${+m[1]},${+m[2]}`)) found.push(`"${m[0]}"`);
      }
    };
    scan(req);
    expect(found, 'no number pair in the request is a plan coordinate').toEqual([]);
    // Only the AI2 fields: no geometry key, no file, path or document name.
    const keys = new Set<string>();
    const keysOf = (v: unknown) => { if (Array.isArray(v)) v.forEach(keysOf); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { keys.add(k); keysOf(x); } };
    keysOf(req);
    for (const k of ['polygon', 'segment', 'point', 'points', 'cutout', 'bounds', 'stops', 'loops', 'triangles']) expect(keys.has(k), `no "${k}" in the request`).toBe(false);
    for (const s of ['Whole building fixture.rvt', 'Whole building fixture', NC.document.id, NC.persistentProjectId]) expect(text.includes(s), `the request does not name the document (${s})`).toBe(false);
    expect(/[A-Za-z]:\\\\|\.rvt\b|\.3dm\b/.test(text), 'no file or path').toBe(false);
    // The AI2 fields are there: room names, level names, door ids with the rooms they join.
    for (const r of NC.rooms as any[]) expect(text.includes(r.name), `room name ${r.name}`).toBe(true);
    for (const l of NC.meta.plan.levels as any[]) expect(text.includes(l.name.split(' · ')[0]), `level name ${l.name}`).toBe(true);
    for (const d of d0.doors) expect(text.includes(d.id), `door ${d.id}`).toBe(true);
    expect(fetchCalls, 'building the request sends nothing').toBe(0);
  });
});
