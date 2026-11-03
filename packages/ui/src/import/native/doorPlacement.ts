import { distPointSeg,dropCollinear,overlapArea,pointInPolygon,polygonEdges,polygonUnion,signedArea,type Pt,type Seg } from '@behavior-sim/sim-core';
import { applyDraftEdit,checkDoorEdit,finitePoint,type NativeDoor,type NativeDraft } from './review';

export interface DoorProposal { draft: NativeDraft; door: NativeDoor; gapM: number }
const fail=(message:string):never=>{throw new Error(message);};
const cross=(a:Pt,b:Pt,c:Pt)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const touches=(a:Seg,b:Seg)=>Math.max(Math.min(a[0][0],a[1][0]),Math.min(b[0][0],b[1][0]))<=Math.min(Math.max(a[0][0],a[1][0]),Math.max(b[0][0],b[1][0]))+1e-8 && Math.max(Math.min(a[0][1],a[1][1]),Math.min(b[0][1],b[1][1]))<=Math.min(Math.max(a[0][1],a[1][1]),Math.max(b[0][1],b[1][1]))+1e-8 && cross(...a,b[0])*cross(...a,b[1])<=1e-12 && cross(...b,a[0])*cross(...b,a[1])<=1e-12;
const ccw=(polygon:Pt[])=>dropCollinear(signedArea(polygon)<0?[...polygon].reverse():polygon,[],1e-7);

