import { distPointSeg, polygonEdges } from '@behavior-sim/sim-core';
import type { Point } from './pdfDraft';
import type { VectorPath } from './pdfVector';
import type { VectorWallResult } from './vectorWalls';
export interface DoorEvidence { a:Point; b:Point; sourceIds:string[] }
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

/** A quarter-ellipse swing plus matching wall endpoints supports a provisional door closure. */
export function detectVectorDoors(paths:VectorPath[], boundaries:VectorWallResult, metresPerPixel:number):DoorEvidence[] {
  if(!(metresPerPixel>0&&Number.isFinite(metresPerPixel)))return [];
  const physical=[...boundaries.walls,...boundaries.windowBoundaries,...[...boundaries.columns,...boundaries.jambs??[]].flatMap(c=>polygonEdges(c.points).map(([a,b])=>({a,b})))];
  const tolerance=.2/metresPerPixel, result:DoorEvidence[]=[], candidates:DoorEvidence[]=[];
  for(const path of paths){
    if(!/\bdoors?\b/i.test((path.layer??'').replace(/[_-]/g,' '))||path.paint==='fill'||path.dash.length)continue;
    for(const subpath of path.subpaths){
      const p=subpath.points;if(subpath.closed||p.length<7)continue;
      const a=p[0],b=p.at(-1)!,rx=Math.abs(a[0]-b[0]),ry=Math.abs(a[1]-b[1]);
      if(Math.min(rx,ry)*metresPerPixel<.5||Math.max(rx,ry)*metresPerPixel>1.5||rx/ry<.7||rx/ry>1.4)continue;
      // CAD swing symbols may be slightly elliptical, but must follow the arc,
      // not just occupy its bounding rectangle. Both possible hinges are tested.
      for(const centre of [[a[0],b[1]],[b[0],a[1]]] as Point[]){
        if(p.some(v=>Math.abs(((v[0]-centre[0])/rx)**2+((v[1]-centre[1])/ry)**2-1)>.12))continue;
        for(const end of [a,b]){
          const mid:Point=[(end[0]+centre[0])/2,(end[1]+centre[1])/2];
          if(!physical.some(w=>distPointSeg(centre,[w.a,w.b])<=tolerance)||physical.some(w=>!('evidence' in w&&w.evidence==='outline')&&distPointSeg(mid,[w.a,w.b])<=.08/metresPerPixel))continue;
          candidates.push({a:centre,b:end,sourceIds:[path.id]});
        }
      }
    }
  }
  const alignedEnd=(segment:DoorEvidence,end:Point)=>physical.some(w=>{
    const dx=segment.b[0]-segment.a[0],dy=segment.b[1]-segment.a[1],wx=w.b[0]-w.a[0],wy=w.b[1]-w.a[1];
    return Math.abs(dx*wy-dy*wx)/(distance(segment.a,segment.b)*distance(w.a,w.b))<.02&&Math.min(distance(end,w.a),distance(end,w.b))<=tolerance;
  });
  const add=(candidate:DoorEvidence)=>{if(!result.some(d=>distance(d.a,candidate.a)<tolerance&&distance(d.b,candidate.b)<tolerance||distance(d.b,candidate.a)<tolerance&&distance(d.a,candidate.b)<tolerance))result.push(candidate);};
  for(const candidate of candidates){
    if(alignedEnd(candidate,candidate.b))add(candidate);
    else if(alignedEnd(candidate,candidate.a)){
      // Double leaves meet inside one wider opening; neither tip alone meets a wall.
      const other=candidates.find(d=>d!==candidate&&distance(d.b,candidate.b)<=tolerance&&distance(d.a,candidate.a)>.5/metresPerPixel&&alignedEnd(d,d.a)&&
        Math.abs(distance(candidate.a,d.a)-distance(candidate.a,candidate.b)-distance(d.a,d.b))<=tolerance);
      if(other)add({a:candidate.a,b:other.a,sourceIds:[...candidate.sourceIds,...other.sourceIds]});
    }
  }
  return result;
}

/** A supported door swing takes precedence over a continuous outline face behind it. */
export function cutOutlinedDoorGaps(boundaries:VectorWallResult,doors:DoorEvidence[],metresPerPixel:number):VectorWallResult {
  let walls=boundaries.walls;
  for(const door of doors){const horizontal=Math.abs(door.a[1]-door.b[1])<Math.abs(door.a[0]-door.b[0]),along=horizontal?0:1,across=horizontal?1:0;
    const low=Math.min(door.a[along],door.b[along]),high=Math.max(door.a[along],door.b[along]);
    walls=walls.flatMap(w=>{
      if(w.evidence!=='outline'||Math.abs(w.a[across]-w.b[across])*metresPerPixel>.01||Math.abs(w.a[across]-door.a[across])*metresPerPixel>.16)return [w];
      const start=Math.min(w.a[along],w.b[along]),end=Math.max(w.a[along],w.b[along]);
      if(low>=end||high<=start)return [w];
      const p=(v:number):Point=>horizontal?[v,w.a[across]]:[w.a[across],v];
      return [[start,Math.max(start,low)],[Math.min(end,high),end]].filter(([a,b])=>(b-a)*metresPerPixel>.02).map(([a,b])=>({...w,a:p(a),b:p(b)}));
    });
  }
  return {...boundaries,walls};
}
