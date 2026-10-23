// Prints the plan diagnosis of a diag-dump.ts file (coding-agent helper, not a gate): both sides, each against the other.
//   node --import ./test/ts-register.mjs scripts/diag-print.ts <dump.json>
import { readFileSync } from 'node:fs';
import { loadPlan, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { buildModel } from '../src/app/design/model';
import { scorecardRows } from '../src/ab/scorecard';
import { abHeader, diagnose, occupancyCurve } from '../src/app/diagnosis/derive';

const D = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const raw = (n: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${n}.json`, import.meta.url), 'utf8'));
const models = D.sides.map((s: { name: string; static: never; runs: never; records: never[]; peaks: number[] }) => buildModel(loadPlan(raw(s.name)) as Plan, resolveConfig({ ...D.config, run: { ...D.config.run, seed: 1 } }), s.static, s.runs, s.records, s.peaks));
const names = ['A', 'B'];
const diag = (i: number) => {
  const j = 1 - i, m = models[i], cafe = m.cafe?.room;
  return diagnose({ model: m, name: names[i], other: { model: models[j], name: names[j] }, rows: scorecardRows(models[j], m), cafeCurve: cafe ? { curve: occupancyCurve(D.sides[i].snaps, [cafe]), seeds: D.sides[i].snaps.length } : null });
};
const ds = [diag(0), diag(1)];
for (const i of [1, 0]) {
  const h = abHeader({ model: models[i], name: names[i], diag: ds[i] }, { model: models[1 - i], name: names[1 - i], diag: ds[1 - i] }, scorecardRows(models[1 - i], models[i]));
  console.log(`\n==== ${names[i]} ====\n${h.capacity}\n${h.recommendation}`);
  for (const l of h.levels) console.log(`  [${l.word}] ${l.text}`);
  for (const t of h.trades) console.log(`  TRADE ${t.topic} | ${t.costs} | ${t.lever} | ${t.confidence.label} ${t.word}`);
  for (const p of ds[i].problems) {
    console.log(`\n#${p.rank} [${p.id}] ${p.title}  (people ${p.people.toFixed(1)} × ${p.perPerson_s?.toFixed(1) ?? '—'} s = ${p.score === null ? '—' : (p.score / 60).toFixed(1) + ' p-min'}; ${p.confidence.label})`);
    console.log(`  tag: ${p.tag} | short: ${p.short}\n  where: ${p.where}\n  why: ${p.why}\n  basis: ${p.rankBasis}\n  bench: ${p.bench.join(' || ')}`);
    for (const mv of p.moves) console.log(`  move: ${mv.title} — ${mv.effect} [${mv.action?.kind ?? 'none'}]`);
    console.log(`  pin ${p.pin.map((x) => x.toFixed(1))} rooms ${p.rooms.map((r) => r.id).join(',')} desks ${p.desks.length} chart ${p.chart ? p.chart.curve.length : '-'}`);
  }
  console.log('\nWORKS:', ds[i].works.map((w) => `${w.head} (${w.detail})`).join(' · '));
}
