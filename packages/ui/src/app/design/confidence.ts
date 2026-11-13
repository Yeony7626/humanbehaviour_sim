// Confidence labels (owner decision 2026-10-20, verbatim: "Yes: add per-finding confidence labels (geometry exact / sourced
// behaviour / assumption-driven / artefact) and robustness checks …"). ONE table: which parameters drive each metric and
// finding kind, with the source of each parameter as spec §2.1 marks it (S-codes / T-codes = sourced, D = derived from a
// source, A = assumption). The class of a number:
//   geometry   — "geometry · exact": from the drawing alone (walk distances, egress, catchments); walk seconds are metres ÷
//                the mean free walking speed, a unit conversion that scales A and B alike;
//   sourced    — "sourced behaviour": driven by parameters that carry a source in spec §2.1 (Tabak trip rates and
//                durations, lunch timing, the lift model, walking speeds, door flow, speed–density);
//   assumption — "assumption-driven": at least one driving parameter is labelled A (lunch location shares, the 1.5 m
//                encounter radius applied to desks, facing angle, visitor handling, hot-desk weights, the 2 pp band);
//   artefact   — a known model artefact (WC fallback point, reception staff stacking, the model flags already shown as
//                model notes): greyed, never a design finding.
// The labels say what a number is built on; whether an A/B verdict survives other values of the assumptions is the
// robustness check (ab/robustness.ts).
import type { Plan, RunConfig } from '@behavior-sim/sim-core';
import type { Finding, Answer } from './findings';
import type { DesignModel, MetricDef } from './model';
import type { Question } from './model';

export type ConfidenceClass = 'geometry' | 'sourced' | 'assumption' | 'artefact';
export const CONFIDENCE_LABEL: Record<ConfidenceClass, string> = { geometry: 'geometry · exact', sourced: 'sourced behaviour', assumption: 'assumption-driven', artefact: 'artefact' };
/** Weakest wins when a line combines parts (an Answer quoting a walk and a crowd). */
const RANK: Record<ConfidenceClass, number> = { geometry: 0, sourced: 1, assumption: 2, artefact: 3 };

/** A driving parameter: what it is in plain words, its source as spec §2.1 marks it, and whether it is an assumption (A). */
export interface Driver { id: string; what: string; source: string; kind: 'plan' | 'unit' | 'sourced' | 'A' }

