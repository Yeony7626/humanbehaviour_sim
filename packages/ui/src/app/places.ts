/** The three places of the studio (owner 2026-11-03, Option A; docs/superpowers/specs/2026-11-03-navigation-design.md):
 *  what the plan does · maps · try a change. Pure: no React, no window. */

export type Place = 'read' | 'maps' | 'change';
export type MapId = 'walk' | 'doors' | 'stay' | 'crowded' | 'see' | 'day' | 'play';
export type ChangeMode = 'move' | 'compare' | 'draw';
export interface Where { place: Place; map: MapId | null; change: ChangeMode }
export interface MapCard { id: MapId; title: string; line: string; needs: 'run' | 'gaze' | 'none' }

/** Every map, named by the question it answers. */
export const MAP_CARDS: readonly MapCard[] = [
  { id: 'walk', title: 'Where do people walk?', line: 'Routes and how often each is used over the day.', needs: 'run' },
  { id: 'doors', title: 'Which doors carry the most people?', line: 'Door counts at the busiest hour, with clear widths.', needs: 'run' },
  { id: 'stay', title: 'Where do people stay?', line: 'Minutes spent per m², own desks included.', needs: 'run' },
  { id: 'crowded', title: 'Where is it crowded at the busiest hour?', line: 'How tightly people stand, A free to F jammed.', needs: 'run' },
  { id: 'see', title: 'What can people see, and who sees them?', line: 'Sightlines and where eyes fall on the floor.', needs: 'gaze' },
  { id: 'day', title: "Follow one person's day", line: 'Desk, meetings, coffee, lunch, WC, in order.', needs: 'run' },
  { id: 'play', title: 'Watch the day play', line: 'Everyone moving over the day, with a time slider.', needs: 'none' },
];
const MAP_IDS = new Set<string>(MAP_CARDS.map((c) => c.id));
const CHANGES = new Set<string>(['move', 'compare', 'draw']);

/** Old `?panel=` values (seven tabs) land in the matching place. */
const ALIAS: Record<string, { place: Place; map?: MapId; change?: ChangeMode }> = {
  read: { place: 'read' }, plan: { place: 'read' }, diagnosis: { place: 'read' },
  maps: { place: 'maps' }, flow: { place: 'maps', map: 'walk' }, gaze: { place: 'maps', map: 'see' }, replay: { place: 'maps', map: 'play' },
  change: { place: 'change' }, whatif: { place: 'change', change: 'move' }, ab: { place: 'change', change: 'compare' },
};

export function parsePlace(search: string, hasPartner: boolean): Where {
  const q = new URLSearchParams(search);
  const a = ALIAS[q.get('panel') ?? ''] ?? { place: 'read' as Place };
  const m = q.get('map'), c = q.get('change');
  const map = a.place !== 'maps' ? null : a.map ?? (m && MAP_IDS.has(m) ? (m as MapId) : null);
  let change: ChangeMode = a.change ?? (c && CHANGES.has(c) ? (c as ChangeMode) : 'move');
  if (change === 'compare' && !hasPartner) change = 'move';
  return { place: a.place, map, change };
}

export function placeQuery(w: Where): { panel: Place; map?: MapId; change?: ChangeMode } {
  return { panel: w.place, map: w.place === 'maps' && w.map ? w.map : undefined, change: w.place === 'change' ? w.change : undefined };
}

const PROBLEM_MAP: Record<string, MapId> = {
  held: 'walk', 'through-dwell': 'walk', pinch: 'walk', egress: 'walk', core: 'walk', far: 'walk', amenity: 'walk', encounter: 'walk',
  queue: 'crowded', 'vertical-wait': 'crowded', cafe: 'crowded', overfull: 'crowded',
  rooms: 'stay', exposed: 'see',
};
/** The map a finding's "See it on the map" opens; null = no link rather than a wrong one. */
export const mapForProblem = (kind: string): MapId | null => PROBLEM_MAP[kind] ?? null;

export interface MapViewSpec { view: 'flow' | 'gaze' | 'replay' | 'plan'; field?: 'los'; layer?: 'stay'; story?: true; peak?: true; callouts?: true }
const MAP_VIEW: Record<MapId, MapViewSpec> = {
  walk: { view: 'flow' }, doors: { view: 'flow', callouts: true }, stay: { view: 'plan', layer: 'stay' },
  crowded: { view: 'replay', field: 'los', peak: true }, see: { view: 'gaze' }, day: { view: 'plan', story: true }, play: { view: 'replay' },
};
/** The question tables (office programme: 1 core & vertical, 2 circulation sizing, 3 amenity & programme, 4 collaboration)
 *  folded under "numbers" in each open map. */
export const MAP_QUESTIONS: Record<MapId, (1 | 2 | 3 | 4)[]> = { walk: [1, 3], doors: [2], stay: [3], crowded: [2, 3], see: [4], day: [], play: [] };
/** The existing App view a map opens. */
export const mapView = (id: MapId): MapViewSpec => MAP_VIEW[id];

/** A pencil note opens the highest-ranked finding whose rooms include the note's room; null = the room card as before. */
export function noteToProblem(room: string, problems: readonly { id: string; rank: number; rooms?: readonly { id: string }[] }[]): string | null {
  let best: { id: string; rank: number } | null = null;
  for (const p of problems) if (p.rooms?.some((r) => r.id === room) && (!best || p.rank < best.rank)) best = p;
  return best?.id ?? null;
}

/** One model-notes line: the quiet plan's notes, then the findings' artefact notes, without repeats (case-insensitive). */
export function mergeModelNotes(quiet: readonly (readonly [string, string])[], findings: readonly string[]): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const t of [...quiet.map((q) => q[0]), ...findings]) { const k = t.trim().toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(t); } }
  return out;
}

export interface PlaceState { tab: 'review' | 'ab'; view: 'plan' | 'flow' | 'gaze' | 'replay' | 'whatif'; field?: 'los' | 'none'; peak?: true }
/** What a place shows, on first load and on every navigation alike (so a reloaded or shared URL shows what the card
 *  promised): the A/B tab only for compare; What-if once it has loaded, the plan until then; a map's own Replay field,
 *  and plain Replay ('none') otherwise so a crowding layer never sticks. */
export function placeState(w: Where, whatIfReady: boolean): PlaceState {
  if (w.place === 'change') return w.change === 'compare' ? { tab: 'ab', view: 'plan' } : { tab: 'review', view: whatIfReady ? 'whatif' : 'plan' };
  if (w.place === 'maps' && w.map) {
    const mv = mapView(w.map), s: PlaceState = { tab: 'review', view: mv.view };
    if (mv.view === 'replay') s.field = mv.field ?? 'none';
    if (mv.peak) s.peak = true;
    return s;
  }
  return { tab: 'review', view: 'plan' };
}
