import { describe, expect, it } from 'vitest';
import { loadPlan, signedArea, type Plan, type ProgrammeTag } from '@behavior-sim/sim-core';
import { importPlanText, exportPlanJson } from '../src/import/importPlan';
import { buildPdfPlan, type PdfDraft, type Point } from '../src/import/pdf/pdfDraft';

const ground = (): PdfDraft => ({
  name: 'Two rooms.pdf', width: 100, height: 100, metresPerPixel: 0.1, floor: 'ground',
  rooms: [
    { id: 'lobby', name: 'Lobby', tag: 'lobby', points: [[10, 10], [50, 10], [50, 90], [10, 90]] },
    { id: 'office', name: 'Office', tag: 'open-plan', points: [[50, 10], [90, 10], [90, 90], [50, 90]] },
  ],
  openings: [
    { id: 'front', kind: 'entrance', points: [[10, 40], [10, 50]] },
    { id: 'inside', kind: 'door', points: [[50, 40], [50, 50]] },
  ], access: [],
});

const upper = (): PdfDraft => ({ ...ground(), floor: 'upper', openings: [ground().openings[1]],
  access: [{ id: 'stairs', kind: 'stair', point: [30, 50], width_m: 1.2, rise_m: 3.6 }],
});

function rejected(draft: PdfDraft, message: RegExp) {
  const r = buildPdfPlan(draft);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.errors.join(' ')).toMatch(message);
}