/** The parameter catalogue (spec §2.1 values and source marks). */
export const DRIVERS = {
  plan: { what: 'the drawing: rooms, doors, desks, cores and their distances', source: 'plan', kind: 'plan' },
  code: { what: 'exit travel limit 45 m sprinklered / 40 m unsprinklered (sprinklered assumed for the verdict)', source: 'NBC / VBBL 3.4.2.5', kind: 'plan' },
  walk_speed_unit: { what: 'walk seconds = metres ÷ mean free walking speed 1.34 m/s', source: 'Weidmann 1993 (S1)', kind: 'unit' },
  speed: { what: 'free walking speed 1.34 ± 0.26 m/s per person', source: 'Weidmann 1993 (S1)', kind: 'sourced' },
  kladek: { what: 'speed–density relation and 5.4 people / m² jam density', source: 'Kladek / Weidmann (S4), Seyfried 2005 (S5)', kind: 'sourced' },
  door: { what: 'door flow 2.25 people / m / s', source: 'Daamen & Hoogendoorn 2010 (S8)', kind: 'sourced' },
  trips: { what: 'trips a day: WC 2.8, café 3.8 drinks (print 1.5 is A)', source: 'Tabak 2008, Tables 9.5–9.6 (S20)', kind: 'sourced' },
  dwell: { what: 'time per visit: WC 155 s, café 166 s', source: 'T17; Tabak 2008 Table 9.6 (S20)', kind: 'sourced' },
  lunch_timing: { what: 'lunch taken 90 %, starts about 12:15, lasts about 28 min', source: 'Tabak 2008 pp. 123–126 (S20)', kind: 'sourced' },
  bounded_office_day: { what: 'bounded work hours, arrival distribution and one reserved lunch for eligible generated office employees', source: 'bounded office-day assumptions (A), applied run configuration', kind: 'A' },
  supplied_schedules: { what: 'explicitly supplied actor schedules and planned events', source: 'supplied scenario inputs (A), applied run configuration', kind: 'A' },
  supplied_trip_rules: { what: 'runtime intermediate-trip rules for eligible explicitly supplied actors', source: 'applied trip parameters and runtime eligibility rules; schedule assumption (A)', kind: 'A' },
  lift: { what: 'lift model: 25 s dispatch interval, wait 0.55 × interval, car capacity, boarding 1.2 s', source: 'lift-traffic studies (S10 S11 S12; interval and 0.55 derived, D)', kind: 'sourced' },
  meeting: { what: 'meetings: 60 min, 3–7 people, one random 09:00–11:30 and one at 14:00', source: 'Goldstein et al. 2011 (S16)', kind: 'sourced' },
  lunch_location: { what: 'where lunch is eaten: desk 0.45 · café 0.30 · out of the building 0.25', source: 'assumption (A), bounded by press surveys', kind: 'A' },
  cafe_urge: { what: 'shape of the café urge (time since the last drink)', source: 'assumption (A) on Tabak’s urge rule (S20)', kind: 'A' },
  stair_share: { what: 'stair vs lift choice beyond ±1 floor', source: 'S10 for ±1 floor; beyond it assumption (A)', kind: 'A' },
  visitor: { what: 'visitors wait 2–5 min, then the host takes them to the meeting room or desk', source: 'assumption (A), no source found', kind: 'A' },
  reception_dwell: { what: 'reception check-in 90 s', source: 'assumption (A)', kind: 'A' },
  enc_radius: { what: '1.5 m encounter radius (the same radius decides who “sits near” whom, so desk pitch matters)', source: 'badge studies (S41 S42); its use on desks an assumption (A)', kind: 'A' },
  enc_facing: { what: 'facing within 60° for an encounter', source: 'assumption (A)', kind: 'A' },
  occupancy: { what: 'people per desk of the scenario (the scenes: one person per desk)', source: 'k_meas 0.41 / 0.68 (S15); scenes 1.0, assumption (A)', kind: 'A' },
  nia: { what: 'density = people present per 100 m² of the plate as drawn', source: 'assumption (A)', kind: 'A' },
  hot_desk: { what: 'hot-desk choice: window side × 1.0, away from circulation × 0.5, noise 0.25', source: 'assumption (A), a model default', kind: 'A' },
  band_pp: { what: 'materiality band for shares: 2 percentage points', source: 'assumption (A)', kind: 'A' },
} as const satisfies Record<string, Omit<Driver, 'id'>>;
export type DriverId = keyof typeof DRIVERS;

/** Known model artefacts (owner list 2026-10-20 and the model notes the findings already carry). */
export const ARTEFACTS = {
  wc_point: 'WC fallback point: every WC user stands on one spot (no stall targets), so encounters and crowding gather there',
  reception_stack: 'reception staff stack on one counter point (open item 1.7), so people are held and meet there',
  one_place: 'a one-place room with a visitor: a visit, not crowding',
  utilisation_flag: 'desk utilisation over 100 %: two people given one desk (model flag)',
} as const;
export type ArtefactId = keyof typeof ARTEFACTS;

interface Entry { cls: ConfidenceClass; drivers: DriverId[]; artefact?: ArtefactId; note?: string }

const G: DriverId[] = ['plan', 'walk_speed_unit'];
const QUEUE: DriverId[] = ['door', 'lift', 'trips', 'dwell', 'lunch_timing', 'speed', 'kladek'];
const HELD: DriverId[] = ['kladek', 'trips', 'dwell', 'lunch_timing', 'speed'];
const ENC: DriverId[] = ['enc_radius', 'enc_facing', 'trips', 'lunch_timing'];

/**
 * THE table (owner decision 2026-10-20): every metric key of the registry (`metricDefs`; `amenity_*` rows by pattern) and
 * every finding kind (id prefix) → class and driving parameters. Order of the finding prefixes matters (longest first).
 */
