import { buildSpatial, Router, accessRank, type Plan, type PartialRunConfig, type ScriptedActor, type Target, type Place } from '@behavior-sim/sim-core';

export interface PublicStudySettings { visitsPerHour:number; dwellMinutes:number; durationHours:number; cafeStaff?:number; shopStaff?:number; diningRoomIds?:string[];venueRoomIds?:string[];includeOutdoorDining?:boolean }
export const publicStudyDefaults:PublicStudySettings={visitsPerHour:12,dwellMinutes:15,durationHours:2};
export const isPublicStudyRoom=(room:{tag?:string;sourceUse?:{kind:string}})=>room.tag==='retail'||room.tag==='cafe-kitchen'&&room.sourceUse?.kind==='public-cafe';

/** Reviewed explicit actors. Reachability uses the same geometry and access masks as the running simulation. */
export function publicStudyConfig(plan:Plan,roomIds:string[],settings:PublicStudySettings):PartialRunConfig {
  const {visitsPerHour,dwellMinutes,durationHours}=settings;
  if(!Number.isFinite(visitsPerHour)||visitsPerHour<1||visitsPerHour>120||!Number.isFinite(dwellMinutes)||dwellMinutes<1||dwellMinutes>60||!Number.isFinite(durationHours)||durationHours<1||durationHours>4)
    throw new Error('Use 1–120 visits per hour, 1–60 minutes dwell and 1–4 study hours.');
  for(const count of [settings.cafeStaff??0,settings.shopStaff??0])if(!Number.isInteger(count)||count<0||count>20)throw new Error('Staff counts must be whole numbers from 0 to 20.');
  if(!roomIds.length)throw new Error('Choose a public café or retail use for this visit study. Kitchens do not generate customer visits.');
  const spatial=buildSpatial(plan,{walk_cell_m:.25}),router=new Router({plan,...spatial},1.3,.6);
  const place=(target:Target):Place=>({level:plan.levels.findIndex(l=>l.id===target.level),p:target.point});
  const route=(a:Place,b:Place,access:'public'|'staff')=>router.route(a,b,{access:accessRank(access),no_stair:false});
  const entries=plan.entrances.filter(entry=>{const door=plan.doors.find(d=>d.id===entry.door);return !!door&&door.rooms.includes('outside')&&door.rooms.filter(id=>id!=='outside').every(id=>plan.rooms.find(r=>r.id===id)?.access==='public');}).map(entry=>{const door=plan.doors.find(d=>d.id===entry.door)!;return {entry,at:{level:plan.levels.findIndex(l=>l.id===entry.level),p:[(door.segment[0][0]+door.segment[1][0])/2,(door.segment[0][1]+door.segment[1][1])/2] as [number,number]}};}).sort((a,b)=>a.entry.id.localeCompare(b.entry.id));
  const sourceTargets=(rid:string)=>plan.targets.filter(t=>t.room===rid&&!t.auto_generated&&!/^(native|pdf)-estimated-/.test(t.id)).sort((a,b)=>a.id.localeCompare(b.id));
  const dining=(settings.diningRoomIds??[]).flatMap(rid=>plan.targets.filter(t=>t.room===rid&&plan.rooms.find(r=>r.id===rid)?.access==='public')).sort((a,b)=>a.id.localeCompare(b.id));
  const actors:ScriptedActor[]=[];
  for(const rid of [...roomIds].sort()) {
    const room=plan.rooms.find(r=>r.id===rid);
    if(!room||room.access!=='public'||!['retail','cafe-kitchen'].includes(room.tag))throw new Error('Customer destinations must retain a reviewed public café or retail use.');
    const targets=plan.targets.filter(t=>t.room===rid).sort((a,b)=>a.id.localeCompare(b.id));
    if(!targets.length)throw new Error(`Add destination capacity for ${room.label||rid}; estimated seats or counters must be reviewed.`);
    const reachable=entries.filter(({at})=>targets.every(t=>route(at,place(t),'public')&&route(place(t),at,'public')));
    if(!reachable.length)throw new Error(`No public outdoor entry reaches ${room.label||rid}. Check verified doors/connectors and access; customers cannot take kitchen or shaft shortcuts.`);
    const cafe=room.tag==='cafe-kitchen';
    if(cafe&&(settings.diningRoomIds?.length??0)>0&&(!dining.length||dining.some(t=>!targets.every(from=>route(place(from),place(t),'public'))||!reachable.some(e=>route(place(t),e.at,'public')))))throw new Error(`Cafe onward dining journey is blocked or lacks a reviewed destination. Complete the verified connection; no separate dining arrivals are generated.`);
    const window=durationHours*3600-dwellMinutes*60*(cafe&&dining.length?2:1)-300;
    if(window<=0)throw new Error('Make the study longer than the visit dwell plus five minutes for departure.');
    const count=Math.floor(window*visitsPerHour/3600);
    if(!count||actors.length+count>300)throw new Error('Choose demand that creates 1–300 visits in this study.');
    for(let i=0;i<count;i++)actors.push({role:'visitor',access:'public',entrance:reachable[i%reachable.length].entry.id,arrive_s:(i+.5)*window/count,agenda:[{target:targets[i%targets.length].id,dwell_s:dwellMinutes*60},...(cafe&&dining.length?[{target:dining[i%dining.length].id,dwell_s:dwellMinutes*60}]:[])],depart:true,trips:false});
    const staffCount=cafe?settings.cafeStaff??0:settings.shopStaff??0;
    if(staffCount){
      const counter=sourceTargets(rid).find(t=>t.type==='counter');
      const backrooms=plan.rooms.filter(r=>r.tag===(cafe?'cafe-kitchen':'storage')&&r.access==='staff');
      const back=counter&&backrooms.flatMap(r=>sourceTargets(r.id)).find(t=>route(place(counter),place(t),'staff')&&route(place(t),place(counter),'staff'));
      if(!counter||!back)throw new Error(`${room.label||rid}: staff journey needs a source-supported counter and reachable ${cafe?'kitchen':'storage'} target. No service point or backroom is invented.`);
      const entrance=reachable.find(e=>route(e.at,place(counter),'staff')&&route(place(back),e.at,'staff'));
      if(!entrance)throw new Error(`${room.label||rid}: staff entrance journey is blocked.`);
      const serviceCandidates=settings.includeOutdoorDining===false?sourceTargets(rid).filter(t=>t.type==='seat'):dining;
      const service=cafe?serviceCandidates.find(t=>route(place(back),place(t),'staff')&&route(place(t),place(counter),'staff')):undefined;
      if(cafe&&!service)throw new Error(`${room.label||rid}: cafe staff need a verified reachable dining service target.`);
      for(let i=0;i<staffCount;i++)actors.push({role:'staff',access:'staff',entrance:entrance.entry.id,arrive_s:i*5,agenda:[{target:counter.id,dwell_s:60},{target:back.id,dwell_s:60},...(service?[{target:service.id,dwell_s:60}]:[]),{target:counter.id,dwell_s:Math.max(60,durationHours*3600-600)}],depart:true,trips:false});
    }
  }
  if(actors.length>300)throw new Error('Customers and staff together exceed the 300 actor review limit.');
  return {preset:'office',run:{seed:1,duration_s:durationHours*3600,walk_cell_m:.25,snapshot_every_s:60,snapshot_offset_s:30},population:{actors,events:[]}};
}

/** Office/home findings require their modeled anchors; an explicit public study uses recorded role evidence instead. */
export function isPublicStudyScenario(plan:Pick<Plan,'rooms'>|null|undefined,config:PartialRunConfig|null|undefined):boolean {return !!plan&&!!config?.population?.actors?.some(a=>a.role==='visitor')&&plan.rooms.some(r=>r.tag==='retail'||r.tag==='cafe-kitchen')&&!plan.rooms.some(r=>['unit','open-plan','cellular'].includes(r.tag));}
