import type { RunSession } from '../session';
import { dayStory, indexLog, prose, roster, walkedBy, type Story, type StoryCtx } from '../quiet/stories';
import { throughPasses } from '../quiet/derive';
import { hhmm } from '../../charts/core';

export interface Candidate { key: string; title: string; count: number; story: Story }
export interface Brief { people: number; atDesks: number; peak: number; peakTime: number; meetings: number; candidates: Candidate[]; stories: Story[]; ctx: StoryCtx }
export interface PersonFilters { search: string; group: string; route: '' | 'step-free' | 'other' }
export const stepFreeRequired = (ctx: StoryCtx, id: number) => !!ctx.people?.find(person => person.id === id)?.stepFreeRequired;
export function routeCounts(ctx: StoryCtx, stories: Story[]): { configured: number; recorded: number } {
  return { configured: (ctx.people ?? []).filter(person => person.stepFreeRequired).length, recorded: stories.filter(story => stepFreeRequired(ctx, story.id)).length };
}
export function filterStories(ctx: StoryCtx, stories: Story[], filters: PersonFilters): Story[] {
  const query = filters.search.trim().toLocaleLowerCase();
  const personNumber = query.match(/^(?:person\s*)?(\d+)$/);
  return stories.filter(story => {
    const [group, title] = candidateGroup(ctx, story), stepFree = stepFreeRequired(ctx, story.id);
    const rooms = new Set([story.desk?.room, ...(story.visited ?? []), ...story.lines.map(line => line.room)].filter((id): id is string => !!id));
    const searchable = [`Person ${story.id}`, title, story.role ?? '', ...[...rooms].map(id => `${id} ${prose(ctx.plan, id)}`)].join(' ').toLocaleLowerCase();
    return (!query || (personNumber ? story.id === Number(personNumber[1]) : searchable.includes(query))) && (!filters.group || group === filters.group) && (!filters.route || stepFree === (filters.route === 'step-free'));
  });
}

export function candidateGroup(ctx: StoryCtx, s: Story): [string, string] {
  if (s.role === 'visitor') return ['visitor', 'A visitor'];
  if (s.role === 'customer') return ['customer', 'A customer'];
  if (s.role === 'staff') return ['staff', 'A staff member'];
  const room = ctx.plan.rooms.find(r => r.id === s.desk?.room);
  if (room?.tag === 'open-plan') return ['open', 'An open-office worker'];
  if (room?.tag === 'cellular') return ['private', 'A private-office worker'];
  if (ctx.log.get(s.id)?.dwell.some(d => ctx.plan.rooms.some(r => r.id === d.room && r.tag === 'unit'))) return ['resident', 'A resident'];
  return s.desk ? ['desk', 'A desk-based worker'] : ['other', 'Another person using this space'];
}

/** Real representatives first, then route contrasts and differing trip counts. Never synthesize a person. */
export function groupCandidates(ctx: StoryCtx, stories: Story[]): Candidate[] {
  const groups = new Map<string, { title: string; stories: Story[] }>();
  for (const s of stories) {
    const [key, title] = candidateGroup(ctx, s);
    if (!groups.has(key)) groups.set(key, { title, stories: [] });
    groups.get(key)!.stories.push(s);
  }
  const ordered = [...groups].sort(([a], [b]) => a.localeCompare(b));
  const candidates: Candidate[] = [], selected = new Set<number>();
  const add = (key: string, g: { title: string; stories: Story[] }, story: Story) => {
    if (candidates.length >= 8 || selected.has(story.id)) return;
    candidates.push({ key: candidates.some(c => c.key === key) ? `${key}-${story.id}` : key, title: g.title, count: g.stories.length, story }); selected.add(story.id);
  };
  for (const [key, g] of ordered) {
    const sorted = [...g.stories].sort((a, b) => a.trips - b.trips || a.id - b.id);
    const median = sorted[Math.floor((sorted.length - 1) / 2)].trips;
    const story = [...sorted].sort((a, b) => Math.abs(a.trips - median) - Math.abs(b.trips - median) || a.id - b.id)[0];
    add(key, g, story);
  }
  if (candidates.length === 8 && !candidates.some(c => stepFreeRequired(ctx, c.story.id))) {
    const contrast = [...stories].filter(s => stepFreeRequired(ctx, s.id)).sort((a, b) => a.id - b.id)[0];
    if (contrast) {
      const at = candidates.findIndex(c => candidateGroup(ctx, c.story)[0] === candidateGroup(ctx, contrast)[0]);
      selected.delete(candidates[at].story.id); candidates[at] = { ...candidates[at], story: contrast }; selected.add(contrast.id);
    }
  }
  for (const [key, g] of ordered) for (const needs of [true, false]) {
    if (candidates.some(c => candidateGroup(ctx, c.story)[0] === key && stepFreeRequired(ctx, c.story.id) === needs)) continue;
    const contrast = [...g.stories].filter(s => stepFreeRequired(ctx, s.id) === needs).sort((a, b) => a.id - b.id)[0];
    if (contrast) add(key, g, contrast);
  }
  while (candidates.length < Math.min(8, stories.length)) {
    const next = stories.filter(s => !selected.has(s.id)).sort((a, b) => {
      const distance = (s: Story) => Math.min(...candidates.map(c => Math.abs(c.story.trips - s.trips)));
      return distance(b) - distance(a) || a.id - b.id;
    })[0];
    if (!next) break;
    const [key] = candidateGroup(ctx, next); add(key, groups.get(key)!, next);
  }
  return candidates;
}

