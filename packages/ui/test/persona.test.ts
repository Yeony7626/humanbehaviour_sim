import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createStreams, generatePopulation, loadPlan, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { workspaceConfig } from '../src/app/workspace/settings';
import { buildBrief, filterStories, groupCandidates, momentIndex, playbackSpan, poseAt, routeCounts } from '../src/app/persona/data';
import { roster } from '../src/app/quiet/stories';
import type { RunSession } from '../src/app/session';
import type { Story, StoryCtx } from '../src/app/quiet/stories';

const plan = loadPlan(JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'))) as Plan;
const story = (id: number, trips: number, room?: string, role?: Story['role']): Story => ({ id, trips, role, desk: room ? { target: 'desk', room } : undefined, lines: [], visited: [], through: [], walked_m: 0, waited_s: 0, chance: 0, planned: 0, hook: '', shows: '' });
const ctx = { plan, log: new Map(), walked: new Map(), duration_s: 600 } as StoryCtx;

describe('recorded persona evidence', () => {
  it('groups by observed workplace, not an invented personality, and picks a stable median person', () => {
    const open = plan.rooms.find(r => r.tag === 'open-plan')!, privateRoom = plan.rooms.find(r => r.tag === 'cellular')!;
    const stories = [story(7, 10, open.id), story(3, 2, open.id), story(5, 6, open.id), story(2, 6, open.id), story(4, 2, privateRoom.id), story(8, 1, undefined, 'visitor')];
    const groups = groupCandidates(ctx, stories);
    expect(groups.find(g => g.key === 'open')).toMatchObject({ count: 4, story: { id: 2 } });
    expect(groups.find(g => g.key === 'private')?.story.id).toBe(4);
    expect(groups.find(g => g.key === 'visitor')?.story.id).toBe(8);
    expect(groupCandidates(ctx, [...stories].reverse())).toEqual(groups);
    expect(filterStories(ctx, stories, { search: open.id, group: 'open', route: '' }).map(s => s.id)).toEqual([7, 3, 5, 2]);
    expect(new Set(groups.map(g => g.story.id)).size).toBe(stories.length);
    expect(groupCandidates(ctx, [])).toEqual([]);
  });
  it('offers up to eight unique recorded people spanning route needs, roles and contrasting trips', () => {
    const stories = Array.from({ length: 12 }, (_, id) => story(id, id, undefined, id === 11 ? 'staff' : 'visitor'));
    const context = { ...ctx, people: stories.map(s => ({ id: s.id, stepFreeRequired: s.id === 10 })) };
    const candidates = groupCandidates(context, stories);
    expect(candidates).toHaveLength(8);
    expect(new Set(candidates.map(c => c.story.id)).size).toBe(8);
    expect(candidates.some(c => c.story.id === 10)).toBe(true);
    expect(candidates.some(c => c.story.id === 11)).toBe(true);
    expect(candidates.some(c => c.story.id === 0)).toBe(true);
    expect(groupCandidates(context, [...stories].reverse())).toEqual(candidates);
    expect(filterStories(context, stories, { search: 'Person 10', group: '', route: 'step-free' }).map(s => s.id)).toEqual([10]);
    expect(filterStories(context, stories, { search: 'Person 1', group: '', route: '' }).map(s => s.id)).toEqual([1]);
    expect(filterStories(context, stories, { search: '', group: 'staff', route: 'step-free' })).toEqual([]);
    expect(routeCounts(context, stories.filter(s => s.id !== 10))).toEqual({ configured: 1, recorded: 0 });
  });
  it('retains actual route flags without turning an impairment flag into a lift-only identity', () => {
    const config = resolveConfig({ run: { seed: 1 }, parameters: { vertical: { stair_share: { impaired_always_lift: false } } }, population: { actors: [
      { arrive_s: 0, agenda: [], impaired: true }, { arrive_s: 0, agenda: [], always_lift: true },
    ] } });
    expect(roster(plan, config)).toMatchObject([{ impaired: true, always_lift: false, stepFreeRequired: false }, { impaired: false, always_lift: true, stepFreeRequired: true }]);
  });
  it('does not relabel public customers/staff or appended residential visitors as profile-covered people', () => {
    const raw = JSON.parse(readFileSync(new URL('../../../fixtures/whole-building/mixed-small.json', import.meta.url), 'utf8'));
    const mixed = loadPlan(raw) as Plan;
    const config = resolveConfig(workspaceConfig(raw.meta.configs.base, { stepFree: 1 }));
    const actors = generatePopulation(mixed, config, createStreams(config.run.seed)).actors;
    const people = roster(mixed, config);
    const customers = actors.flatMap((actor, id) => actor.role === 'customer' ? [id] : []);
    const publicStaff = actors.flatMap((actor, id) => actor.role === 'staff' && actor.anchor ? [id] : []);
    const residentialVisitors = actors.flatMap((actor, id) => actor.role === 'visitor' && actor.activity ? [id] : []);
    expect(customers.length).toBeGreaterThan(0); expect(publicStaff.length).toBeGreaterThan(0); expect(residentialVisitors.length).toBeGreaterThan(0);
    for (const id of [...customers, ...publicStaff, ...residentialVisitors]) expect(people[id].stepFreeRequired).toBe(false);
    expect(people.some(person => person.role === 'occupant' && person.stepFreeRequired)).toBe(true);
  });
  it('counts only recorded people, deduplicates meetings, restores timed desk returns, and includes the last dwell', () => {
    const desk = plan.targets.find(t => t.type === 'desk')!;
    const cfg = resolveConfig({ run: { seed: 1, duration_s: 600 }, population: { actors: [{ arrive_s: 0, agenda: [{ target: desk.id }] }, { arrive_s: 0, agenda: [{ target: desk.id }] }] } });
    const session = { plan, resolved: cfg, levels: [], trajectories: null,
      series: [{ t_s: 50, byState: [500, 1, 0] }, { t_s: 60, byState: [400, 0, 1] }],
      events: [
        { kind: 'dwell', actor: 0, target: desk.id, room: desk.room, posture: 'sitting', t0: 10, t1: 40 },
        { kind: 'dwell', actor: 0, target: desk.id, room: desk.room, posture: 'sitting', t0: 70, t1: 550 },
        { kind: 'event', event_kind: 'meeting', event_id: 'm1', participants: [0], t0: 40, t1: 60, space: desk.room },
        { kind: 'event', event_kind: 'meeting', event_id: 'm1', participants: [0], t0: 40, t1: 60, space: desk.room },
        { kind: 'event', event_kind: 'meeting', event_id: 'cancelled', participants: [], dropped: 'too_few', t0: 50, t1: 60, space: desk.room },
      ] } as unknown as RunSession;
    const brief = buildBrief(session);
    expect(brief).toMatchObject({ people: 1, atDesks: 1, meetings: 1, peak: 1, peakTime: 50 });
    expect(brief.stories[0].lines.filter(l => l.kind === 'desk').map(l => l.t)).toEqual([10, 70]);
    expect(playbackSpan(brief.ctx, brief.stories[0])).toEqual([10, 550]);
  });
  it('never substitutes a different person for an absent or vertically travelling selection', () => {
    const frame = [20, 2, 1, 2, 0, 0, 0.3, 1, 5, 6, 1, 0, 1.2, 6];
    expect(poseAt(frame, 1)).toMatchObject({ id: 1, x: 5, y: 6, level: 1, state: 6 });
    for (const state of [0, 4, 5, 8]) { frame[13] = state; expect(poseAt(frame, 1)).toBeNull(); }
    expect(poseAt(frame, 7)).toBeNull(); expect(poseAt(frame, -1)).toBeNull();
    expect(poseAt([], 0)).toBeNull();
  });
  it('does not make a candidate from a cancelled meeting or a scheduled participant without presence evidence', () => {
    const desk = plan.targets.find(t => t.type === 'desk')!;
    const resolved = resolveConfig({ run: { seed: 1 }, population: { actors: [{ arrive_s: 0, agenda: [{ target: desk.id }] }] } });
    for (const dropped of ['too_few', undefined]) {
      const s = { plan, resolved, levels: [], trajectories: null, series: [], events: [{ kind: 'event', event_kind: 'meeting', event_id: 'cancelled', participants: [0], dropped, t0: 10, t1: 30, space: desk.room }] } as unknown as RunSession;
      expect(buildBrief(s).people).toBe(0);
      expect(buildBrief(s).candidates).toEqual([]);
    }
  });
  it('keeps the timeline on the latest recorded moment at the replay clock', () => {
    const s = { ...story(1, 2), lines: [{ t: 10 }, { t: 30 }, { t: 40 }] } as Story;
    expect(momentIndex(s, 0)).toBe(-1); expect(momentIndex(s, 39)).toBe(1); expect(momentIndex(s, 40)).toBe(2);
  });
});