export const CONFIDENCE_TABLE: { metrics: Record<string, Entry>; findings: [prefix: string, entry: Entry][] } = {
  metrics: {
    core_walk_mean_s: { cls: 'geometry', drivers: G },
    core_walk_p90_s: { cls: 'geometry', drivers: G },
    core_cross_share: { cls: 'geometry', drivers: ['plan'] },
    egress_max_m: { cls: 'geometry', drivers: ['plan'] },
    egress_mean_m: { cls: 'geometry', drivers: ['plan'] },
    egress_over_sprinklered: { cls: 'geometry', drivers: ['plan', 'code'], note: 'the count is exact; whether 45 m (sprinklered) or 40 m applies is the building’s sprinkler status' },
    egress_over_unsprinklered: { cls: 'geometry', drivers: ['plan', 'code'] },
    'amenity_*': { cls: 'geometry', drivers: G },
    lift_wait_mean_s: { cls: 'sourced', drivers: ['lift', 'lunch_timing'] },
    lift_wait_p95_s: { cls: 'sourced', drivers: ['lift', 'lunch_timing'] },
    stair_share: { cls: 'assumption', drivers: ['stair_share'] },
    vertical_trips: { cls: 'assumption', drivers: ['stair_share', 'trips', 'lunch_location'] },
    queue_delay_total_ps: { cls: 'sourced', drivers: QUEUE },
    queue_delay_worst_ps: { cls: 'sourced', drivers: QUEUE },
    queue_max: { cls: 'sourced', drivers: QUEUE },
    queue_wait_mean_s: { cls: 'sourced', drivers: QUEUE },
    queue_wait_p95_s: { cls: 'sourced', drivers: QUEUE },
    held_total_ps: { cls: 'sourced', drivers: HELD },
    held_worst_ps: { cls: 'sourced', drivers: HELD },
    held_cafe_ps: { cls: 'assumption', drivers: [...HELD, 'lunch_location', 'cafe_urge'] },
    cafe_peak_per_seat: { cls: 'assumption', drivers: ['trips', 'dwell', 'lunch_timing', 'lunch_location', 'cafe_urge'] },
    utilisation_average: { cls: 'assumption', drivers: ['occupancy'] },
    utilisation_peak_hour: { cls: 'assumption', drivers: ['occupancy'] },
    rooms_over_capacity: { cls: 'assumption', drivers: ['meeting', 'visitor'] },
    encounters_nonwc_per_ph: { cls: 'assumption', drivers: ENC },
    encounters_nonwc_density: { cls: 'assumption', drivers: [...ENC, 'nia'] },
    encounters_per_ph: { cls: 'artefact', drivers: ENC, artefact: 'wc_point' },
    chance_encounters_per_person_hour: { cls: 'artefact', drivers: ENC, artefact: 'wc_point' },
    copresence_share: { cls: 'assumption', drivers: ['enc_radius'] },
    copresence_episodes_per_ph: { cls: 'assumption', drivers: ['enc_radius'] },
    encounters_circulation_share: { cls: 'assumption', drivers: ENC },
  },
  findings: [
    ['egress-over', { cls: 'geometry', drivers: ['plan', 'code'] }],
    ['core-far-', { cls: 'geometry', drivers: G }],
    ['core-cross-', { cls: 'geometry', drivers: ['plan'] }],
    ['amenity-level-', { cls: 'geometry', drivers: G }],
    ['amenity-far-', { cls: 'geometry', drivers: G }],
    // The brief lists the lift model as sourced behaviour; the card stays a model note (its number follows the interval).
    ['lift-wait', { cls: 'sourced', drivers: ['lift', 'lunch_timing'], note: 'the wait follows from the assumed dispatch interval, not from the plan' }],
    ['pinch-group-', { cls: 'sourced', drivers: QUEUE }],
    ['pinch-', { cls: 'sourced', drivers: QUEUE }],
    ['held-', { cls: 'sourced', drivers: HELD }],
    ['crowd-one-place', { cls: 'artefact', drivers: ['visitor'], artefact: 'one_place' }],
    ['crowd-', { cls: 'assumption', drivers: ['meeting', 'visitor'] }],
    ['util-', { cls: 'artefact', drivers: ['occupancy'], artefact: 'utilisation_flag' }],
    ['encounters-where', { cls: 'assumption', drivers: ENC }],
  ],
};

