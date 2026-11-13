// Presentation checks for the approved study UX; not phase gate files.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadPlan, resolveConfig, configHash, hashOf, type Plan } from '@behavior-sim/sim-core';
import { DiagnosisPage, ProblemCard } from '../src/app/diagnosis/DiagnosisPage';
import type { Problem } from '../src/app/diagnosis/derive';
import { ResultsDrawing } from '../src/app/diagnosis/ResultsDrawing';
import { SuggestPanel } from '../src/whatif/suggest/SuggestPanel';
import type { RunSession } from '../src/app/session';
import { previewMove } from '../src/app/diagnosis/movePreview';
import type { Move } from '../src/app/diagnosis/derive';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', import.meta.url), 'utf8'));
const plan = loadPlan(raw) as Plan;
const noop = () => {};
it('renders a diagnosis with no findings before a move has been selected', () => {
  const html = renderToStaticMarkup(createElement(DiagnosisPage, {
    sides: { self: { name: 'Existing', diag: { problems: [], works: [] }, header: { capacity: 'No finding yet', recommendation: 'Review the plan', levels: [], trades: [] } } },
    shown: 'self', selected: null, onSelect: noop, onShow: noop, onTest: noop, onDetails: noop, onWhatIf: noop,
    title: 'Plan review', start_s: 25200, duration_s: 43200, foot: '',
  } as unknown as Parameters<typeof DiagnosisPage>[0]));
  expect(html).toContain('Plan review');
});
it('previews a real screen edit without mutating the existing plan or its stated input', () => {
  const before = JSON.stringify(plan), statedBefore = JSON.stringify(raw);
  const move: Move = {title:'Screen the walkway',effect:'Untested',action:{kind:'element',preset:'screen',level:plan.levels[0].id,segment:[[1,1],[2,1]],note:'test'}};
  const preview = previewMove(plan,raw,move);
  expect(preview.plan).not.toBeNull();
  expect(preview.plan!.obstacles).toHaveLength(plan.obstacles.length+1);
  expect(preview.plan!.obstacles.at(-1)?.segment).toEqual([[1,1],[2,1]]);
  expect(preview.note).toContain('not yet simulated');
  expect(JSON.stringify(plan)).toBe(before);
  expect(JSON.stringify(raw)).toBe(statedBefore);
});
it('does not substitute the existing drawing for an unavailable proposed plan', () => {
  const preview=previewMove(plan,raw,{title:'Redraw the plan',effect:'Unknown',action:{kind:'new-plan',note:'needs a new plan option (not a what-if)'}});
  expect(preview.plan).toBeNull();
  expect(preview.note).toContain('new plan');
});
it('puts observed evidence beside the proposed move and marks untested effects', () => {
  const p = { id:'p', rank:1, title:'Traffic crosses desks', tag:'Work area', level:plan.levels[0].id,
    why:'Recorded passage through the room', where:'North aisle', seeds:'5 simulated days', rooms:[], findings:[], bench:[], score:60, people:2, perPerson_s:30,
    confidence:{cls:'assumption',tip:'Model assumptions',assumptions:[]}, robust:null,
    moves:[{title:'Move the table',effect:'Estimated clearance',action:{kind:'element',note:'test'}}] } as unknown as Problem;
  const html = renderToStaticMarkup(createElement(ProblemCard,{p,selected:true,onSelect:noop,onTest:noop,start_s:25200,duration_s:43200}));
  expect(html.indexOf('Recorded passage')).toBeLessThan(html.indexOf('Move the table'));
  expect(html).toContain('not yet tested on this plan');
  expect(html).toContain('Test this →');
});
it('labels single-day maps separately and withholds replay on a partner geometry', () => {
  const config = resolveConfig({run:{seed:1}});
  const props = { session:{plan,state:{phase:'done'},resolved:config,record:{plan:{hash:hashOf(plan)},config:{hash:configHash(config)},seed:1}} as RunSession, plan,
    overlay:{q:null,model:null,findings:[],selected:null,amenityTag:'',encKinds:'pc' as const}, floor:0,onFloor:noop,focus:null,onFocus:noop,onWhole:noop,onFit:noop,fitKey:0,onPick:noop,partner:false,days:5,title:'Existing' };
  const own = renderToStaticMarkup(createElement(ResultsDrawing,props));
  expect(own).toContain('Findings: 5 simulated days');
  expect(own).toContain('recorded day, seed');
  expect(own).toContain('Heatmap quantity');
  const other = renderToStaticMarkup(createElement(ResultsDrawing,{...props,partner:true}));
  expect(other).toContain('Partner geometry only');
  expect(other).toMatch(/<select[^>]*aria-label="Heatmap quantity"[^>]*disabled/);
  const stale = renderToStaticMarkup(createElement(ResultsDrawing,{...props,session:{...props.session,record:{...props.session.record!,seed:99}} as RunSession}));
  expect(stale).toMatch(/<select[^>]*aria-label="Heatmap quantity"[^>]*disabled/);
  expect(own).not.toContain('Proposed arrangement');
});
it('shows existing and proposed drawings before ranking without offering an unrun winner', () => {
  const html = renderToStaticMarkup(createElement(SuggestPanel,{space:{kind:'room',id:'op'},plan,rawPlan:raw,config:{run:{seed:1}},env:{},config_hash:'test',quick_seed:1,seeds:[1,2,3,4,5],baseScores:null,quick_wall_s:null,onUse:noop,onClose:noop}));
  expect(html).toContain('A · Existing arrangement');
  expect(html).toContain('B · Proposed arrangement');
  expect(html).toContain('not yet simulation-ranked');
  expect(html).toContain('Keep the existing arrangement as an option');
  expect(html).not.toContain('Use this layout');
});
