type XYZ=[number,number,number];
interface RampLink {id:string;type:string;stops:{level:string}[];ramp?:{path:number[][]}}
/** Recorded traversal time plus immutable native geometry. Rendering never changes frame levels or simulation data. */
export function rampReplayPoint(links:readonly RampLink[],events:readonly unknown[],actor:number,t:number,levels:readonly {id:string}[]=[]):XYZ|null {
  const event=events.find(value=>{const e=value as Record<string,unknown>;return e.kind==='ramp_traversal'&&e.actor===actor&&Number(e.t0)<=t&&t<=Number(e.t1);}) as {link:string;t0:number;t1:number;from_level:string|number}|undefined;
  if(!event||event.t1<=event.t0)return null;
  const link=links.find(l=>l.id===event.link&&l.type==='ramp'),path=link?.ramp?.path;
  if(!link||!path||path.length<2)return null;
  const from=typeof event.from_level==='number' ? levels[event.from_level]?.id : event.from_level;
  const reverse=from!==link.stops[0].level;
  const points=reverse?[...path].reverse():path;
  const lengths=points.slice(1).map((p,i)=>Math.hypot(...p.map((v,k)=>v-points[i][k])));
  let distance=lengths.reduce((a,b)=>a+b,0)*Math.max(0,Math.min(1,(t-event.t0)/(event.t1-event.t0)));
  for(let i=0;i<lengths.length;i++){if(distance<=lengths[i]||i===lengths.length-1){const f=lengths[i]?distance/lengths[i]:0;return points[i].map((v,k)=>v+(points[i+1][k]-v)*f) as XYZ;}distance-=lengths[i];}
  return null;
}
