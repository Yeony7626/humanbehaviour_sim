import { pointInPolygon, type ProgrammeTag } from '@behavior-sim/sim-core';
import type { Point } from './pdfDraft';
import type { TextBox } from './pdfDocument';
import {serviceUseFromName,type ServiceUse} from './serviceUses';

export interface RoomLabelSuggestion { name?: string; tag?: ProgrammeTag; serviceUse?:ServiceUse; source?: 'pdf' | 'ocr'; label?: TextBox }
const clean = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim();
const words = (text: string) => clean(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const code = (text: string) => /^(?:(?:rm|room)\s*)?[a-z]?\d{2,4}[a-z]?$/i.test(clean(text));
const centre = (box: TextBox): Point => [box.x + box.width / 2, box.y + box.height / 2];
const bottom = (box: TextBox) => box.y + box.height;
const right = (box: TextBox) => box.x + box.width;

/** Editable name-based suggestions. Unqualified "Office" defaults to enclosed office. */
export function programmeFromRoomLabel(label: string): ProgrammeTag | undefined {
  if(serviceUseFromName(label))return 'other';
  const text = words(label).replace(/(\p{L})(\d)/gu, '$1 $2').replace(/^(?:(?:rm|room)\s+)?[a-z]?\d{1,4}[a-z]?\s+/, '').replace(/\s+(?:(?:rm|room)\s+)?[a-z]?\d{1,4}[a-z]?$/, '');
  const mappings: [RegExp, ProgrammeTag][] = [
    [/^(?:parkade|parking) lobby$/, 'parkade-lobby'],
    [/^(?:elevator|lift|elev) lobby$/, 'elevator-lobby'],
    [/^lobby$/, 'lobby'], [/^reception(?: area)?$/, 'reception'],
    [/^(?:open plan|open office|open plan office|workstations)$/, 'open-plan'],
    [/^(?:(?:private|cellular|enclosed) )?office$/, 'cellular'],
    [/^(?:meeting|conference|board|huddle)(?: room)?$|^boardroom$/, 'meeting'],
    [/^(?:cafe|cafeteria|kitchen|pantry|coffee|coffee bar|break room|lunch room|copy pantry)$/, 'cafe-kitchen'],
    [/^(?:(?:men s|women s|mens|womens|men|women|unisex|accessible|staff) )?(?:wc|w c|washroom|restroom|toilet)(?:s)?$/, 'wc'],
    [/^(?:corridor|hallway|hall)$/, 'corridor'], [/^stair(?:s|case|well)?$/, 'stair'],
    [/^(?:print|printing|copy)(?: room)?$/, 'print-aux'],
    [/^(?:parcel|mail)(?: room)?$/, 'parcel-room'], [/^(?:amenity|amenity room|lounge)$/, 'amenity'],
    [/^(?:unit|suite|apartment)$/, 'unit'], [/^(?:retail|retail unit|shop)$/, 'retail'],
    [/^(?:loading|loading bay|loading dock)$/, 'loading'], [/^laundry(?: room)?$/, 'laundry'],
    [/^(?:garbage|refuse|recycling)(?: room)?$/, 'garbage-room'],
    [/^(?:bike|bicycle)(?: room| storage)?$/, 'bike-room'], [/^(?:storage|store|store room)$/, 'storage'],
  ];
  return mappings.find(([pattern]) => pattern.test(text))?.[1];
}

const roomHint = /\b(?:room|foodservice|vestibule|classroom|atrium|study|lobby|reception|office|meeting|conference|boardroom|huddle|kitchen|pantry|coffee|cafe|cafeteria|wc|toilet|washroom|restroom|corridor|hall|stair|stairs|elevator|lift|print|copy|parcel|mail|lounge|amenity|unit|suite|apartment|retail|shop|loading|laundry|garbage|refuse|recycling|bike|bicycle|storage|store|bedroom|living|dining|mechanical|electrical|mech|elec|server|idf)\b/i;

// Technical-room abbreviations identify a name, not an inferred simulation programme.
const roomAbbreviation = /^(?:m e|it|ict|idf|mdf|lab|gym)(?: \d{1,4})?$/i;
const hasRoomEvidence = (text: string) => {
  const normalized = words(text).replace(/(\p{L})(\d)/gu, '$1 $2');
  return programmeFromRoomLabel(text) !== undefined || roomHint.test(normalized) || roomAbbreviation.test(normalized) || /^(?:common )?area$/.test(normalized);
};

/** Apply after PDF glyph assembly: isolated uppercase codes are not evidence of a room name. */
function nameCandidate(text: string): boolean {
  if(/^(?:north|south|east|west)$/i.test(clean(text)))return false;
  if (hasRoomEvidence(text)) return true;
  if (!/\p{L}{2}/u.test(text)) return false;
  const tokens = clean(text).split(/[\s\-/&.]+/).filter(Boolean);
  return !tokens.every(token => /^(?:[A-Z]{1,4}|[A-Z]{1,4}\d{1,4}[A-Z]?|\d{1,4})$/.test(token));
}

function usable(box: TextBox): boolean {
  if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) return false;
  if (box.source === 'ocr' && (!Number.isFinite(box.confidence) || box.confidence! < 55)) return false;
  const text = clean(box.text), normalized = words(text);
  if (!text || text.length > 80 || text.split(' ').length > 9 || !/[\p{L}\p{N}]/u.test(text)) return false;
  if (/\b(?:schedule|legend|revision|revisions|copyright|drawing|drawn|checked|approved|scale|project|sheet|notes|note|detail|elevation|section|architect|architects)\b/i.test(text)) return false;
  if (/\b(?:shall|verify|provide|refer|typical|typ|minimum|maximum|unless|contractor|clearance|aff|clr)\b/i.test(text)) return false;
  if (/\b(?:asl|soffit)\b|\bline of\b/i.test(text)) return false;
  if (/\b(?:floor|wall|ceiling)\s+(?:plan|finish|tile|type|level)\b/i.test(text) || /^(?:level|ground floor|first floor|second floor|roof)$/i.test(normalized)) return false;
  if (/\d\s*(?:m²|m2|m\b|sqm|sq\.?\s*(?:m|ft)|sf|mm|cm|ft|in\b|['′"″])|\d\s*:\s*\d|\d\s*[×x]\s*\d/i.test(text)) return false;
  if (/^[\d.,+\- /]+$/.test(text) && !/^\d{2,4}$/.test(text)) return false;
  if (/^\d{4}-\d{1,2}-\d{1,2}$|^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(text)) return false;
  return true;
}

function union(parts: TextBox[], text: string): TextBox {
  const x = Math.min(...parts.map(b => b.x)), y = Math.min(...parts.map(b => b.y));
  const confidences = parts.filter(b => b.source === 'ocr').map(b => b.confidence!);
  return { text, x, y, width: Math.max(...parts.map(right)) - x, height: Math.max(...parts.map(bottom)) - y,
    source: confidences.length ? 'ocr' : 'pdf', ...(confidences.length ? { confidence: Math.min(...confidences) } : {}) };
}

/** Join nearby same-line fragments while retaining individual items as alternatives. */
function lineGroups(boxes: TextBox[]): TextBox[] {
  const groups: TextBox[][] = [];
  for (const box of [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const cy = centre(box)[1];
    const group = groups.find(g => {
      const last = g.at(-1)!, h = Math.min(last.height, box.height);
      return Math.abs(centre(last)[1] - cy) <= h * .4 && box.x >= right(last) - h * .2 && box.x - right(last) <= h * 1.6 &&
        Math.max(last.height, box.height) / h < 2;
    });
    if (group) group.push(box); else groups.push([box]);
  }
  return groups.map(group => union(group, group.reduce((text, box, i) => {
    if (!i) return box.text;
    const previous = group[i - 1], glyphs = previous.text.length === 1 && box.text.length === 1 && box.x - right(previous) <= Math.min(box.height, previous.height) * .4;
    return text + (glyphs ? '' : ' ') + box.text;
  }, '')));
}

function candidates(boxes: TextBox[]): TextBox[] {
  const lines = lineGroups(boxes), result = [...boxes, ...lines];
  // Room tags often put the room number on a separate centred line. Two/three-word labels can wrap too.
  for (let i = 0; i < lines.length; i++) {
    const group = [lines[i]];
    for (let j = i + 1; j < lines.length && group.length < 4; j++) {
      const last = group.at(-1)!, next = lines[j], h = Math.min(last.height, next.height);
      // Unqualified short numbers on a separate line commonly denote dimensions.
      // Keep explicit labels such as "Office 12" and "RM 12", but do not append
      // a nearby bare "80" to "Corridor" merely because their boxes align.
      if (/^\d{1,2}$/.test(next.text) || /^\d{1,2}$/.test(last.text)) continue;
      const near = next.y - bottom(last) >= -h * .25 && next.y - bottom(last) <= h * 1.2;
      const aligned = Math.abs(centre(next)[0] - centre(last)[0]) <= Math.max(last.width, next.width) * .4 || Math.abs(next.x - last.x) <= h * .7;
      if (!near || !aligned || Math.max(last.height, next.height) / h > 2) continue;
      group.push(next);
      const text = [...group.filter(b => !code(b.text)), ...group.filter(b => code(b.text))].map(b => b.text).join(' ');
      if (text.split(' ').length <= 7 && hasRoomEvidence(text) && usable(union(group, text))) result.push(union(group, text));
    }
  }
  return result.filter(box => usable(box) && nameCandidate(box.text));
}

/** Associate only text geometrically inside one room; no nearest-room guessing across walls. */
export function assignRoomLabels(rooms: { points: Point[] }[], labels: TextBox[]): RoomLabelSuggestion[] {
  const byRoom: TextBox[][] = rooms.map(() => []);
  for (const original of labels.filter(usable)) {
    const box = { ...original, text: clean(original.text) }, inside: number[] = [];
    rooms.forEach((room, i) => { if (pointInPolygon(centre(box), room.points)) inside.push(i); });
    if (inside.length !== 1) continue;
    const entries = byRoom[inside[0]], duplicate = entries.findIndex(existing => existing.text.toLowerCase() === box.text.toLowerCase() &&
      Math.max(0, Math.min(right(existing), right(box)) - Math.max(existing.x, box.x)) * Math.max(0, Math.min(bottom(existing), bottom(box)) - Math.max(existing.y, box.y)) > .75 * Math.min(existing.width * existing.height, box.width * box.height));
    if (duplicate < 0) entries.push(box);
    else if (entries[duplicate].source === 'ocr' && box.source === 'pdf') entries[duplicate] = box;
  }
  return rooms.map((room, i) => {
    const xs = room.points.map(p => p[0]), ys = room.points.map(p => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const span = Math.max(1, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const choices = candidates(byRoom[i]);
    // Open zones may share an enclosure. Prefer its principal annotated area,
    // rather than a smaller corridor merely because its programme is familiar.
    const areas=labels.flatMap(box=>{
      const match=clean(box.text).match(/^(\d+(?:[.,]\d+)?)\s*(?:m²|m2|sqm)$/i);
      return match&&pointInPolygon(centre(box),room.points)?[{box,value:Number(match[1].replace(',','.'))}]:[];
    });
    const areaOf=(box:TextBox)=>areas.filter(a=>a.box.y>=bottom(box)&&a.box.y-bottom(box)<=Math.min(box.height, a.box.height)*4&&Math.abs(centre(a.box)[0]-centre(box)[0])<=Math.max(a.box.width,box.width)*.4).sort((a,b)=>a.box.y-b.box.y)[0]?.value??0;
    const largestArea=Math.max(0,...choices.map(areaOf));
    const programme = (box:TextBox) => {
      const exact=programmeFromRoomLabel(box.text);if(exact)return exact;
      const tags=new Set(choices.filter(part=>part!==box&&part.x>=box.x-.01&&right(part)<=right(box)+.01&&part.y>=box.y-.01&&bottom(part)<=bottom(box)+.01).map(part=>programmeFromRoomLabel(part.text)).filter((tag):tag is ProgrammeTag=>!!tag));
      return tags.size===1?[...tags][0]:undefined;
    };
    const score = (box: TextBox) => {
      const tag = programme(box), hint = hasRoomEvidence(box.text);
      return (largestArea?1000*areaOf(box)/largestArea:0)+(tag ? 200 : 0) + (hint ? 100 : 0) + (/\b[a-z]?\d{2,4}[a-z]?\b/i.test(box.text) ? 15 : 0) +
        (box.source === 'pdf' ? 10 : 0) + Math.min(7, box.text.split(' ').length)*4 + Math.min(30, box.text.length) / 10 - Math.hypot(centre(box)[0] - cx, centre(box)[1] - cy) / span * 10;
    };
    choices.sort((a, b) => score(b) - score(a) || a.y - b.y || a.x - b.x || a.text.localeCompare(b.text));
    const label = choices[0];
    if (!label) return {};
    return { name: label.text, tag: programme(label), serviceUse:serviceUseFromName(label.text), source: label.source, label };
  });
}
