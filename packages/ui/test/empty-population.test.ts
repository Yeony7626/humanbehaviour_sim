import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { hasEmptyPopulation } from '../src/app/diagnosis/population';
import { DiagnosisPage, type DiagnosisPageProps } from '../src/app/diagnosis/DiagnosisPage';
import type { Diagnosis } from '../src/app/diagnosis/derive';
describe('empty simulation evidence', () => {
  it('does not confuse missing records or residents with no entry events with an empty population', () => {
    expect(hasEmptyPopulation([])).toBe(false);
    expect(hasEmptyPopulation([{}])).toBe(false);
    const residentRun={population:{generated:2,arrived:0}};
    expect(hasEmptyPopulation([residentRun])).toBe(false);
    expect(hasEmptyPopulation([{population:{generated:0}},residentRun])).toBe(false);
  });
  it('replaces the reassuring empty finding state for a completed zero-person run', () => {
    const props:DiagnosisPageProps={title:'Review',subtitle:'Imported plan',shown:'self',selected:null,
      sides:{self:{key:'self',name:'Seventh floor',diag:{simulated:true,problems:[],works:[]} as unknown as Diagnosis,
        header:{capacity:'3 desks',recommendation:'No ranked problem; 0 checks already work.',levels:[],trades:[]},
        model:{records:[{population:{generated:0}}]}},other:null},
      setShown(){},onSelect(){},onTest(){},onDetails(){},onWhatIf(){},plan:null,planHead:'Plan',start_s:25200,duration_s:43200,foot:''};
    const html=renderToStaticMarkup(createElement(DiagnosisPage,props));
    expect(html).toContain('No people were simulated');
    expect(html).toContain('movement, queues and interactions have not been tested');
    expect(html).not.toContain('No ranked problem');
    expect(html).toContain('Open run details');
  });
});