describe('PDF annotations to plan.json', () => {
  it('preserves the reviewed service use on export and uses staff access without office targets',()=>{
    const draft=ground();draft.rooms[1]={...draft.rooms[1],tag:'other',serviceUse:'electrical'};
    const result=buildPdfPlan(draft);expect(result.ok).toBe(true);if(!result.ok)return;
    expect((result.opened.rawPlan as {rooms:{service_use?:string}[]}).rooms[1].service_use).toBe('electrical');
    expect(result.opened.plan.rooms[1]).toMatchObject({tag:'other',access:'staff',bookable:false});
    expect(result.opened.plan.targets.filter(t=>t.room==='office'&&t.type==='desk')).toHaveLength(0);
  });
  it('maps page pixels to metric y-up coordinates and loads a two-room plan without losing the stated geometry', () => {
    const draft = ground(), before = structuredClone(draft), r = buildPdfPlan(draft);
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const p = r.opened.plan, raw = r.opened.rawPlan as Plan;
    expect(p.rooms[0].polygon).toEqual([[1, 1], [5, 1], [5, 9], [1, 9]]);
    expect(p.rooms.map(x => x.area_m2)).toEqual([32, 32]);
    expect(p.doors.map(x => x.segment)).toEqual([[[1, 6], [1, 5]], [[5, 6], [5, 5]]]);
    expect(p.doors.map(x => x.rooms)).toEqual([['lobby', 'outside'], ['lobby', 'office']]);
    expect(p.entrances).toMatchObject([{ door: 'front', kind: 'street', arrival_share: 1 }]);
    expect(raw).toMatchObject({ schema_version: '1.0', units: 'm', frame: 'rhino-world-xy-zup' });
    expect(raw.source).toBeUndefined();
    expect(raw.doors.every(x => x.rooms === undefined)).toBe(true);
    expect(Array.isArray(loadPlan(raw))).toBe(false);
    const reloaded = importPlanText(exportPlanJson(raw));
    expect(reloaded.ok && reloaded.hash).toBe(r.opened.hash);
    expect(r.opened.file).toBe('Two rooms.pdf');
    expect(draft).toEqual(before);
  });

  it('normalizes closed and reversed room traces to open counter-clockwise polygons', () => {
    const d = ground();
    d.rooms[0].points.reverse();
    d.rooms[0].points.push([...d.rooms[0].points[0]]);
    const r = buildPdfPlan(d);
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const polygon = r.opened.plan.rooms[0].polygon;
    expect(polygon).toHaveLength(4);
    expect(signedArea(polygon)).toBe(32);
    expect(polygon[0]).not.toEqual(polygon.at(-1));
  });

  it.each([0, -0.1, NaN, Infinity])('rejects invalid calibration %s before converting geometry', metresPerPixel => {
    rejected({ ...ground(), metresPerPixel }, /scale|calibrat|metres/i);
  });

  it.each([0, -1, NaN, Infinity])('rejects invalid page width %s', width => {
    rejected({ ...ground(), width }, /page|width/i);
  });

  it.each([20.01, 1e100])('rejects a calibrated page above 2,000 metres before loading at scale %s', metresPerPixel => {
    const d = ground(); d.metresPerPixel = metresPerPixel;
    // A lobby has no auto-generated targets, so the pre-fix failure cannot allocate an enormous target lattice.
    d.rooms = [d.rooms[0]]; d.openings = [d.openings[0]];
    rejected(d, /2[,.]?000.*(metres|m)|scale/i);
  });

  it('accepts the 2,000-metre calibrated page limit', () => {
    const d = ground(); d.metresPerPixel = 20;
    d.rooms = [d.rooms[0]]; d.openings = [d.openings[0]];
    expect(buildPdfPlan(d).ok).toBe(true);
  });

  it.each([
    { name: 'too few points', points: [[10, 10], [50, 10]] },
    { name: 'zero area', points: [[10, 10], [30, 30], [50, 50]] },
    { name: 'crossed outline', points: [[10, 10], [50, 90], [50, 10], [10, 90]] },
    { name: 'self-touching outline', points: [[10, 10], [50, 10], [50, 90], [30, 10], [10, 90]] },
    { name: 'backtracked edge', points: [[10, 10], [50, 10], [30, 10], [50, 90], [10, 90]] },
    { name: 'non-finite point', points: [[10, 10], [NaN, 10], [50, 90], [10, 90]] },
    { name: 'outside page', points: [[-10, 10], [50, 10], [50, 90], [-10, 90]] },
  ])('rejects $name', ({ points }) => {
    const d = ground(); d.rooms[0].points = points as Point[];
    rejected(d, /Lobby.*(outline|point|page|polygon|area|edge)/i);
  });

  it('rejects overlapping rooms but allows the shared wall in the valid fixture', () => {
    const d = ground(); d.rooms[1].points = [[40, 10], [90, 10], [90, 90], [40, 90]];
    rejected(d, /Lobby.*Office.*overlap|overlap.*Lobby.*Office/i);
  });

  it('rejects a contained room instead of accepting it as a second floor area', () => {
    const d = ground(); d.rooms[1].points = [[20, 20], [40, 20], [40, 80], [20, 80]];
    rejected(d, /overlap/i);
  });

  it('requires a confirmed ground entrance instead of inferring an exterior door as one', () => {
    const d = ground(); d.openings[0].kind = 'door';
    rejected(d, /entrance/i);
  });

  it('rejects an internal door on only one room boundary', () => {
    const d = ground(); d.openings[1].points = [[90, 40], [90, 50]];
    rejected(d, /inside.*(two|2).*room/i);
  });

  it('rejects a room disconnected from the confirmed ground entrance when its door was omitted', () => {
    const d = ground(); d.openings = [d.openings[0]];
    rejected(d, /Office.*(door|access|entrance)/i);
  });

  it('follows a chain of internal doors from the ground entrance to every room', () => {
    const d = ground(); d.width = 140;
    d.rooms.push({ id: 'meeting', name: 'Meeting', tag: 'meeting', points: [[90, 10], [130, 10], [130, 90], [90, 90]] });
    d.openings.push({ id: 'meeting-door', kind: 'door', points: [[90, 40], [90, 50]] });
    expect(buildPdfPlan(d).ok).toBe(true);
    d.openings = d.openings.filter(opening => opening.id !== 'inside');
    rejected(d, /Office.*Meeting.*(door|access|entrance)/i);
  });

  it('rejects an entrance placed between two rooms', () => {
    const d = ground(); d.openings[0].points = [[50, 20], [50, 30]];
    rejected(d, /front.*(one|1|outside|exterior)/i);
  });

  it('rejects an entrance that is only partly exterior', () => {
    const d = ground(); d.rooms[1].points = [[50, 10], [90, 10], [90, 50], [50, 50]];
    d.openings[0].points = [[50, 40], [50, 60]];
    rejected(d, /front.*(outside|exterior|shared)/i);
  });

  it('rejects an unmatched door, a zero-width opening and an out-of-page threshold', () => {
    for (const points of [[[20, 40], [20, 50]], [[50, 40], [50, 40]], [[50, -1], [50, 10]]] as [Point, Point][]) {
      const d = ground(); d.openings[1].points = points;
      rejected(d, /inside.*(room|boundary|length|width|page|point)/i);
    }
  });

  it('uses the existing one-centimetre boundary tolerance without moving the drawn opening', () => {
    const d = ground(); d.openings[1].points = [[50.05, 40], [50.05, 50]];
    const r = buildPdfPlan(d);
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.opened.plan.doors[1].segment[0][0]).toBeCloseTo(5.005, 10);
    expect(r.opened.plan.doors[1].rooms).toEqual(['lobby', 'office']);
  });

  it('requires an explicit upper-floor access point and rejects street entrances on an upper floor', () => {
    rejected({ ...upper(), access: [] }, /stair|lift|elevator/i);
    rejected({ ...upper(), openings: ground().openings }, /upper.*(entrance|street)|entrance.*upper/i);
  });

  it('loads a single upper floor with a stated one-stop stair and a promoted arrival entrance', () => {
    const r = buildPdfPlan(upper());
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const p = r.opened.plan;
    expect(p.levels).toHaveLength(1);
    expect(p.levels[0]).toMatchObject({ kind: 'typical', grade: false });
    expect(p.vertical_links[0]).toMatchObject({ type: 'stair', exit: true, stops: [{ point: [3, 5], room: 'lobby' }], stair: { width_m: 1.2, rise_m: 3.6 } });
    expect(p.entrances).toMatchObject([{ kind: 'stair', vertical_link: 'stairs', arrival_share: 1 }]);
    expect((r.opened.rawPlan as Plan).entrances).toEqual([]);
  });

  it('loads a one-stop lift with its stated capacity', () => {
    const d = upper(); d.access = [{ id: 'lift', kind: 'elevator', point: [30, 50], car_capacity: 8 }];
    const r = buildPdfPlan(d);
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.opened.plan.vertical_links[0]).toMatchObject({ type: 'elevator', elevator: { car_capacity: 8 } });
    expect(r.opened.plan.entrances[0]).toMatchObject({ kind: 'elevator', vertical_link: 'lift' });
  });

  it('requires every upper-floor room to connect to a stated stair or lift access', () => {
    const d = upper(); d.openings = [];
    rejected(d, /Office.*(door|access|entrance)/i);
    d.access.push({ id: 'office-lift', kind: 'elevator', point: [70, 50], car_capacity: 8 });
    expect(buildPdfPlan(d).ok).toBe(true);
  });

  it('rejects access points outside rooms and on a shared boundary', () => {
    for (const point of [[5, 5], [50, 50], [101, 50]] as Point[]) {
      const d = upper(); d.access[0].point = point;
      rejected(d, /stairs.*(inside|room|boundary|page|point)/i);
    }
  });

  it('does not invent stair dimensions or lift capacity', () => {
    const stair = upper(); delete stair.access[0].width_m;
    rejected(stair, /width/i);
    const rise = upper(); rise.access[0].rise_m = 0;
    rejected(rise, /rise/i);
    for (const car_capacity of [undefined, 0, -2, 1.5, Infinity]) {
      const d = upper(); d.access = [{ id: 'lift', kind: 'elevator', point: [30, 50], car_capacity }];
      rejected(d, /capacity/i);
    }
  });

  it('requires a bedroom count for a dwelling and preserves a stated studio', () => {
    const d = ground(); d.rooms[1].tag = 'unit';
    rejected(d, /bedroom/i);
    d.rooms[1].bedrooms = 0;
    const r = buildPdfPlan(d);
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.opened.plan.rooms[1]).toMatchObject({ tag: 'unit', unit: { bedrooms: 0 }, capacity: 1 });
  });

  it('rejects unknown tags and duplicate ids with actionable descriptions', () => {
    const unknown = ground(); unknown.rooms[1].tag = 'invented' as ProgrammeTag;
    rejected(unknown, /Office.*(tag|programme|type)/i);
    const duplicate = ground(); duplicate.rooms[1].id = duplicate.rooms[0].id;
    rejected(duplicate, /duplicate|unique/i);
  });
});
