// validateLibrary (spec §11.5, §13 `library.schema_valid`, `library.provenance_on_every_value`; owner 2026-10-22,
// D1–D10, step 2). Pure; returns every error found (an empty list = valid). Codes: L_SCHEMA (a required field missing or
// of the wrong kind), L_DUP_ID, L_TAG_OWNER (each §1.4 tag owned by exactly one entry), L_SYNONYM_REGEX, L_RESERVED
// (`who_may_enter` not null, `decision_points` present), L_READ_BY (a record without `legacy: true` read by sim, config
// or loader), L_PROVENANCE (a number outside a Val's `v`, a Val without unit / prov, `sourced` without a source ref or
// from a search-summary read, `derived` without its derivation).
import { ACCESS_CLASSES, ACCESS_GROUPS, PROGRAMME_TAGS } from '../plan/schema';
import { ENTRY_IDS, type LibraryError } from './types';

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isStr = (v: unknown): v is string => typeof v === 'string';
const READERS = ['sim', 'config', 'loader', 'diagnosis', 'ui', 'robustness'];
const RUN_READERS = ['sim', 'config', 'loader'];
const TIMINGS = ['constant-rate', 'urge', 'window', 'meeting', 'lunch', 'visit'];
const ROLES = ['anchor', 'transient', 'circulation'];
const SCHEDULES = ['A', 'B', 'C', 'G', 'H'];
const EXPOSURE = ['sensitive', 'wanted', 'neutral'];
const TARGETS = ['desk', 'seat', 'counter', 'equipment', 'bed'];
/** Keys whose number is an identifier, not a value (A, gate-author reading 3). */
const ID_KEYS = new Set(['legacy_index', 'id']);