/** Finding kinds (prefixes) of the table, for the completeness test. */
export const FINDING_KINDS = CONFIDENCE_TABLE.findings.map(([p]) => p);

/** The confidence of one number or line: class, chip label, drivers, the assumptions named, artefact and tooltip. */
export interface Confidence { cls: ConfidenceClass; label: string; drivers: Driver[]; assumptions: string[]; artefact?: string; note?: string; tip: string }

const boundedOfficeDay = (config: RunConfig | undefined) => config?.parameters.office_day && !config.population.actors.length ? config.parameters.office_day : undefined;
const generatedDrivers = new Set<DriverId>(['trips', 'dwell', 'lunch_timing', 'bounded_office_day', 'meeting', 'lunch_location', 'cafe_urge', 'visitor', 'occupancy', 'hot_desk']);
/** Explicit actors can still take runtime trips; supplying actors bypasses generation, not the event manager. */
function suppliedTripTags(config: RunConfig, plan?: Plan): string[] {
  const anchored = config.population.actors.some(actor => actor.anchor && actor.trips !== false && (!plan || plan.rooms.some(room => room.id === actor.anchor && room.tag !== 'unit')));
  return anchored ? Object.entries(config.parameters.intermediate.per_day).filter(([tag, rate]) => (rate ?? 0) > 0 && ['wc', 'cafe-kitchen', 'print-aux'].includes(tag) && (!plan || plan.rooms.some(room => room.tag === tag))).map(([tag]) => tag) : [];
}
const quantity = (value: number) => Number(value.toFixed(3));
const clockTime = (seconds: number) => `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}`;
const driver = (id: DriverId, config?: RunConfig, plan?: Plan): Driver => {
  const d = { id, ...DRIVERS[id] };
  const actors = config?.population.actors ?? [];
  if (config && actors.length) {
    if (id === 'supplied_schedules') {
      const arrivals = actors.map(actor => actor.arrive_s), events = config.population.events;
      return { ...d, what: `${actors.length} explicitly supplied actor schedules; arrivals ${quantity(Math.min(...arrivals))}–${quantity(Math.max(...arrivals))} s after the observation starts; ${events.length} supplied planned event${events.length === 1 ? '' : 's'}${events.length ? ` (${[...new Set(events.map(event => event.kind))].join(', ')})` : ''}; ${config.run.duration_s} s observation window. Agendas specify destinations and departure rules. The population generator is bypassed: its lunch timing, meeting timetable and hot-desk assignment do not apply. Unspecified agenda dwell can still use programme defaults; physical movement and eligible runtime activity rules still apply` };
    }
    if (id === 'supplied_trip_rules') {
      const rates = suppliedTripTags(config, plan).map(tag => `${tag}: ${config.parameters.intermediate.per_day[tag as keyof typeof config.parameters.intermediate.per_day]} per 8 present hours`).join('; ');
      return { ...d, what: `runtime intermediate trips remain possible for supplied actors with a valid non-residential anchor and trips enabled: configured rates ${rates}. Trips require dwelling at an eligible anchor and a matching destination; public-room staff are restricted to WC trips. Configured visit-duration and café-urge rules still apply where eligible. This describes eligibility, not observed trips` };
    }
    if (id === 'speed') {
      const overrides = actors.filter(actor => actor.speed_mps !== undefined).map(actor => actor.speed_mps!);
      return { ...d, what: `configured free walking speed ${config.parameters.speed.free_mean_mps} ± ${config.parameters.speed.free_sd_mps} m/s for actors without a supplied speed; ${overrides.length} of ${actors.length} actors have supplied speed overrides${overrides.length ? ` (${quantity(Math.min(...overrides))}–${quantity(Math.max(...overrides))} m/s)` : ''}`, source: 'walking-speed model: Weidmann 1993 (S1); applied parameters and supplied actor overrides' };
    }
  }
  const day = boundedOfficeDay(config);
  if (id === 'bounded_office_day' && day) return { ...d,
    what: `eligible generated office employees (open-plan / cellular occupants and reception staff on office plans): ${quantity(day.work_s[0] / 3600)}–${quantity(day.work_s[1] / 3600)} h work plus one reserved ${quantity(day.lunch_s[0] / 60)}–${quantity(day.lunch_s[1] / 60)} min lunch; arrivals ${clockTime(day.arrival_window_s[0])}–${clockTime(day.arrival_window_s[1])}, with ${quantity(day.rush_share * 100)}% in ${clockTime(day.rush_window_s[0])}–${clockTime(day.rush_window_s[1])}. Lunch starts halfway through each person's work hours; departure is arrival + work + lunch. The observation window can clip the recorded shift or lunch. This rule excludes visitors, public-room staff and scripted actors`,
  };
  if (id === 'door' && config) {
    const p = config.parameters.door, impaired = config.profiles.some(profile => profile.mobility.impaired_share >= .05);
    return { ...d, what: `door flow: ${quantity(Math.min(p.ceiling, impaired ? p.rate_impaired : p.rate_p_per_m_s))} people / m / s for doors without a leaf in the path (${impaired ? 'at least one configured profile has mobility-impaired share ≥ 5%' : 'every configured profile has mobility-impaired share below 5%'}); a leaf in the path takes precedence at ${quantity(Math.min(p.ceiling, p.rate_leaf_into_path))} people / m / s; configured ceiling ${p.ceiling}. These are model rates, not measured doorway capacities`, source: 'door-flow model: Daamen & Hoogendoorn 2010 (S8); rates and profile threshold from the applied run configuration and model rule' };
  }
  return d;
};
const metricEntry = (key: string): Entry | undefined => {
  const base = key.replace(/__per_(arrived|present)_person$/, '');
  return CONFIDENCE_TABLE.metrics[base] ?? (/^amenity_.+_(mean|p90)_s$/.test(base) ? CONFIDENCE_TABLE.metrics['amenity_*'] : undefined);
};
const findingEntry = (id: string): Entry | undefined => CONFIDENCE_TABLE.findings.find(([p]) => id === p || id.startsWith(p))?.[1];

