// Colours and tokens shared by the plan canvas and the charts (light mode).
// P6 visual review round 4 (R4-FIX3): one COLOUR_ROLES table. Every layer, chart and legend takes its colours from a
// role here, and no hex value belongs to two roles (test/colourRoles.test.ts), so a hue never carries two meanings:
//   neutral          paper, ink, walls, labels, hatch — no data meaning
//   flowLine         the single indigo of the flow lines (and the Replay "where people walk" field, same meaning)
//   doorArrow        the door-arrow grey ramp (its own scale and key, R4-FIX4b)
//   presenceHeat     warm grey → amber: time spent per m² (presence heat, dwell, density, A/B presence), never blue
//   purpose          one categorical set (Okabe-Ito base): trails, ribbons, Replay people and the activity chart
//   coreIdentity     catchment identity (Q1 cores, Q3 rooms): neutral greys, told apart by a letter / name, no hue
//   delta            B − A better / worse for B: blue = better, brown = worse (B − A maps and scorecard glyphs only)
//   descriptiveDelta B − A of a descriptive field: grey (less in B) ↔ ink (more in B)
//   queueLoss        congestion: time lost queueing (Q2), the Replay crowding grade A–F, over-capacity
//   encounters       one sequential ramp of encounter counts (Q4, A/B encounters, the encounter chart)
//   walkTime         one warm sequential ramp of walk times (Q1 / Q3 desk dots)
//   visibility       the violet visibility ramp (VGA)
//   selection        the selected finding / highlighted room
//   chartSeries      line-chart series: inks told apart by dash, no categorical hue
//   gazeHeat         G map (owner 2026-10-20, gaze): look-s per m², one green sequential ramp, floor and wall bands
//   exposure         E map (owner 2026-10-20, gaze): passer exposure per desk / room / zone cell, one rose ramp
//   gazeRef          gaze reference marks: sign-height lines, the 50 % peak band box, the gaze-cone outline
//   diagnosis        Plan diagnosis (owner 2026-10-22): the selected problem's rooms, the amenity rooms it names, the
//                    far desks it shades
//   quiet            quiet plan-first front door (owner 2026-11-03): one soft ochre for where people go and stay, a
//                    slate for where eyes go, pencil grey for notes and leaders; no traffic-light hue

export const COLOUR_ROLES = {
  neutral: {
    ink: '#0b0b0b', ink2: '#52514e', muted: '#898781', grid: '#e1e0d9', axis: '#c3c2b7',
    paper: '#fcfcfb', page: '#f9f9f7', room: '#f3f2ee', circulation: '#ebeae4', corridorLight: '#f8f7f3', wall: '#3d3c39', outline: '#1b1b1a',
    label: '#6f6d67', white: '#ffffff', encounterInk: '#2b2a28', hatchFill: '#e8e7e2', hatchInk: '#8f8d85', furniture: '#cfcdc6', poche: '#3d3c39',
  },
  flowLine: { line: '#3b4cc0', ramp: ['#e7e9f7', '#c6cbee', '#9fa8e2', '#7684d4', '#5465c9', '#3b4cc0', '#283788'] },
  doorArrow: ['#c9c6bd', '#a29f97', '#7b7871', '#57544e', '#34322f'],
  presenceHeat: ['#f1ede6', '#e9dcc4', '#e4c995', '#dfb064', '#d39236', '#b5741a', '#8a560f'],
  purpose: {
    none: '#b4b1a9', desk: '#0072b2', cafe: '#e69f00', wc: '#56b4e9', meeting: '#cc79a7', core: '#009e73', out: '#d55e00', visitor: '#b59a00', other: '#7d7a73',
    staying: '#a8a69f',
  },
  coreIdentity: ['#d8d5cc', '#aeaba1', '#c4c1b7', '#99968c', '#e6e4dd', '#b9b6ac', '#8c897f'],
  delta: ['#1f4e79', '#3f78a8', '#7aa6cc', '#b7d0e6', '#e3edf5', '#f2f1ec', '#f0e3d2', '#dcbf9b', '#bf9360', '#93652f', '#5f3d14'],
  descriptiveDelta: ['#9b978c', '#b3afa5', '#cac7be', '#dedcd5', '#ecebe6', '#f7f6f3', '#d9dbe0', '#b2b6bf', '#8a8f9b', '#5e6370', '#33363f'],
  queueLoss: {
    ramp: ['#f5dedb', '#e8b1aa', '#d27c72', '#b54a3f', '#8e2a20', '#651810'], over: '#b3261e',
    los: { A: '#f7efec', B: '#f1d2cb', C: '#e6a99e', D: '#d47668', E: '#b4473a', F: '#7d1d12' } as Record<string, string>,
  },
  encounters: ['#e6eef0', '#c4d8dc', '#9cbfc6', '#72a1ab', '#4c838f', '#2f6672', '#1b4952'],
  walkTime: ['#fbf0dc', '#f5d59f', '#ecae63', '#d98034', '#ad561b', '#723411'],
  visibility: ['#e3e0fa', '#c4bdf3', '#a297ea', '#8070e0', '#6250d6', '#4a3aa7', '#312577'],
  selection: '#c2185b',
  chartSeries: ['#262522', '#6b6862', '#9e9b93', '#45403a', '#857e74'],
  gazeHeat: ['#f1f6ec', '#d7ead0', '#b3d8a6', '#86bf78', '#5ca151', '#3a8236', '#1f5e22'],
  exposure: ['#f9ecf1', '#f0cddc', '#e3a6c1', '#d17ba1', '#b9527f', '#93335f', '#621a3d'],
  gazeRef: { line: '#2f5d8a', band: '#11120f', cone: '#d44a1c' },
  diagnosis: { problemFill: '#f6dfe3', amenityFill: '#d3e1e6', deskShade: '#d9813a' },
  quiet: { paper: '#fbfaf7', ink: '#2b2f2a', ink2: '#7a7f74', ochre: '#c28a3a', eyes: '#4f6f80', pencil: '#5d6470' },
} as const;
export type ColourRole = keyof typeof COLOUR_ROLES;

