// Element presets (spec §11.2 "UI contract"; owner 2026-10-20, elements): a UI table of property values, generic across
// office, residential and mixed-use plans — never office-only wording. Every value is an assumption (A); `name` and
// `category` are filled from the preset and are never read by the model. Seat / counter / gathering uses are stored and
// shown only ("Layer 1, not simulated yet").
import type { Obstacle } from '@behavior-sim/sim-core';

export type PresetShape = 'segment' | 'polygon';
export interface ElementPreset {
  key: string; label: string; shape: PresetShape;
  /** Polygon presets: default footprint width × depth [m] (drawn centred on the click, rotated with the element). */
  size?: [number, number];
  /** Segment presets: default length [m] for a one-click placement. */
  length?: number;
  /** §1.2 fields set by the preset (id, level and geometry come from the placement). */
  fields: Omit<Obstacle, 'id' | 'level' | 'polygon' | 'segment'>;
  hint: string;
}

/** The palette, in display order (A: all values). */
export const ELEMENT_PRESETS: readonly ElementPreset[] = [
  { key: 'wall', label: 'wall', shape: 'segment', length: 3, fields: { height_m: 2.7, see_through: 'solid', walk: 'blocks', category: 'wall' }, hint: 'full height, opaque; blocks walking and sight' },
  { key: 'half-wall', label: 'half wall', shape: 'segment', length: 3, fields: { height_m: 1.1, see_through: 'solid', walk: 'blocks', category: 'half wall' }, hint: '1.1 m: seated eyes are hidden, standing eyes see over it' },
  { key: 'glazed', label: 'glazed partition', shape: 'segment', length: 3, fields: { height_m: 2.7, see_through: 'glazed', walk: 'blocks', category: 'glazed partition' }, hint: 'full height glass: blocks walking, not sight' },
  { key: 'frosted', label: 'frosted partition', shape: 'segment', length: 3, fields: { height_m: 2.7, see_through: 'frosted', band_m: [0.9, 1.8], walk: 'blocks', category: 'frosted partition' }, hint: 'glass with a frosted band 0.9–1.8 m: hides the band, clear above and below' },
  { key: 'screen', label: 'screen', shape: 'segment', length: 1.6, fields: { height_m: 1.5, see_through: 'solid', walk: 'blocks', category: 'screen' }, hint: '1.5 m free-standing screen' },
  { key: 'perforated', label: 'perforated screen', shape: 'segment', length: 1.6, fields: { height_m: 1.5, see_through: 'perforated', transmission: 0.5, walk: 'blocks', category: 'perforated screen' }, hint: '1.5 m, lets half the sight through (transmission 0.5)' },
  { key: 'column', label: 'column', shape: 'polygon', size: [0.4, 0.4], fields: { height_m: 2.7, see_through: 'solid', walk: 'blocks', category: 'column' }, hint: '0.4 × 0.4 m, full height' },
  { key: 'couch', label: 'couch / sofa', shape: 'polygon', size: [2.0, 0.9], fields: { height_m: 0.8, see_through: 'solid', walk: 'blocks', use: 'seat', capacity: 3, category: 'couch' }, hint: '0.8 m back; seat use (seating behaviour comes later)' },
  { key: 'bench', label: 'bench', shape: 'polygon', size: [1.6, 0.5], fields: { height_m: 0.45, see_through: 'solid', walk: 'blocks', use: 'seat', capacity: 3, category: 'bench' }, hint: '0.45 m; seat use (seating behaviour comes later)' },
  { key: 'table', label: 'social / gathering table', shape: 'polygon', size: [1.8, 0.9], fields: { height_m: 0.75, see_through: 'solid', walk: 'blocks', use: 'gathering', capacity: 6, category: 'gathering table' }, hint: '0.75 m; gathering use (seating behaviour comes later)' },
  { key: 'island', label: 'kitchen island', shape: 'polygon', size: [2.4, 1.0], fields: { height_m: 0.9, see_through: 'solid', walk: 'blocks', use: 'counter', category: 'kitchen island' }, hint: '0.9 m; counter use (seating behaviour comes later)' },
  { key: 'counter', label: 'counter', shape: 'polygon', size: [2.0, 0.6], fields: { height_m: 1.05, see_through: 'solid', walk: 'blocks', use: 'counter', category: 'counter' }, hint: '1.05 m; counter use (seating behaviour comes later)' },
  { key: 'shelving', label: 'shelving', shape: 'polygon', size: [1.2, 0.4], fields: { height_m: 1.8, see_through: 'solid', walk: 'blocks', category: 'shelving' }, hint: '1.8 m' },
  { key: 'planter', label: 'planter', shape: 'polygon', size: [0.8, 0.8], fields: { height_m: 1.2, see_through: 'solid', walk: 'blocks', category: 'planter' }, hint: '1.2 m with planting' },
];

export const presetOf = (key: string) => ELEMENT_PRESETS.find((p) => p.key === key);