/** Class implied by drivers: any A → assumption; any sourced → sourced; else geometry. */
export const classOfDrivers = (ds: readonly DriverId[]): Exclude<ConfidenceClass, 'artefact'> =>
  ds.some((d) => DRIVERS[d].kind === 'A') ? 'assumption' : ds.some((d) => DRIVERS[d].kind === 'sourced') ? 'sourced' : 'geometry';

function make(cls: ConfidenceClass, ids: readonly DriverId[], artefact?: ArtefactId, note?: string, config?: RunConfig, plan?: Plan): Confidence {
  const contextual = ids.flatMap((id): DriverId[] => {
    if (config?.population.actors.length) {
      if (id === 'lift' && plan && !plan.vertical_links.some(link => link.type === 'elevator')) return [];
      if (generatedDrivers.has(id)) return ['supplied_schedules'];
    }
    return [id === 'lunch_timing' && boundedOfficeDay(config) ? 'bounded_office_day' : id];
  });
  if (config?.population.actors.length && ids.some(id => ['trips', 'dwell', 'cafe_urge', 'supplied_trip_rules'].includes(id)) && suppliedTripTags(config, plan).length) contextual.push('supplied_trip_rules');
  const uniq = [...new Set(contextual)], drivers = uniq.map(id => driver(id, config, plan));
  // A dynamic A driver (hot-desk, band) makes a sourced / geometry number assumption-driven; an artefact stays one.
  const c: ConfidenceClass = cls === 'artefact' ? cls : RANK[classOfDrivers(uniq)] > RANK[cls] ? classOfDrivers(uniq) : cls;
  const assumptions = drivers.filter((d) => d.kind === 'A').map((d) => d.what);
  const art = artefact ? ARTEFACTS[artefact] : undefined;
  const head = c === 'geometry' ? 'Geometry · exact: from the drawing, no simulation behaviour involved.'
    : c === 'sourced' ? 'Sourced behaviour: driven by parameters with a published source (the run-config parameter table).'
    : c === 'assumption' ? `Assumption-driven: depends on ${assumptions.join('; ')}.`
    : `Artefact, not a design finding: ${art ?? 'a known model artefact'}.`;
  const tip = [head, 'Driven by:', ...drivers.map((d) => `• ${d.what} — ${d.source}`), ...(note ? [`Note: ${note}.`] : [])].join('\n');
  return { cls: c, label: CONFIDENCE_LABEL[c], drivers, assumptions, ...(art ? { artefact: art } : {}), ...(note ? { note } : {}), tip };
}