const N = COLOUR_ROLES.neutral, P = COLOUR_ROLES.purpose;

export const INK = { primary: N.ink, secondary: N.ink2, muted: N.muted, grid: N.grid, axis: N.axis };
export const SURFACE = { chart: N.paper, page: N.page };
/** Paper-white halo / plate behind text on the canvas. */
export const HALO = N.paper;
export const WHITE = N.white;

/** Actor state (spec §3.1 codes 1–7) → colour: the purpose set (R4-FIX3: Replay people take the same set). */
export const STATE_NAME = ['inactive', 'routing', 'moving', 'queued', 'riding', 'stair', 'sitting', 'standing', 'ramp'] as const;
export const STATE_COLOUR = [P.other, P.desk, P.desk, P.out, P.core, P.core, P.meeting, P.cafe, P.core];
/** Legend groups (routing and moving read as one "walking" group; riding and stair as "on a lift / stair"). */
export const STATE_GROUPS: { name: string; states: number[]; colour: string }[] = [
  { name: 'walking', states: [1, 2], colour: P.desk },
  { name: 'queued', states: [3], colour: P.out },
  { name: 'lift / stair', states: [4, 5], colour: P.core },
  { name: 'sitting', states: [6], colour: P.meeting },
  { name: 'standing', states: [7], colour: P.cafe },
  { name: 'ramp', states: [8], colour: P.core },
];

/** Observer codes (spec §10: 1 sitting · 2 standing · 3 walking · 4 interacting): the people set. */
export const CODE_NAME = ['absent', 'sitting', 'standing', 'walking', 'interacting'];
export const CODE_COLOUR = [P.other, P.meeting, P.cafe, P.desk, P.wc];

/** Encounters on the plan (R3-FIX6b): neutral inks, solid = planned, dashed = chance, dotted and thin = co-presence. */
export const ENCOUNTER_STYLE: Record<string, { ink: string; dash: number[]; width: number; alpha: number }> = {
  planned: { ink: N.encounterInk, dash: [], width: 2.5, alpha: 1 }, chance: { ink: N.encounterInk, dash: [5, 3], width: 2.5, alpha: 1 },
  copresence: { ink: N.label, dash: [1.5, 2.5], width: 1, alpha: 0.6 }, candidate: { ink: N.muted, dash: [2, 4], width: 1, alpha: 0.6 },
};
/** Encounter kinds in the charts: three steps of the one encounter ramp. */
const E = COLOUR_ROLES.encounters;
export const ENCOUNTER_COLOUR: Record<string, string> = { planned: E[6], chance: E[4], copresence: E[2], candidate: E[1] };

