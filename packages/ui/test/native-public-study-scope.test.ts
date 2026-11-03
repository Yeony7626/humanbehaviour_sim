import {expect,it} from 'vitest';
import {isPublicStudyScenario} from '../src/import/native/publicStudy';
it('separates explicit public studies from supported office/home assessment',()=>{const config:any={population:{actors:[{role:'visitor'}]}};expect(isPublicStudyScenario({rooms:[{tag:'retail'}]} as any,config)).toBe(true);expect(isPublicStudyScenario({rooms:[{tag:'retail'},{tag:'open-plan'}]} as any,config)).toBe(false);expect(isPublicStudyScenario({rooms:[{tag:'retail'}]} as any,{run:{seed:1}})).toBe(false);});