/** Keep applied values when an Answer or scorecard row recomposes a finding's driver IDs. */
const forConfig = (config: RunConfig | undefined, plan?: Plan) => (cls: ConfidenceClass, ids: readonly DriverId[], artefact?: ArtefactId, note?: string) => make(cls, ids, artefact, note, config, plan);

/** These run assumptions never change the classification of geometry-only measurements. */
const configDrivers = (config: RunConfig | undefined, kind: 'geometry' | 'run'): DriverId[] => kind === 'geometry' ? [] : [
  ...(config?.population.actors.length ? ['supplied_schedules' as const] : []),
  ...(config?.occupancy.desk_policy === 'hot-desk' ? ['hot_desk' as const] : []),
  ...(boundedOfficeDay(config) ? ['bounded_office_day' as const] : []),
];

const tagOf = (plan: Plan | undefined, room: string | null | undefined) => (room ? plan?.rooms.find((r) => r.id === room)?.tag : undefined);

/** Confidence of a registry metric (question tables, scorecard rows); undefined only for a key not in the table. */
export function metricConfidence(key: string, ctx?: { def?: Pick<MetricDef, 'kind'>; config?: RunConfig; models?: readonly Pick<DesignModel, 'plan' | 'held'>[] }): Confidence | undefined {
  const make = forConfig(ctx?.config, ctx?.models?.[0]?.plan);
  const e = metricEntry(key);
  if (!e) return undefined;
  const base = key.replace(/__per_(arrived|present)_person$/, '');
  // The worst held zone: a WC or reception room on either side is the WC point / reception stacking artefact.
  if (base === 'held_worst_ps' && ctx?.models) {
    for (const m of ctx.models) {
      const tag = tagOf(m.plan, m.held?.[0]?.room);
      if (tag === 'wc' || tag === 'reception') return make('artefact', e.drivers, tag === 'wc' ? 'wc_point' : 'reception_stack');
    }
  }
  return make(e.cls, [...e.drivers, ...configDrivers(ctx?.config, ctx?.def?.kind ?? (e.cls === 'geometry' ? 'geometry' : 'run'))], e.artefact, e.note);
}

/** Confidence of a design finding. Room-specific: a café crowd / café held zone rests on the lunch location shares (A);
 *  a meeting-room crowd on the meeting rule (S16); held time in a WC or at reception is the WC point / reception stacking
 *  artefact; a queue at the reception service point rests on the assumed 90 s check-in. */