export function buildBrief(session: RunSession): Brief {
  const { plan, resolved: cfg, events } = session;
  const people = roster(plan, cfg), log = indexLog(events.filter(e => !(e.kind === 'event' && 'dropped' in e && e.dropped)));
  const walked = session.trajectories ? walkedBy(session.trajectories) : new Map();
  const ctx: StoryCtx = { plan, start_s: cfg.scenario.window.start_s, duration_s: cfg.run.duration_s ?? 43200, levels: session.levels, people, log, walked, throughBy: throughPasses(plan, events).byPerson };
  const present = new Set([...walked.keys(), ...[...log].filter(([, p]) => p.dwell.length || p.queue.length || p.enc.length).map(([id]) => id)]);
  const stories = people.filter(p => present.has(p.id)).map(p => {
    const s = dayStory(ctx, p.id);
    // The prose reader folds returns to a desk; a replay needs every timed return.
    if (s.desk) for (const d of log.get(p.id)?.dwell ?? []) {
      const lunch = (log.get(p.id)?.ev ?? []).some(event => event.event_kind === 'lunch' && !event.dropped && event.space === d.room && d.t0 >= event.t0 && d.t0 < event.t1);
      if (d.target === s.desk.target && !lunch && !s.lines.some(l => l.kind === 'desk' && l.t === d.t0)) s.lines.push({ t: d.t0, clock: hhmm(ctx.start_s + d.t0), kind: 'desk', text: 'Back at the desk.', room: d.room });
    }
    s.lines.sort((a, b) => a.t - b.t);
    return s;
  });
  const peak = session.series.reduce((best, s) => {
    const n = s.byState.reduce((a, b, i) => a + (i === 0 ? 0 : b), 0);
    return n > best.n ? { n, t: s.t_s } : best;
  }, { n: 0, t: 0 });
  const meetings = new Set(events.filter(e => e.kind === 'event' && e.event_kind === 'meeting' && !('dropped' in e && e.dropped)).map(e => e.kind === 'event' ? e.event_id : ''));
  return { people: stories.length, atDesks: stories.filter(s => s.desk).length, peak: peak.n, peakTime: peak.t, meetings: meetings.size, candidates: groupCandidates(ctx, stories), stories, ctx };
}

export interface Pose { id: number; x: number; y: number; level: number; heading: number; state: number }
/** The actual selected actor only. No camera substitution when they leave or travel vertically. */
export function poseAt(frame: ArrayLike<number>, id: number): Pose | null {
  const o = 2 + id * 6;
  if (!Number.isInteger(id) || id < 0 || o + 5 >= frame.length) return null;
  const state = frame[o + 5], level = frame[o + 2];
  if (state <= 0 || state === 4 || state === 5 || state === 8 || !Number.isFinite(frame[o]) || !Number.isFinite(frame[o + 1]) || !Number.isFinite(frame[o + 4]) || !Number.isInteger(level) || level < 0) return null;
  return { id, x: frame[o], y: frame[o + 1], level, heading: frame[o + 4], state };
}

export function momentIndex(story: Story, time: number): number {
  let index = -1;
  for (let i = 0; i < story.lines.length && story.lines[i].t <= time + 0.001; i++) index = i;
  return index;
}

/** Include the final stay, even when the last event line is only its start. */
export function playbackSpan(ctx: StoryCtx, s: Story): [number, number] {
  const walked = ctx.walked.get(s.id), dwell = ctx.log.get(s.id)?.dwell ?? [];
  const first = Math.max(0, Math.min(walked?.first ?? Infinity, s.lines[0]?.t ?? Infinity));
  const last = Math.min(ctx.duration_s, Math.max(walked?.last ?? 0, s.lines.at(-1)?.t ?? 0, ...dwell.map(d => d.t1)));
  return [Number.isFinite(first) ? first : 0, last];
}