export function validateLibrary(lib: unknown): LibraryError[] {
  const out: LibraryError[] = [];
  const e = (code: LibraryError['code'], path: string, message: string) => out.push({ code, path, message });
  if (!isObj(lib)) return [{ code: 'L_SCHEMA', path: '', message: 'library is not an object' }];
  const L = lib as Record<string, any>;
  if (L.library_version !== '1.0') e('L_SCHEMA', 'library_version', 'must be "1.0"');

  // ---- sources ----
  const srcIds: string[] = [];
  if (!Array.isArray(L.sources)) e('L_SCHEMA', 'sources', 'sources[] required');
  else L.sources.forEach((s: any, i: number) => {
    if (!isObj(s) || !isStr(s.id) || !isStr(s.cite)) { e('L_SCHEMA', `sources[${i}]`, '{id, cite} required'); return; }
    if (srcIds.includes(s.id)) e('L_DUP_ID', `sources[${i}]`, `duplicate source id ${s.id}`);
    srcIds.push(s.id);
  });

  // ---- records: read_by on every record ----
  const record = (r: any, path: string, reqd = true): boolean => {
    if (!isObj(r)) { e('L_SCHEMA', path, 'record must be an object'); return false; }
    if (!Array.isArray(r.read_by)) { if (reqd) e('L_SCHEMA', path, 'read_by[] required'); return false; }
    if (r.read_by.some((x: unknown) => !READERS.includes(x as string))) e('L_SCHEMA', `${path}.read_by`, `read_by holds an unknown reader`);
    if (has(r, 'legacy') && r.legacy !== true) e('L_SCHEMA', `${path}.legacy`, 'legacy is true or absent');
    return true;
  };
  const uniq = (ids: unknown[], path: string, what: string) => {
    const seen = new Set<unknown>();
    for (const id of ids) { if (seen.has(id)) e('L_DUP_ID', path, `duplicate ${what} id ${String(id)}`); seen.add(id); }
  };

  // ---- entries ----
  const owners = new Map<string, number[]>();
  if (!Array.isArray(L.entries)) e('L_SCHEMA', 'entries', 'entries[] required');
  else {
    uniq(L.entries.map((x: any) => x?.id), 'entries', 'entry');
    L.entries.forEach((en: any, i: number) => {
      const p = `entries[${i}]`;
      if (!isObj(en)) { e('L_SCHEMA', p, 'entry must be an object'); return; }
      for (const k of ['id', 'name', 'status', 'who', 'what_where', 'when', 'who_may_enter', 'judge']) if (!has(en, k)) e('L_SCHEMA', `${p}.${k}`, `${k} required`);
      if (has(en, 'id') && !ENTRY_IDS.includes(en.id)) e('L_SCHEMA', `${p}.id`, `unknown entry id ${String(en.id)}`);
      if (has(en, 'name') && !isStr(en.name)) e('L_SCHEMA', `${p}.name`, 'string');
      if (has(en, 'status') && en.status !== 'active' && en.status !== 'skeleton') e('L_SCHEMA', `${p}.status`, 'active | skeleton');
      // Step 3 (§11.5 "Step-3 library changes", §1.4): who_may_enter = {extra_groups, population_groups}, schema-checked.
      if (has(en, 'who_may_enter')) {
        const w = en.who_may_enter;
        const groups = (v: unknown) => Array.isArray(v) && v.every((g) => (ACCESS_GROUPS as readonly unknown[]).includes(g));
        if (!isObj(w) || !isObj(w.extra_groups) || !isObj(w.population_groups)) e('L_SCHEMA', `${p}.who_may_enter`, '{extra_groups, population_groups} required');
        else {
          for (const [tag, gs] of Object.entries<any>(w.extra_groups)) if (!PROGRAMME_TAGS.includes(tag as any) || !groups(gs)) e('L_SCHEMA', `${p}.who_may_enter.extra_groups.${tag}`, 'a §1.4 tag → AccessGroup[]');
          const pops = new Set((Array.isArray(en.who?.populations) ? en.who.populations : []).map((x: any) => x?.id));
          for (const [pid, gs] of Object.entries<any>(w.population_groups)) if (!pops.has(pid) || !groups(gs)) e('L_SCHEMA', `${p}.who_may_enter.population_groups.${pid}`, 'a population of the entry → AccessGroup[]');
        }
      }
      if (has(en, 'decision_points')) e('L_RESERVED', `${p}.decision_points`, 'reserved (Layer 1 / Layer 2): absent in step 2');

      const pops = en.who?.populations;
      if (has(en, 'who')) {
        if (!Array.isArray(pops)) e('L_SCHEMA', `${p}.who.populations`, 'populations[] required');
        else { uniq(pops.map((x: any) => x?.id), `${p}.who.populations`, 'population'); pops.forEach((x: any, j: number) => { if (record(x, `${p}.who.populations[${j}]`) && (!isStr(x.id) || !Array.isArray(x.anchor_tags))) e('L_SCHEMA', `${p}.who.populations[${j}]`, 'id, anchor_tags required'); }); }
      }
      const spaces = en.what_where?.spaces;
      if (has(en, 'what_where')) {
        if (!Array.isArray(spaces)) e('L_SCHEMA', `${p}.what_where.spaces`, 'spaces[] required');
        else spaces.forEach((s: any, j: number) => {
          const q = `${p}.what_where.spaces[${j}]`;
          if (!record(s, q)) return;
          if (!has(s, 'tag') || (s.tag !== null && !PROGRAMME_TAGS.includes(s.tag))) e('L_SCHEMA', `${q}.tag`, 'a §1.4 tag or null');
          else if (s.tag !== null) { const o = owners.get(s.tag) ?? []; if (!o.includes(i)) o.push(i); owners.set(s.tag, o); }
          if (s.tag === null && !PROGRAMME_TAGS.includes(s.step2_tag)) e('L_SCHEMA', `${q}.step2_tag`, 'required when tag is null');
          if (!isStr(s.name)) e('L_SCHEMA', `${q}.name`, 'string');
          if (!ROLES.includes(s.role)) e('L_SCHEMA', `${q}.role`, ROLES.join(' | '));
          if (!ACCESS_CLASSES.includes(s.access)) e('L_SCHEMA', `${q}.access`, 'an AccessClass');
          if (has(s, 'groups') && !(Array.isArray(s.groups) && s.groups.every((g: unknown) => (ACCESS_GROUPS as readonly unknown[]).includes(g)))) e('L_SCHEMA', `${q}.groups`, 'AccessGroup[]');
          if (has(s, 'enclosed') && typeof s.enclosed !== 'boolean') e('L_SCHEMA', `${q}.enclosed`, 'boolean');
          if (typeof s.circulation !== 'boolean' || typeof s.bookable !== 'boolean') e('L_SCHEMA', q, 'circulation, bookable booleans');
          if (!has(s, 'target_type') || (s.target_type !== null && !TARGETS.includes(s.target_type))) e('L_SCHEMA', `${q}.target_type`, 'a TargetType or null');
          if (!has(s, 'density_m2_per_person')) e('L_SCHEMA', `${q}.density_m2_per_person`, 'required');
          if (!SCHEDULES.includes(s.schedule)) e('L_SCHEMA', `${q}.schedule`, SCHEDULES.join(' | '));
          if (!EXPOSURE.includes(s.exposure)) e('L_SCHEMA', `${q}.exposure`, EXPOSURE.join(' | '));
          if (!Array.isArray(s.synonyms)) { e('L_SCHEMA', `${q}.synonyms`, 'synonyms[] required'); return; }
          s.synonyms.forEach((y: any, k: number) => {
            if (!isObj(y) || !isStr(y.pattern)) { e('L_SCHEMA', `${q}.synonyms[${k}]`, '{pattern} required'); return; }
            if (has(y, 'legacy_index') && !Number.isInteger(y.legacy_index)) e('L_SCHEMA', `${q}.synonyms[${k}].legacy_index`, 'integer');
            try { new RegExp(y.pattern, 'i'); } catch { e('L_SYNONYM_REGEX', `${q}.synonyms[${k}]`, `invalid pattern ${y.pattern}`); }
          });
        });
      }
      const acts = en.when?.activities;
      if (has(en, 'when')) {
        if (!Array.isArray(acts)) e('L_SCHEMA', `${p}.when.activities`, 'activities[] required');
        else { uniq(acts.map((x: any) => x?.id), `${p}.when.activities`, 'activity'); acts.forEach((a: any, j: number) => { const q = `${p}.when.activities[${j}]`; if (record(a, q) && (!isStr(a.id) || !isStr(a.to) || !TIMINGS.includes(a.timing))) e('L_SCHEMA', q, 'id, to, timing required'); }); }
      }
      const J = en.judge;
      if (has(en, 'judge')) {
        if (!isObj(J)) e('L_SCHEMA', `${p}.judge`, 'object');
        else {
          const n = J.nouns;
          if (!isObj(n) || !['anchor', 'anchors', 'place', 'places', 'day'].every((k) => isStr(n[k]))) e('L_SCHEMA', `${p}.judge.nouns`, '{anchor, anchors, place, places, day} required');
          if (!Array.isArray(J.questions) || J.questions.some((x: any) => !isObj(x) || !isStr(x.text))) e('L_SCHEMA', `${p}.judge.questions`, '{id, text}[] required');
          for (const k of ['benchmarks', 'moves']) {
            if (!Array.isArray(J[k])) { e('L_SCHEMA', `${p}.judge.${k}`, `${k}[] required`); continue; }
            J[k].forEach((x: any, j: number) => record(x, `${p}.judge.${k}[${j}]`));
          }
          if (Array.isArray(J.moves)) uniq(J.moves.map((x: any) => x?.id), `${p}.judge.moves`, 'move');
          if (J.egress_origins !== 'all' && !Array.isArray(J.egress_origins)) e('L_SCHEMA', `${p}.judge.egress_origins`, 'TargetType[] | "all"');
          if (!isObj(J.purpose_label)) e('L_SCHEMA', `${p}.judge.purpose_label`, 'object');
          if (!Array.isArray(J.assumed)) e('L_SCHEMA', `${p}.judge.assumed`, 'VariantRecord ids');
        }
      }
    });
  }
  for (const t of PROGRAMME_TAGS) {
    const n = owners.get(t)?.length ?? 0;
    if (n !== 1) e('L_TAG_OWNER', `tag ${t}`, n ? `owned by ${n} entries` : 'owned by no entry');
  }

  // ---- presets, generic ----
  if (!isObj(L.presets)) e('L_SCHEMA', 'presets', 'presets required');
  else for (const k of ['office', 'residential', 'mixed-use']) {
    const r = L.presets[k];
    if (record(r, `presets.${k}`) && (!Array.isArray(r.entries) || !isStr(r.profiles_from) || (r.elevator !== 'office' && r.elevator !== 'residential'))) e('L_SCHEMA', `presets.${k}`, 'entries, profiles_from, elevator required');
  }
  if (!isObj(L.generic) || !isObj(L.generic.thresholds) || !Array.isArray(L.generic.robustness)) e('L_SCHEMA', 'generic', '{thresholds, robustness[]} required');
  else {
    for (const [k, r] of Object.entries<any>(L.generic.thresholds)) if (record(r, `generic.thresholds.${k}`) && (!has(r, 'value') || !isStr(r.unit) || !isStr(r.meaning) || !isStr(r.source))) e('L_SCHEMA', `generic.thresholds.${k}`, 'value, unit, meaning, source required');
    uniq(L.generic.robustness.map((x: any) => x?.id), 'generic.robustness', 'variant');
    L.generic.robustness.forEach((r: any, i: number) => { if (record(r, `generic.robustness[${i}]`) && (!isStr(r.id) || !isStr(r.assumption) || !isStr(r.label) || !(r.applies_to === 'all' || ENTRY_IDS.includes(r.applies_to)))) e('L_SCHEMA', `generic.robustness[${i}]`, 'id, assumption, label, applies_to required'); });
  }

  // ---- whole-library walks: L_READ_BY and L_PROVENANCE ----
  const namesSource = (ref: string) => srcIds.some((id) => new RegExp(`(^|[^A-Za-z0-9-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^0-9])`).test(ref));
  const val = (o: Record<string, any>, path: string) => {
    const v = o.v;
    if (!(typeof v === 'number' || (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number')))) e('L_PROVENANCE', `${path}.v`, 'v must be a number or number[]');
    if (!isStr(o.unit)) e('L_PROVENANCE', `${path}.unit`, 'unit required');
    if (!['sourced', 'derived', 'assumption'].includes(o.prov)) e('L_PROVENANCE', `${path}.prov`, 'sourced | derived | assumption');
    if (has(o, 'read') && o.read !== 'v' && o.read !== 's') e('L_PROVENANCE', `${path}.read`, '"v" | "s"');
    const ref = isStr(o.ref) ? o.ref.trim() : '';
    if (o.prov === 'sourced') {
      if (!ref) e('L_PROVENANCE', path, 'sourced needs a ref');
      else if (!namesSource(ref)) e('L_PROVENANCE', path, `sourced ref "${ref}" names no id in sources`);
      if (o.read === 's') e('L_PROVENANCE', path, 'a value read only in a search summary is never sourced');
      if (/RM-\d+/.test(ref) && o.read !== 'v') e('L_PROVENANCE', path, 'a sourced RM ref needs read "v"');
    }
    if (o.prov === 'derived' && !ref) e('L_PROVENANCE', path, 'derived needs its derivation in ref');
    for (const [k, x] of Object.entries(o)) if (k !== 'v') walk(x, `${path}.${k}`, k, true);
  };
  // Restated L_READ_BY (step 3, §11.5): a record may be read by sim, config or loader iff it is `legacy: true` or its
  // entry is `active` (records outside the entries: legacy only).
  const walk = (o: unknown, path: string, key: string, active: boolean): void => {
    if (typeof o === 'number') { if (!ID_KEYS.has(key)) e('L_PROVENANCE', path, 'a bare number: every number is a Val'); return; }
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, `${path}[${i}]`, key, active)); return; }
    if (!isObj(o)) return;
    if (has(o, 'v')) { val(o, path); return; }
    if (!active && Array.isArray(o.read_by) && o.legacy !== true && o.read_by.some((x: unknown) => RUN_READERS.includes(x as string)))
      e('L_READ_BY', path, 'only a legacy record, or a record of an active entry, may be read by sim, config or loader');
    for (const [k, x] of Object.entries(o)) walk(x, `${path}.${k}`, k, active);
  };
  for (const [k, x] of Object.entries(L)) {
    if (k === 'entries' && Array.isArray(x)) x.forEach((en: any, i: number) => walk(en, `.entries[${i}]`, 'entries', isObj(en) && en.status === 'active'));
    else walk(x, `.${k}`, k, false);
  }
  return out;
}