export function findingConfidence(f: Pick<Finding, 'id' | 'artefact' | 'rooms' | 'element'>, m?: Pick<DesignModel, 'plan' | 'config'>): Confidence {
  const make = forConfig(m?.config, m?.plan);
  const e = findingEntry(f.id) ?? { cls: 'sourced' as const, drivers: [] };
  const plan = m?.plan, extra = configDrivers(m?.config, e.cls === 'geometry' ? 'geometry' : 'run');
  if (f.id.startsWith('held-')) {
    const tag = tagOf(plan, f.rooms?.[0]);
    if (tag === 'wc') return make('artefact', e.drivers, 'wc_point');
    if (tag === 'reception') return make('artefact', e.drivers, 'reception_stack');
    if (tag === 'cafe-kitchen') return make('assumption', [...e.drivers, 'lunch_location', 'cafe_urge', ...extra]);
  }
  if (f.id.startsWith('crowd-') && f.id !== 'crowd-one-place') {
    const tag = tagOf(plan, f.rooms?.[0]);
    if (tag === 'cafe-kitchen') return make('assumption', ['trips', 'dwell', 'lunch_timing', 'lunch_location', 'cafe_urge', ...extra]);
    if (tag === 'meeting') return make('sourced', ['meeting', ...extra]);
  }
  if (f.id.startsWith('pinch-') && plan) {
    const sp = plan.service_points.find((s) => `pinch-${s.id}` === f.id || f.element === s.id);
    if (sp) return make('assumption', [...e.drivers, 'reception_dwell', 'visitor', ...extra]);
  }
  return make(e.cls, [...e.drivers, ...extra], e.artefact, e.note);
}

/** Confidence of a scorecard row: the metric's, plus the 2 pp materiality band (A) when that band alone makes a share
 *  row "≈ same" (the runs agree on a difference, the band calls it immaterial). */
export function rowConfidence(row: { key: string; def: Pick<MetricDef, 'kind' | 'unit'>; d: { clear: boolean; material?: boolean } }, a?: Pick<DesignModel, 'plan' | 'held' | 'config'>, b?: Pick<DesignModel, 'plan' | 'held' | 'config'>): Confidence | undefined {
  const make = forConfig(a?.config, a?.plan);
  const c = metricConfidence(row.key, { def: row.def, config: a?.config, models: [a, b].filter((x): x is NonNullable<typeof x> => !!x) });
  if (!c || c.cls === 'artefact' || !(row.def.unit === '%' && row.d.clear && row.d.material === false)) return c;
  return make(c.cls, [...c.drivers.map((d) => d.id as DriverId), 'band_pp'], undefined, 'the runs agree on a difference that the 2 percentage-point band calls ≈ same');
}

/** Confidence of a question's Answer line: the quoted finding's; otherwise the parts the line is built from (Q1 the
 *  drawing; Q2 queues / held zones; Q3 the walk, plus the busiest room when the line names a crowd; Q4 encounters). */
export function answerConfidence(m: Pick<DesignModel, 'plan' | 'config'>, q: Question, a: Pick<Answer, 'finding' | 'rooms' | 'found'> | null | undefined, fs: readonly Finding[]): Confidence | null {
  const make = forConfig(m.config, m.plan);
  if (!a) return null;
  const f = a.finding ? fs.find((x) => x.id === a.finding) : undefined;
  if (q === 1) {
    // The Q1 line leads with the egress metres (drawing); a quoted relative core finding is geometry too.
    return f ? findingConfidence(f, m) : make('geometry', ['plan', 'walk_speed_unit']);
  }
  if (f) return findingConfidence(f, m);
  if (q === 2) {
    const held = a.rooms[0] && /held in a crowd/.test(a.found);
    return held ? findingConfidence({ id: `held-${a.rooms[0]}`, rooms: a.rooms }, m) : make('sourced', [...QUEUE, ...configDrivers(m.config, 'run')]);
  }
  if (q === 3) {
    // answerOf lists the busiest room first when the line names one ("the busiest café / kitchen is …").
    const crowdRoom = /busiest/.test(a.found) ? a.rooms[0] : undefined;
    if (!crowdRoom) return make('geometry', G);
    const c = findingConfidence({ id: `crowd-${crowdRoom}`, rooms: [crowdRoom] }, m);
    return make(c.cls, ['plan', 'walk_speed_unit', ...c.drivers.map((d) => d.id as DriverId)]);
  }
  return /sit near/.test(a.found) ? make('assumption', ['enc_radius', ...configDrivers(m.config, 'run')]) : make('assumption', [...ENC, ...configDrivers(m.config, 'run')]);
}