/** Trip purpose (sim-core PURPOSES order: none, desk, cafe, wc, meeting, core, out, visitor, other) → colour. */
export const PURPOSE_COLOUR = [P.none, P.desk, P.cafe, P.wc, P.meeting, P.core, P.out, P.visitor, P.other];
/** People staying (sitting / standing) next to the trails. */
export const STAYING = P.staying;
/** Flow lines: one indigo no other layer uses. */
export const FLOW_LINE = COLOUR_ROLES.flowLine.line;
/** Door arrows: their own grey ramp, light → dark with volume (R4-FIX4b). */
export const DOOR_ARROW = COLOUR_ROLES.doorArrow;
/** @deprecated name kept for the 3D overlay: the door-arrow ramp. */
export const FLOW_INK = DOOR_ARROW;

/** Sequential ramps by meaning (light → dark). */
export const RAMPS = {
  gaze: [...COLOUR_ROLES.gazeHeat],
  exposure: [...COLOUR_ROLES.exposure],
  presence: [...COLOUR_ROLES.presenceHeat],
  walking: [...COLOUR_ROLES.flowLine.ramp],
  encounters: [...COLOUR_ROLES.encounters],
  walkTime: [...COLOUR_ROLES.walkTime],
  visibility: [...COLOUR_ROLES.visibility],
  queueLoss: [...COLOUR_ROLES.queueLoss.ramp],
};
/** Crowding grade A–F (ordinal; congestion hue). */
export const LOS_COLOUR: Record<string, string> = COLOUR_ROLES.queueLoss.los;
/** Over capacity / over 100 % (congestion). */
export const OVER = COLOUR_ROLES.queueLoss.over;
/** Catchment identity greys (Q1 cores, Q3 rooms). */
export const CATCH_GREYS = [...COLOUR_ROLES.coreIdentity];
/** B − A diverging pair (better for B = blue end, worse = brown end) and the descriptive grey ↔ ink pair. */
export const DELTA = [...COLOUR_ROLES.delta];
export const DESCRIPTIVE_DELTA = [...COLOUR_ROLES.descriptiveDelta];
export const DELTA_BETTER = COLOUR_ROLES.delta[0];
export const DELTA_WORSE = COLOUR_ROLES.delta[9];
export const SELECTION = COLOUR_ROLES.selection;
/** Gaze reference marks (sign-height lines, peak band, gaze cone). */
export const GAZE_REF = COLOUR_ROLES.gazeRef;
/** Plan diagnosis: selected problem's rooms, the amenity rooms it names, its shaded desks. */
export const DIAGNOSIS = COLOUR_ROLES.diagnosis;
/** Line-chart series inks and their dash patterns (SVG stroke-dasharray). */
export const CHART_SERIES = [...COLOUR_ROLES.chartSeries];
export const CHART_DASH = ['', '6 3', '2 2', '8 3 2 3', '1 3'];

export const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Colour at u ∈ [0, 1] along a ramp, linear between steps. */
export function rampAt(ramp: readonly string[], u: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, u)) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(x)), f = x - i;
  const a = hex(ramp[i]), b = hex(ramp[i + 1]);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
export const rgb = (c: [number, number, number]) => `rgb(${c.map((v) => Math.round(v)).join(',')})`;
export { hex as hexToRgb };
/** Relative luminance (0 dark … 1 light) of a CSS hex or rgb() colour, for text-on-fill contrast (R4-FIX7d). */
export function luminance(c: string): number {
  const m = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(c.replace(/\s/g, ''));
  const [r, g, b] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : hex(c);
  const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
/** rgba() of a hex at alpha a. */
export const withAlpha = (h: string, a: number) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };

/** Plan drawing. */
export const PLAN = {
  background: N.paper, room: N.room, circulation: N.circulation, corridorLight: N.corridorLight, wall: N.wall, door: N.paper, doorMark: N.muted,
  label: N.label, target: N.axis, stop: N.ink2, outline: N.outline, furniture: N.furniture, poche: N.poche, hatchFill: N.hatchFill, hatchInk: N.hatchInk,
};
/** Quiet front door (owner 2026-11-03). */
export const QUIET = COLOUR_ROLES.quiet;

/** Owner-approved design-study annotations. Data ramps retain their existing quantitative meanings. */
export const STUDY = { edit: '#b84424', editWash: 'rgba(184,68,36,0.12)', existing: '#52615e' };
