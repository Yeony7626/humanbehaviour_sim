import { describe, expect, it } from 'vitest';
import { MAP_CARDS, MAP_QUESTIONS, mapForProblem, mapView, parsePlace, placeQuery, placeState } from '../src/app/places';

describe('parsePlace: three places, old ?panel values as aliases', () => {
  const cases: [string, boolean, string, string | null, string][] = [
    ['', false, 'read', null, 'move'],
    ['?panel=plan', false, 'read', null, 'move'],
    ['?panel=diagnosis', false, 'read', null, 'move'],
    ['?panel=1', false, 'read', null, 'move'],
    ['?panel=read', false, 'read', null, 'move'],
    ['?panel=flow', false, 'maps', 'walk', 'move'],
    ['?panel=gaze', false, 'maps', 'see', 'move'],
    ['?panel=replay', false, 'maps', 'play', 'move'],
    ['?panel=maps', false, 'maps', null, 'move'],
    ['?panel=maps&map=doors', false, 'maps', 'doors', 'move'],
    ['?panel=maps&map=bogus', false, 'maps', null, 'move'],
    ['?panel=whatif', false, 'change', null, 'move'],
    ['?panel=ab', true, 'change', null, 'compare'],
    ['?panel=ab', false, 'change', null, 'move'],
    ['?panel=change&change=draw', true, 'change', null, 'draw'],
    ['?panel=nonsense', false, 'read', null, 'move'],
  ];
  for (const [search, partner, place, map, change] of cases) {
    it(`${search || '(none)'}${partner ? ' with partner' : ''} → ${place}/${map ?? '-'}/${change}`, () => {
      expect(parsePlace(search, partner)).toEqual({ place, map, change });
    });
  }
  it('placeQuery round-trips', () => {
    for (const s of ['?panel=read', '?panel=maps&map=doors', '?panel=change&change=compare']) {
      const w = parsePlace(s, true), q = placeQuery(w);
      const back = '?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined) as [string, string][]).toString();
      expect(parsePlace(back, true)).toEqual(w);
    }
  });
});

describe('map cards', () => {
  it('seven cards, titled by the question they answer, in order', () => {
    expect(MAP_CARDS.map((c) => c.title)).toEqual([
      'Where do people walk?', 'Which doors carry the most people?', 'Where do people stay?',
      'Where is it crowded at the busiest hour?', 'What can people see, and who sees them?',
      "Follow one person's day", 'Watch the day play',
    ]);
  });
  it('finding kind → map', () => {
    for (const k of ['held', 'through-dwell', 'pinch', 'egress', 'core', 'far', 'amenity', 'encounter']) expect(mapForProblem(k)).toBe('walk');
    for (const k of ['queue', 'vertical-wait', 'cafe', 'overfull']) expect(mapForProblem(k)).toBe('crowded');
    expect(mapForProblem('rooms')).toBe('stay');
    expect(mapForProblem('exposed')).toBe('see');
    expect(mapForProblem('unknown-kind')).toBeNull();
  });
  it('each map folds the question tables that back it up', () => {
    expect(MAP_QUESTIONS).toEqual({ walk: [1, 3], doors: [2], stay: [3], crowded: [2, 3], see: [4], day: [], play: [] });
  });
  it('each map opens an existing view', () => {
    expect(mapView('crowded')).toEqual({ view: 'replay', field: 'los', peak: true });
    expect(mapView('stay')).toEqual({ view: 'plan', layer: 'stay' });
    expect(mapView('day')).toEqual({ view: 'plan', story: true });
    expect(mapView('doors')).toEqual({ view: 'flow', callouts: true });
    expect(mapView('walk')).toEqual({ view: 'flow' });
    expect(mapView('see')).toEqual({ view: 'gaze' });
    expect(mapView('play')).toEqual({ view: 'replay' });
  });
});

describe('placeState: what a place shows (initial load and every navigation)', () => {
  const w = (s: string, partner = true) => parsePlace(s, partner);
  it('a no-partner ?panel=ab opens Try a change / move, not the A/B view', () => {
    expect(placeState(w('?panel=ab', false), true)).toEqual({ tab: 'review', view: 'whatif' });
  });
  it('compare with a partner opens the A/B view', () => expect(placeState(w('?panel=ab'), true).tab).toBe('ab'));
  it('a reloaded crowded map keeps its crowding grade at the busiest hour', () => {
    expect(placeState(w('?panel=maps&map=crowded'), true)).toEqual({ tab: 'review', view: 'replay', field: 'los', peak: true });
  });
  it('watching the day after the crowded map drops the crowding layer', () => {
    expect(placeState(w('?panel=maps&map=play'), true)).toEqual({ tab: 'review', view: 'replay', field: 'none' });
  });
  it('Try a change before What-if has loaded leaves the map views (no dead tab)', () => {
    expect(placeState(w('?panel=change'), false)).toEqual({ tab: 'review', view: 'plan' });
  });
  it('read and the maps gallery show the plan', () => {
    expect(placeState(w(''), true)).toEqual({ tab: 'review', view: 'plan' });
    expect(placeState(w('?panel=maps'), true)).toEqual({ tab: 'review', view: 'plan' });
  });
});
