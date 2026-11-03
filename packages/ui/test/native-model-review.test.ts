import { describe, expect, it } from 'vitest';
import snapshot from './native-level3-fixture.json';
import { validateSnapshot } from '../src/import/native/client';
import { applyDraftEdit, boundaryRooms, checkDoorEdit, prepareNativeReview, setArrival } from '../src/import/native/review';

describe('actual Level 3 review geometry', () => {
  it('keeps all five measured spaces and four shared-boundary doors without invented access', () => {
    const candidate = validateSnapshot(snapshot, { documentId: snapshot.document.id, levelId: snapshot.levelId });
    expect(candidate.opened).toBeNull(); expect(candidate.draft.rooms).toHaveLength(5); expect(candidate.draft.doors).toHaveLength(4);
    expect(candidate.draft.vertical_links).toEqual([]); expect(candidate.draft.targets).toEqual([]);
    for (const door of candidate.draft.doors) {
      expect(boundaryRooms(candidate.draft, door.segment)).toHaveLength(2);
      expect(() => checkDoorEdit(candidate.draft, { ...door, rooms: boundaryRooms(candidate.draft, door.segment) as [string, string] })).not.toThrow();
    }
  });
  it('runs only with explicit test assumptions for office use and an upper-floor arrival', () => {
    let draft = validateSnapshot(snapshot, { documentId: snapshot.document.id, levelId: snapshot.levelId }).draft;
    draft = applyDraftEdit(draft, next => {
      next.name += ' · Test assumptions';
      for (const room of next.rooms) {
        if (room.label === 'Space 3') { room.tag = 'corridor'; room.capacity = 0; }
        if (room.label === 'Space 1' || room.label === 'Space 5') { room.tag = 'open-plan'; room.capacity = 2; room.density_m2_per_person = 50; }
      }
    });
    draft = setArrival(draft, { point: [701, -32], kind: 'stair', width: 1.2, rise: 3.3, capacity: 8 });
    const result = prepareNativeReview(draft, 'Actual model · test assumptions');
    expect(result.issues).toEqual([]); expect(result.population).toBeGreaterThan(0); expect(result.opened).not.toBeNull();
    expect(result.opened!.plan.levels[0].elevation_m).toBe(7); expect(result.opened!.plan.levels[0].kind).toBe('typical');
    expect(result.opened!.plan.rooms.map(room => room.id)).toEqual(draft.rooms.map(room => room.id));
    expect(result.opened!.plan.doors.map(door => door.id)).toEqual(draft.doors.map(door => door.id));
    expect(result.opened!.plan.targets.every(target => target.id.startsWith('native-estimated-'))).toBe(true);
  });
});
