import {addImportedScene} from '../app/scenes';
import {saveImported} from './db';
import type {OpenedPlan} from './OpenPlan';

/** Both import entry points must carry the reviewed run settings into the studio. */
export async function registerImportedPlan(plan:OpenedPlan):Promise<string> {
  const name=plan.plan.name??plan.plan.id;
  const scene=addImportedScene(plan.hash,name,plan.rawPlan,plan.plan.rooms.some(room=>room.tag==='unit'),plan.runConfig,plan.runLabel);
  await saveImported({hash:plan.hash,name,file:plan.file,rawPlan:plan.rawPlan,imported_at:new Date().toISOString(),runConfig:plan.runConfig,runLabel:plan.runLabel}).catch(()=>{});
  return scene;
}