/** A user-declared opening. Narrow room extensions are previewed and validated atomically. */
export function proposeNativeDoor(draft:NativeDraft,door:NativeDoor,point:Pt,width:number):DoorProposal {
  if(!finitePoint(point)||!Number.isFinite(width)||width<.1||width>4) return fail('Use an opening width between 0.1 and 4 m.');
  const a=draft.rooms.find(room=>room.id===door.rooms?.[0]),b=draft.rooms.find(room=>room.id===door.rooms?.[1]);
  if(!a||!b||a.id===b.id) return fail('Choose two different rooms before placing the door.');
  if(a.level!==b.level||a.level!==door.level)return fail('A manual opening must stay on one native floor level. Cross-elevation connections require verified connector geometry.');
  if(a.reviewRole||b.reviewRole) return fail('Choose walkable rooms; a shaft or upper unit context is not an independent room entry.');
  const pa=ccw(a.polygon),pb=ccw(b.polygon);
  const candidates:{score:number;gap:number;segment:Seg;patchA:Pt[];patchB:Pt[];passage:Pt[]}[]=[];
  for(const [p,q] of polygonEdges(pa)) {
    const length=Math.hypot(q[0]-p[0],q[1]-p[1]);if(length<width)continue;
    const u:Pt=[(q[0]-p[0])/length,(q[1]-p[1])/length],n:Pt=[-u[1],u[0]];
    const local=(r:Pt):Pt=>[(r[0]-p[0])*u[0]+(r[1]-p[1])*u[1],(r[0]-p[0])*n[0]+(r[1]-p[1])*n[1]];
    const world=(x:number,y:number):Pt=>[p[0]+x*u[0]+y*n[0],p[1]+x*u[1]+y*n[1]];
    const rect=(lo:number,hi:number,v0:number,v1:number):Pt[]=>[world(lo,v0),world(hi,v0),world(hi,v1),world(lo,v1)];
    for(const [r,s] of polygonEdges(pb)) {
      const rb=local(r),sb=local(s);if(Math.abs(rb[1]-sb[1])>1e-6||sb[0]>=rb[0])continue;
      const gap=-(rb[1]+sb[1])/2;if(gap< -1e-7||gap>.6)continue;
      const lo=Math.max(0,sb[0]),hi=Math.min(length,rb[0]);if(hi-lo<width-1e-7)continue;
      const centre=Math.max(lo+width/2,Math.min(hi-width/2,local(point)[0])),middle=world(centre,-gap/2);
      const score=Math.hypot(middle[0]-point[0],middle[1]-point[1]);if(score>1)continue;
      const left=centre-width/2,right=centre+width/2,actualGap=Math.max(0,gap);
      candidates.push({score,gap:actualGap,segment:[world(left,-actualGap/2),world(right,-actualGap/2)],patchA:rect(left,right,-actualGap/2,0),patchB:rect(left,right,-actualGap,-actualGap/2),passage:rect(left,right,-actualGap,0)});
    }
  }
  candidates.sort((a,b)=>a.score-b.score||a.gap-b.gap);
  const candidate=candidates[0];if(!candidate) return fail('No opposing wall faces found here. Choose the two adjacent rooms and click within 1 m of their wall; gaps above 0.6 m need source correction.');
  const segment=candidate.segment;
  const source=draft.native_source;
  const regions=source&&typeof source==='object'&&!Array.isArray(source) ? (source as Record<string,unknown>).unreadableStructuralBounds : undefined;
  if(regions===null) return fail('Unlocated unreadable structure prevents a reliable doorway preview. Correct the source geometry first.');
  if(regions!==undefined&&(!Array.isArray(regions)||regions.length>1000||!regions.every(b=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]<=b[2]&&b[1]<=b[3]))) return fail('Unreadable structural bounds are invalid. Refresh or correct the source geometry.');
  for(const bounds of (regions ?? []) as number[][]) {
    const region:Pt[]=[[bounds[0],bounds[1]],[bounds[2],bounds[1]],[bounds[2],bounds[3]],[bounds[0],bounds[3]]];
    if(overlapArea(candidate.passage,region)>.00001 || polygonEdges(region).some(edge=>touches(segment,edge)) || segment.some(p=>pointInPolygon(p,region))) return fail('Unreadable structural geometry occupies this doorway. Correct or verify the source geometry first.');
  }
  if(draft.doors.some(existing=>existing.level===door.level&&existing.id!==door.id && (touches(segment,existing.segment)||segment.some(p=>distPointSeg(p,existing.segment)<.02)||existing.segment.some(p=>distPointSeg(p,segment)<.02)))) return fail('An existing opening already occupies this location. Select it to edit.');
  for(const room of draft.rooms) if(room.level===door.level&&room.id!==a.id&&room.id!==b.id&&candidate.gap>1e-7&&overlapArea(candidate.passage,room.polygon)>.0001) return fail('The proposed passage crosses another room.');
  for(const obstacle of draft.obstacles) {
    if(obstacle.level!==door.level||obstacle.walk==='passable')continue;
    if(obstacle.polygon && (overlapArea(candidate.passage,obstacle.polygon)>.00001||segment.some(p=>pointInPolygon(p,obstacle.polygon!))||polygonEdges(obstacle.polygon).some(edge=>touches(segment,edge)))) return fail('A blocking object occupies the proposed doorway.');
    if(obstacle.segment&&(touches(segment,obstacle.segment)||(candidate.gap>1e-7&&(obstacle.segment.some(p=>pointInPolygon(p,candidate.passage))||polygonEdges(candidate.passage).some(edge=>touches(edge,obstacle.segment!)))))) return fail('A blocking segment crosses the proposed doorway.');
  }
  const nextDoor:NativeDoor={...door,segment,width_m:width,reviewNote:`Web review assumption: ${width.toFixed(2)} m opening through a ${candidate.gap.toFixed(2)} m wall gap. Confirm the threshold is walkable.`};
  const next=applyDraftEdit(draft,value=>{
    if(candidate.gap>1e-7) {
      const left=polygonUnion(pa,candidate.patchA,1e-7),right=polygonUnion(pb,candidate.patchB,1e-7);
      if(!left||!right) return fail('This wall shape needs correction in the source model; no valid passage preview could be made.');
      value.rooms.find(room=>room.id===a.id)!.polygon=left;value.rooms.find(room=>room.id===b.id)!.polygon=right;
    }
    value.doors=[...value.doors.filter(existing=>existing.id!==door.id),nextDoor];
  });
  checkDoorEdit(next,nextDoor);
  return {draft:next,door:nextDoor,gapM:candidate.gap};
}
