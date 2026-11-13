import { describe, expect, it } from 'vitest';
import { assignRoomLabels, programmeFromRoomLabel } from '../src/import/pdf/roomLabels';
import type { TextBox } from '../src/import/pdf/pdfDocument';
import type { Point } from '../src/import/pdf/pdfDraft';

const room = (x = 0, y = 0, width = 200, height = 140) => ({ points: [[x, y], [x + width, y], [x + width, y + height], [x, y + height]] as Point[] });
const text = (value: string, x = 60, y = 50, width = value.length * 6, height = 10, extra: Partial<TextBox> = {}): TextBox => ({ text: value, x, y, width, height, source: 'pdf', ...extra });

describe('room names from PDF/OCR text', () => {
  it('keeps actual room names and associates labels spatially, not by reading order', () => {
    const labels = [text('Office', 240), text('MEETING ROOM 201'), text('Lobby', 600)];
    const result = assignRoomLabels([room(), room(220)], labels);
    expect(result.map(r => r.name)).toEqual(['MEETING ROOM 201', 'Office']);
    expect(result.map(r => r.tag)).toEqual(['meeting', 'cellular']);
    expect(result[0].source).toBe('pdf');
  });

  it('joins fragmented words and a room number on a nearby centred line', () => {
    const labels = [text('MEETING', 45, 45, 42), text('ROOM', 93, 45, 24), text('201', 72, 61, 18)];
    expect(assignRoomLabels([room()], labels)[0]).toMatchObject({ name: 'MEETING ROOM 201', tag: 'meeting' });
  });

  it('keeps a room number above its name associated with that name', () => {
    expect(assignRoomLabels([room()], [text('204', 70, 35, 18), text('Lobby', 64, 51, 30)])[0])
      .toMatchObject({ name: 'Lobby 204', tag: 'lobby' });
  });
  it('does not attach a nearby bare two-digit dimension to a room name', () => {
    expect(assignRoomLabels([room()], [text('Corridor',60,40,48),text('80',70,56,12)])[0].name).toBe('Corridor');
    expect(assignRoomLabels([room()], [text('Office 12',60,40,54)])[0].name).toBe('Office 12');
  });

  it('joins individually emitted PDF glyphs without inventing spaces', () => {
    const labels = [...'LOBBY'].map((letter, i) => text(letter, 60 + i * 6, 50, 6));
    expect(assignRoomLabels([room()], labels)[0]).toMatchObject({ name: 'LOBBY', tag: 'lobby' });
  });

  it('rejects dimensions, areas, scales, dates, sheet headings and instruction paragraphs', () => {
    const labels = ['10000', '25 m²', '1:100', '12′-6″', '1200 x 900', '2026-10-29', 'GENERAL NOTES', 'ROOM SCHEDULE', 'FLOOR PLAN', 'VERIFY ALL DIMENSIONS ON SITE', 'FLOOR FINISH TILE'].map((label, i) => text(label, 10, i * 11, 150));
    expect(assignRoomLabels([room()], labels)).toEqual([{}]);
  });

  it('prioritizes a real room label over short incidental notes in the same outline', () => {
    const result = assignRoomLabels([room()], [text('GWB', 60, 20), text('CONFERENCE', 50, 60), text('CEILING TYPE', 30, 95)]);
    expect(result[0]).toMatchObject({ name: 'CONFERENCE', tag: 'meeting' });
  });

  it('does not borrow nearby labels from outside a room or inside an overlapping ambiguous room', () => {
    expect(assignRoomLabels([room()], [text('Lobby', 220, 50)])).toEqual([{}]);
    expect(assignRoomLabels([room(), room(50)], [text('Lobby', 100, 50)])).toEqual([{}, {}]);
  });

  it('ignores low-confidence OCR but preserves reviewed-source information for a readable label', () => {
    const low = text('LOBBY', 60, 50, 35, 10, { source: 'ocr', confidence: 42 });
    expect(assignRoomLabels([room()], [low])).toEqual([{}]);
    const good = { ...low, confidence: 92 };
    expect(assignRoomLabels([room()], [good])[0]).toMatchObject({ name: 'LOBBY', tag: 'lobby', source: 'ocr', label: { confidence: 92 } });
  });

  it('deduplicates OCR and actual PDF text in favour of the PDF source', () => {
    const value = text('Lobby');
    expect(assignRoomLabels([room()], [{ ...value, source: 'ocr', confidence: 95 }, value])[0])
      .toMatchObject({ name: 'Lobby', source: 'pdf' });
  });

  it('retains unfamiliar short names without inferring a programme', () => {
    expect(assignRoomLabels([room()], [text('Orchid')])[0]).toMatchObject({ name: 'Orchid', tag: undefined });
  });

  it('does not promote isolated furniture, finish or equipment codes to room names', () => {
    for (const value of ['TC', 'PC', 'DP', 'RB', 'CWSD', 'DB', 'W4', 'D5', 'DB-1', 'TC PC DP', 'A B C']) {
      expect(assignRoomLabels([room()], [text(value)]), value).toEqual([{}]);
      expect(assignRoomLabels([room()], [text(value, 60, 50, 60, 10, { source: 'ocr', confidence: 99 })]), value).toEqual([{}]);
    }
  });

  it('rejects finish-grid letters even when PDF glyph grouping joins them into a code', () => {
    const labels = ['A', 'B', 'C'].map((letter, i) => text(letter, 60 + i * 6, 50, 6));
    expect(assignRoomLabels([room()], labels)).toEqual([{}]);
  });

  it('keeps recognized room abbreviations without inventing programmes for technical rooms', () => {
    for (const value of ['WC', 'M&E', 'IDF', 'IT', 'MECH', 'ELEC', 'LAB'])
      expect(assignRoomLabels([room()], [text(value)])[0], value).toMatchObject({ name: value, tag: value === 'WC' ? 'wc' : ['M&E','MECH','ELEC'].includes(value) ? 'other' : undefined });
    expect(assignRoomLabels([room()], [text('IT', 70, 45, 12), text('204', 67, 61, 18)])[0])
      .toMatchObject({ name: 'IT 204', tag: undefined });
  });

  it('keeps meaningful custom names and known short room words on uppercase drawings', () => {
    for (const value of ['ORCHID', 'Cedar Studio', 'East Workshop', 'HALL', 'CAFE', 'WC1'])
      expect(assignRoomLabels([room()], [text(value)])[0], value).toMatchObject({ name: value });
  });

  it('prefills named uses including an editable enclosed-office default and numbered labels', () => {
    expect(programmeFromRoomLabel('PRIVATE OFFICE 101')).toBe('cellular');
    expect(programmeFromRoomLabel('Open Office')).toBe('open-plan');
    expect(programmeFromRoomLabel('Office')).toBe('cellular');
    expect(programmeFromRoomLabel('OFFICE 102')).toBe('cellular');
    expect(programmeFromRoomLabel('AREA')).toBeUndefined();
    expect(programmeFromRoomLabel('COMMON AREA')).toBeUndefined();
    expect(programmeFromRoomLabel('Women’s WC')).toBe('wc');
    expect(programmeFromRoomLabel('Kitchen 202')).toBe('cafe-kitchen');
    expect(programmeFromRoomLabel('STAIR1')).toBe('stair');
    expect(programmeFromRoomLabel('ELEVATOR LOBBY')).toBe('elevator-lobby');
    expect(programmeFromRoomLabel('BEDROOM')).toBeUndefined();
  });

  it('does not mutate inputs and ignores malformed bounds', () => {
    const rooms = [room()], labels = [text('Lobby'), text('Meeting', NaN)], before = structuredClone(labels);
    assignRoomLabels(rooms, labels); expect(labels).toEqual(before); expect(rooms).toEqual([room()]);
  });
  it('prefills mechanical and electrical service uses from labelled rooms',()=>{
    for(const value of ['MECH','MECHANICAL ROOM','Maintenance 101','M&E'])expect(assignRoomLabels([room()],[text(value)])[0]).toMatchObject({tag:'other',serviceUse:'mechanical'});
    for(const value of ['ELEC','ELECTRICAL','Electrical Room 102'])expect(assignRoomLabels([room()],[text(value)])[0]).toMatchObject({tag:'other',serviceUse:'electrical'});
  });
});
