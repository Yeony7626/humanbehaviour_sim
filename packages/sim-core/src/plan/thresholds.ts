// Thresholds, grade levels and exits (spec §1.2 "Thresholds", `levels[].grade`, `entrances[].exit`; §1.3 rules 2, 4, 6, 13;
// owner 2026-10-22, D1–D10, step 1). The loader keeps `kind`, the kind-only fields, `grade` and `exit` exactly as stated
// (rule 13); this module is the derived view every reader uses: `resolveThreshold` (kind, walk, sight as an element, the
// steps / ramp crossing), `isGrade`, `isExit`, and the rule checks the loader runs on the file as stated.
import type { Door, Entrance, Level, Obstacle, SeeThrough, ThresholdKind } from './schema';
import { SEE_THROUGH, THRESHOLD_KINDS } from './schema';

/** Passable kinds (§1.2): a room-graph edge, opens the walk-grid boundary, emits `door_crossing`. */
export const PASSABLE_KINDS: ReadonlySet<ThresholdKind> = new Set(['door', 'opening', 'steps', 'ramp']);

/** Kind-only fields per kind (§1.2 table). `width_m` and `rooms` apply to every kind. */
export const KIND_FIELDS: Record<ThresholdKind, readonly string[]> = {
  door: ['swing', 'leaf_into_path', 'access_controlled'],
  opening: [],
  glazed: ['see_through', 'band_m', 'transmission'],
  half: ['height_m'],
  steps: ['rise_m', 'length_m'],
  ramp: ['rise_m', 'length_m', 'speed_factor'],
};
/** Every field that belongs to one kind only. */
export const KIND_ONLY_FIELDS: readonly string[] = [...new Set(Object.values(KIND_FIELDS).flat())];

/** Defaults (§1.2, §15.8; all A except the steps length, D as stair links). */
export const HALF_HEIGHT_M = 1.1;
export const STEPS_LENGTH_PER_RISE = 1.6;
export const RAMP_LENGTH_PER_RISE = 12;
export const RAMP_SPEED_FACTOR = 0.9;

/** The resolved threshold (derived view; the entry itself is untouched). */
export interface Threshold {
  id: string; level: string; kind: ThresholdKind;
  /** door, opening, steps, ramp. */
  passable: boolean;
  /** door only: capacity token bucket, swing, leaf, access control. */
  capped: boolean;
  /** steps / ramp: the crossing hold (state 5): traversal length along the slope and how its speed is set. */
  crossing: null | { mode: 'steps' | 'ramp'; rise_m: number; length_m: number; speed_factor: number };
  /** glazed / half: sight as a segment element (§1.2 table, §11.1); null = open full height (door, opening, steps, ramp). */
  sight: null | { see_through: SeeThrough; band_m?: [number, number]; transmission?: number; bottom_m: 0; height_m: number | 'ceiling' };
}

export const thresholdKind = (d: Pick<Door, 'kind'>): ThresholdKind => d.kind ?? 'door';
export const isPassable = (d: Pick<Door, 'kind'>) => PASSABLE_KINDS.has(thresholdKind(d));
/** A door in the §1.2 sense (capacity bucket, door `queue` records). */
export const isDoorKind = (d: Pick<Door, 'kind'>) => thresholdKind(d) === 'door';

export function resolveThreshold(d: Door): Threshold {
  const kind = thresholdKind(d);
  const t: Threshold = { id: d.id, level: d.level, kind, passable: PASSABLE_KINDS.has(kind), capped: kind === 'door', crossing: null, sight: null };
  if (kind === 'steps' || kind === 'ramp') {
    const rise = d.rise_m ?? 0;
    t.crossing = {
      mode: kind, rise_m: rise,
      length_m: d.length_m ?? (kind === 'steps' ? STEPS_LENGTH_PER_RISE : RAMP_LENGTH_PER_RISE) * rise,
      speed_factor: kind === 'ramp' ? d.speed_factor ?? RAMP_SPEED_FACTOR : 1,
    };
  }
  if (kind === 'glazed') {
    t.sight = { see_through: d.see_through ?? 'glazed', bottom_m: 0, height_m: 'ceiling' };
    if (d.band_m) t.sight.band_m = d.band_m;
    if (d.transmission !== undefined) t.sight.transmission = d.transmission;
  }
  if (kind === 'half') t.sight = { see_through: 'solid', bottom_m: 0, height_m: d.height_m ?? HALF_HEIGHT_M };
  return t;
}

/**
 * The segment element a glazed or half threshold is for sight (§1.2 table; §11.1 "treated exactly as a segment element
 * with its resolved properties", `walk` blocks); null for the open kinds. A glazed top is `ceiling_m` (top ≥ the ceiling).
 */
