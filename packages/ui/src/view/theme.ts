// Colours and tokens shared by the plan canvas and the charts (dataviz reference palette, light mode).
// Categorical slots are assigned in fixed order; sequential ramps are one hue, light → dark.

export const INK = { primary: '#0b0b0b', secondary: '#52514e', muted: '#898781', grid: '#e1e0d9', axis: '#c3c2b7' };
export const SURFACE = { chart: '#fcfcfb', page: '#f9f9f7' };

/** Categorical slots 1–8 (reference palette, light). */
export const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];

/** Actor state (spec §3.1 codes 1–7) → colour. Transit states take slots 1–4, dwelling states slots 7 / 5. */
export const STATE_NAME = ['inactive', 'routing', 'moving', 'queued', 'riding', 'stair', 'sitting', 'standing'] as const;
export const STATE_COLOUR = ['#898781', SERIES[0], SERIES[0], SERIES[1], SERIES[2], SERIES[2], SERIES[6], SERIES[4]];
/** Legend groups (routing and moving read as one "walking" group; riding and stair as "on a lift / stair"). */
export const STATE_GROUPS: { name: string; states: number[]; colour: string }[] = [
  { name: 'walking', states: [1, 2], colour: SERIES[0] },
  { name: 'queued', states: [3], colour: SERIES[1] },
  { name: 'lift / stair', states: [4, 5], colour: SERIES[2] },
  { name: 'sitting', states: [6], colour: SERIES[6] },
  { name: 'standing', states: [7], colour: SERIES[4] },
];

/** Observer codes (spec §10: 1 sitting · 2 standing · 3 walking · 4 interacting). */
export const CODE_NAME = ['absent', 'sitting', 'standing', 'walking', 'interacting'];
export const CODE_COLOUR = ['#898781', SERIES[6], SERIES[4], SERIES[0], SERIES[1]];

/** Encounter kinds (spec §10). */
/** Encounters on the plan (R3-FIX6b): a neutral style of their own, never a people-state fill: dark grey rings / links,
 *  solid = planned, dashed = chance, dotted and thin = co-presence. ENCOUNTER_COLOUR stays for the charts. */
export const ENCOUNTER_STYLE: Record<string, { ink: string; dash: number[]; width: number; alpha: number }> = {
  planned: { ink: '#2b2a28', dash: [], width: 2.5, alpha: 1 }, chance: { ink: '#2b2a28', dash: [5, 3], width: 2.5, alpha: 1 },
  copresence: { ink: '#6f6d67', dash: [1.5, 2.5], width: 1, alpha: 0.6 }, candidate: { ink: '#898781', dash: [2, 4], width: 1, alpha: 0.6 },
};
export const ENCOUNTER_COLOUR: Record<string, string> = { planned: SERIES[6], chance: SERIES[1], copresence: SERIES[0], candidate: SERIES[3] };

/** Trip purpose (sim-core PURPOSES order: none, desk, cafe, wc, meeting, core, out, visitor, other) → colour. */
export const PURPOSE_COLOUR = ['#c3c2b7', SERIES[6], SERIES[1], SERIES[0], SERIES[4], SERIES[2], SERIES[3], SERIES[7], '#898781'];
/** Flow lines (P6 review round 1, A10): one saturated hue no wall or room uses, alpha by volume. */
export const FLOW_LINE = '#3b4cc0';
/** Door arrows: one neutral ink ramp (light → dark with volume), so purpose colours stay distinct. */
export const FLOW_INK = ['#b9b7ae', '#8f8d85', '#66645e', '#3d3c39', '#1b1b1a'];

/** Sequential ramps (100 → 700): blue for dwell, orange for flow, violet for VGA integration, red for LOS. */
export const RAMP = {
  blue: ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95', '#0d366b'],
  orange: ['#fde3d6', '#f9bfa5', '#f4976f', '#eb6834', '#c9501f', '#9d3c14', '#6e290b'],
  violet: ['#e3e0fa', '#c4bdf3', '#a297ea', '#8070e0', '#6250d6', '#4a3aa7', '#312577'],
};
/** Fruin level of service A–F (ordinal; one red-orange hue light → dark). */
export const LOS_COLOUR: Record<string, string> = { A: '#f4ece4', B: '#f6d3b8', C: '#f1a87f', D: '#e57d52', E: '#d0502f', F: '#8f2412' };

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Colour at u ∈ [0, 1] along a ramp, linear between steps. */
export function rampAt(ramp: string[], u: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, u)) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(x)), f = x - i;
  const a = hex(ramp[i]), b = hex(ramp[i + 1]);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
export const rgb = (c: [number, number, number]) => `rgb(${c.map((v) => Math.round(v)).join(',')})`;
export { hex as hexToRgb };

/** Plan drawing. */
export const PLAN = {
  background: '#fcfcfb', room: '#f3f2ee', circulation: '#ebeae4', wall: '#3d3c39', door: '#fcfcfb', doorMark: '#898781',
  label: '#6f6d67', target: '#c3c2b7', stop: '#52514e', outline: '#1b1b1a',
};
