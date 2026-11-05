// AI read at import, the request (spec §11.9; owner 2026-11-04, "Yes, add AI read"; AI2 / AI4 / AI6 at the defaults).
// One request per import reads the reviewed native draft and asks for proposals of semantic facts the source lacks. The
// payload holds only the AI2 fields: room names, source-use evidence, areas, level names and elevations, door ids with the
// rooms they join, fixture and furniture family names per room. No coordinate, polygon, segment, point, file, path or
// document name is sent. Building the request sends nothing; the local bridge holds the key and sends it (AI1).
import { PROGRAMME_TAGS, ACCESS_CLASSES, signedArea } from '@behavior-sim/sim-core';
import type { NativeDraft } from '../native/review';

/** AI6: the default model id, editable in settings and recorded with each proposal. */
export const AI_READ_MODEL = 'claude-opus-5-5';
/** AI4: the caps of the one request per import. */
export const AI_READ_MAX_INPUT_TOKENS = 200_000;
export const AI_READ_MAX_OUTPUT_TOKENS = 8_000;

/** AI3: off by default; `model` defaults to AI6. */
export interface AiReadSettings { enabled: boolean; model: string }
export const AI_READ_DEFAULTS: AiReadSettings = { enabled: false, model: AI_READ_MODEL };

/** The request as the local bridge forwards it (Anthropic Messages shape). JSON-serialisable; built, not sent. */
export interface AiReadRequest {
  model: string; max_tokens: number; system: string;
  messages: { role: 'user'; content: string }[];
}

/** The §11.9 whitelist of proposable fields (paths `rooms/<id>.<field>`). */
export const AI_FIELDS = ['tag', 'access', 'capacity', 'unit.bedrooms'] as const;

const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Area to 0.1 m², as a named scalar (never a coordinate pair). */
const areaOf = (polygon: [number, number][]) => Math.round(Math.abs(signedArea(polygon)) * 10) / 10;
/** Level name without the phase suffix the bridge appends ("Level 2 · New Construction" → "Level 2"). */
const levelName = (name: string | undefined, id: string) => (name ?? id).split(' · ')[0];

/** The AI2 payload of a draft. Rooms by id; every number is a named scalar (area, elevation, count). */
export function aiReadPayload(draft: NativeDraft) {
  const levels = new Map(draft.levels.map((l) => [l.id, levelName(l.name, l.id)]));
  const source = rec(draft.native_source) ? draft.native_source : {};
  const furniture = Array.isArray(source.furnishingProvenance) ? source.furnishingProvenance.filter(rec) : [];
  const fixturesOf = (room: string) => [...new Set(draft.targets.filter((t) => t.room === room && t.fixture !== undefined).map((t) => t.fixture as string))].sort();
  const furnitureOf = (room: string) => {
    const targets = new Set(draft.targets.filter((t) => t.room === room).map((t) => t.id));
    return [...new Set(furniture.filter((f) => typeof f.targetId === 'string' && targets.has(f.targetId)).map((f) => String(f.family ?? f.name ?? '')).filter(Boolean))].sort();
  };
  return {
    task: 'Propose semantic facts the source model lacks, for a person to accept, edit or reject. Do not propose geometry.',
    proposable: AI_FIELDS.map((f) => `rooms/<room id>.${f}`),
    values: { tag: [...PROGRAMME_TAGS], access: [...ACCESS_CLASSES], capacity: 'integer >= 0', 'unit.bedrooms': 'integer >= 0' },
    levels: draft.levels.map((l) => ({ id: l.id, name: levelName(l.name, l.id), elevation_m: l.elevation_m, kind: l.kind })),
    rooms: draft.rooms.map((r) => ({
      id: r.id, name: r.label ?? r.id, level: levels.get(r.level) ?? r.level, area_m2: areaOf(r.polygon as [number, number][]),
      ...(r.tag !== undefined ? { tag: r.tag } : {}), ...(typeof r.access === 'string' ? { access: r.access } : {}),
      ...(r.capacity !== undefined ? { capacity: r.capacity } : {}), ...(r.unit ? { bedrooms: r.unit.bedrooms } : {}),
      ...(r.reviewRole ? { role: r.reviewRole } : {}),
      ...(r.sourceUse ? { source_use: { kind: r.sourceUse.kind, label: r.sourceUse.label, evidence: r.sourceUse.evidence } } : {}),
      fixtures: fixturesOf(r.id), furniture: furnitureOf(r.id),
    })),
    doors: draft.doors.map((d) => ({ id: d.id, joins: d.rooms ? [...d.rooms] : [], ...(d.label ? { mark: d.label } : {}), level: levels.get(d.level) ?? d.level })),
    open_questions: openQuestions(draft),
    answer_format: '{"proposals":[{"id":"<unique>","path":"rooms/<room id>.<field>","value":<value>,"reason":"<one sentence>","evidence":["<native ids>"]}]}',
  };
}

/** The review's open questions the AI may help answer (office layout, kitchen access WB6, Live/Work WB5). */
export function openQuestions(draft: NativeDraft): string[] {
  const out: string[] = [];
  for (const r of draft.rooms) {
    if (!r.tag && r.sourceUse?.kind === 'office') out.push(`rooms/${r.id}.tag: office layout open-plan or cellular`);
    if (r.tag === 'cafe-kitchen' && r.access === undefined && /kitchen/i.test(r.label ?? '')) out.push(`rooms/${r.id}.access: is this kitchen staff only`);
    if (/live\s*\/?\s*work/i.test(r.label ?? '')) out.push(`rooms/${r.id}.tag: Live/Work read as a home or a workplace`);
    if (r.tag === 'unit' && /assumed/i.test(r.sourceUse?.evidence ?? '')) out.push(`rooms/${r.id}.unit.bedrooms: bedroom count assumed`);
    if (r.tag === 'open-plan' && /assumed/i.test(r.sourceUse?.evidence ?? '')) out.push(`rooms/${r.id}.tag: office layout assumed open plan`);
  }
  return out;
}

const SYSTEM = 'You read a building model exported for a people-movement simulation. Answer only with JSON in the given format. '
  + 'Propose a value only where the data supports it, give a one-sentence reason and the native ids you relied on. '
  + 'Never propose geometry, doors, links, levels, targets, fixtures, entrances, widths or rates.';

/** Build the one AI read request of an import (AI2, AI4, AI6). Sends nothing. */
export function buildAiReadRequest(draft: NativeDraft, settings: AiReadSettings): AiReadRequest {
  return { model: settings.model || AI_READ_MODEL, max_tokens: AI_READ_MAX_OUTPUT_TOKENS, system: SYSTEM, messages: [{ role: 'user', content: JSON.stringify(aiReadPayload(draft)) }] };
}

/** AI4: the estimate shown before sending (≈ 4 characters per token, A) and whether the request is inside the caps. */
export function estimateAiRead(request: AiReadRequest): { input_tokens: number; max_output_tokens: number; within_cap: boolean } {
  const chars = request.system.length + request.messages.reduce((s, m) => s + m.content.length, 0);
  const input_tokens = Math.ceil(chars / 4);
  return { input_tokens, max_output_tokens: request.max_tokens, within_cap: input_tokens <= AI_READ_MAX_INPUT_TOKENS };
}