export function thresholdElement(d: Door, ceiling_m: number): Obstacle | null {
  const s = resolveThreshold(d).sight;
  if (!s) return null;
  const o: Obstacle = { id: d.id, level: d.level, segment: d.segment, height_m: s.height_m === 'ceiling' ? ceiling_m : s.height_m, bottom_m: 0, see_through: s.see_through, walk: 'blocks' };
  if (s.band_m) o.band_m = s.band_m;
  if (s.transmission !== undefined) o.transmission = s.transmission;
  return o;
}

/** A grade level has a street at its floor (§1.2): `grade` as stated, else `kind = "ground"`. */
export const isGrade = (l: Pick<Level, 'kind' | 'grade'>) => l.grade ?? l.kind === 'ground';
/** An exit entrance (§1.2): `exit` as stated, else true for a street entrance. */
export const isExit = (e: Pick<Entrance, 'kind' | 'exit'>) => e.exit ?? e.kind === 'street';

/**
 * Rule checks on one `doors[]` entry as stated (§1.2): the kind (`E_THRESHOLD_KIND`) and its fields (`E_THRESHOLD_FIELD`).
 * Returns the first problem as `{code, field, message}`, or null.
 */
export function checkThreshold(d: any): { code: string; field: string; message: string } | null {
  const kind = d.kind ?? 'door';
  if (!(THRESHOLD_KINDS as readonly unknown[]).includes(kind))
    return { code: 'E_THRESHOLD_KIND', field: 'kind', message: `kind "${String(d.kind)}" is not one of ${THRESHOLD_KINDS.join(', ')}` };
  const k = kind as ThresholdKind, own = KIND_FIELDS[k];
  const bad = (field: string, message: string) => ({ code: 'E_THRESHOLD_FIELD', field, message });
  for (const f of KIND_ONLY_FIELDS) if (d[f] !== undefined && !own.includes(f)) return bad(f, `${f} is not a field of a ${k} threshold`);
  const pos = (f: string) => d[f] === undefined || (typeof d[f] === 'number' && d[f] > 0);
  if (k === 'steps' || k === 'ramp') {
    if (!(typeof d.rise_m === 'number' && d.rise_m > 0)) return bad('rise_m', `${k} needs rise_m > 0`);
    if (!pos('length_m')) return bad('length_m', 'length_m must be > 0');
    if (k === 'ramp' && d.speed_factor !== undefined && !(typeof d.speed_factor === 'number' && d.speed_factor > 0 && d.speed_factor <= 1)) return bad('speed_factor', 'speed_factor must be in (0, 1]');
  }
  if (k === 'half' && !pos('height_m')) return bad('height_m', 'height_m must be > 0');
  if (k === 'glazed') {
    const st = d.see_through ?? 'glazed';
    if (!(SEE_THROUGH as readonly unknown[]).includes(st) || st === 'solid') return bad('see_through', `see_through "${String(d.see_through)}" must be glazed, frosted or perforated`);
    const band = d.band_m;
    if (st === 'frosted' && !(Array.isArray(band) && band.length === 2 && band.every(Number.isFinite) && band[0] >= 0 && band[0] < band[1])) return bad('band_m', 'frosted needs band_m [z0, z1], 0 ≤ z0 < z1');
    if (st !== 'frosted' && band !== undefined) return bad('band_m', 'band_m needs see_through "frosted"');
    if (st === 'perforated' && !(typeof d.transmission === 'number' && d.transmission >= 0 && d.transmission <= 1)) return bad('transmission', 'perforated needs transmission in [0, 1]');
    if (st !== 'perforated' && d.transmission !== undefined) return bad('transmission', 'transmission needs see_through "perforated"');
  }
  return null;
}

/** The kind and kind-only fields of a stated entry, exactly as stated (rule 13), for the loaded door. */
export function statedThresholdFields(d: any): Partial<Door> {
  const out: any = {};
  if (d.kind !== undefined) out.kind = d.kind;
  for (const f of KIND_FIELDS[(d.kind ?? 'door') as ThresholdKind]) if (!KIND_FIELDS.door.includes(f) && d[f] !== undefined) out[f] = d[f];
  return out;
}

/** The kind's noun for cards and charts (§11.3): door, opening, glazed screen, half wall, steps, ramp. */
export const THRESHOLD_NOUN: Record<ThresholdKind, string> = { door: 'door', opening: 'opening', glazed: 'glazed screen', half: 'half wall', steps: 'steps', ramp: 'ramp' };
