import {it,expect} from 'vitest';
import {levelBox} from '../src/view/transform';
import {nativeRawPlan} from './native-fixture';
it('fits assembly selected levels in their shared source XY without rewriting physics',()=>{const plan:any=nativeRawPlan();plan.levels.push({...plan.levels[0],id:'other',elevation_m:-1});plan.rooms.push({...plan.rooms[0],id:'other-room',level:'other',polygon:[[20,0],[24,0],[24,4],[20,4]]});const before=JSON.stringify(plan);expect(levelBox(plan,['floor-1','other'])).toEqual({x0:0,y0:0,x1:24,y1:6});expect(JSON.stringify(plan)).toBe(before);});
