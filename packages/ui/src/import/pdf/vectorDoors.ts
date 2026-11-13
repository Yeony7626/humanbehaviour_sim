import { distPointSeg, polygonEdges } from '@behavior-sim/sim-core';
import type { Point } from './pdfDraft';
import type { VectorPath } from './pdfVector';
import type { VectorWallResult } from './vectorWalls';
export interface DoorEvidence { a:Point; b:Point; sourceIds:string[] }
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

/** Some CAD swings stop short of a cardinal endpoint. Recover the circle, never a bounding-box hinge. */
function shortenedSwing(points:Point[],scale:number):{centre:Point;ends:Point[]}|null {
  const a=points[0],m=points[Math.floor(points.length/2)],b=points.at(-1)!;
  const ux=m[0]-a[0],uy=m[1]-a[1],vx=b[0]-a[0],vy=b[1]-a[1],det=2*(ux*vy-uy*vx);
  if(Math.abs(det)<1e-8)return null;
  const u=ux*ux+uy*uy,v=vx*vx+vy*vy;
  const centre:Point=[a[0]+(u*vy-v*uy)/det,a[1]+(ux*v-vx*u)/det],radius=distance(a,centre);
  if(radius*scale<.5||radius*scale>1.5||points.some(p=>Math.abs(distance(p,centre)-radius)>radius*.035))return null;
  let turn=0,sign=0;
  for(let i=1;i<points.length;i++){
    const p:Point=[points[i-1][0]-centre[0],points[i-1][1]-centre[1]],q:Point=[points[i][0]-centre[0],points[i][1]-centre[1]];
    const step=Math.atan2(p[0]*q[1]-p[1]*q[0],p[0]*q[0]+p[1]*q[1]);
    if(Math.abs(step)>Math.PI/4||sign&&Math.sign(step)!==sign)return null;
    sign=Math.sign(step);turn+=step;
  }
  if(Math.abs(turn)<Math.PI/3||Math.abs(turn)>Math.PI*.6)return null;
  const ends:Point[]=[];
  for(const end of [a,b]){
    const angle=Math.atan2(end[1]-centre[1],end[0]-centre[0]),axis=Math.round(angle/(Math.PI/2))*(Math.PI/2);
    if(Math.abs(angle-axis)>Math.PI/9)continue;
    ends.push([centre[0]+radius*Math.round(Math.cos(axis)),centre[1]+radius*Math.round(Math.sin(axis))]);
  }
  return ends.length?{centre,ends}:null;
}

/** A quarter-ellipse swing plus matching wall endpoints supports a provisional door closure. */
export function detectVectorDoors(paths:VectorPath[], boundaries:VectorWallResult, metresPerPixel:number):DoorEvidence[] {
  if(!(metresPerPixel>0&&Number.isFinite(metresPerPixel)))return [];
  const physical=[...boundaries.walls,...boundaries.windowBoundaries,...[...boundaries.columns,...boundaries.jambs??[]].flatMap(c=>polygonEdges(c.points).map(([a,b])=>({a,b})))];
  const tolerance=.2/metresPerPixel, result:DoorEvidence[]=[], candidates:(DoorEvidence&{swing:VectorPath['subpaths'][number]})[]=[];
  for(const path of paths){
    // Flattened CAD exports often have no optional-content layers. Their swings
    // still need the same arc, physical size, hinge and wall-end evidence below.
    const layer=(path.layer??'').trim();
    if((layer&&!/\bdoors?\b/i.test(layer.replace(/[_-]/g,' ')))||path.paint==='fill'||path.dash.length)continue;
    for(const subpath of path.subpaths){
      const p=subpath.points;if(subpath.closed||p.length<7)continue;
      const a=p[0],b=p.at(-1)!,rx=Math.abs(a[0]-b[0]),ry=Math.abs(a[1]-b[1]);
      const swings:{centre:Point;ends:Point[]}[]=[];
      // CAD swing symbols may be slightly elliptical, but must follow the arc,
      // not just occupy its bounding rectangle. Both possible hinges are tested.
      if(Math.min(rx,ry)*metresPerPixel>=.5&&Math.max(rx,ry)*metresPerPixel<=1.5&&rx/ry>=.7&&rx/ry<=1.4)for(const centre of [[a[0],b[1]],[b[0],a[1]]] as Point[]){
        if(p.some(v=>Math.abs(((v[0]-centre[0])/rx)**2+((v[1]-centre[1])/ry)**2-1)>.12))continue;
        swings.push({centre,ends:[a,b]});
      }
      const shortened=shortenedSwing(p,metresPerPixel);if(shortened)swings.push(shortened);
      for(const {centre,ends} of swings){
        for(const end of ends){
          const mid:Point=[(end[0]+centre[0])/2,(end[1]+centre[1])/2];
          if(!physical.some(w=>distPointSeg(centre,[w.a,w.b])<=tolerance)||physical.some(w=>!('evidence' in w&&w.evidence==='outline')&&distPointSeg(mid,[w.a,w.b])<=.08/metresPerPixel))continue;
          candidates.push({a:centre,b:end,sourceIds:[path.id],swing:subpath});
        }
      }
    }
  }
  const alignedEnd=(segment:DoorEvidence,end:Point)=>physical.some(w=>{
    const dx=segment.b[0]-segment.a[0],dy=segment.b[1]-segment.a[1],wx=w.b[0]-w.a[0],wy=w.b[1]-w.a[1];
    return Math.abs(dx*wy-dy*wx)/(distance(segment.a,segment.b)*distance(w.a,w.b))<.02&&Math.min(distance(end,w.a),distance(end,w.b))<=tolerance;
  });
  const add=(candidate:DoorEvidence)=>{if(!result.some(d=>distance(d.a,candidate.a)<tolerance&&distance(d.b,candidate.b)<tolerance||distance(d.b,candidate.a)<tolerance&&distance(d.a,candidate.b)<tolerance))result.push({a:candidate.a,b:candidate.b,sourceIds:candidate.sourceIds});};
  const pairedSwings=new Set<VectorPath['subpaths'][number]>();
  // Prefer the full opening when two supported leaves meet. One hinge can end
  // against a perpendicular wall; both hinges were already checked above.
  for(const candidate of candidates){
    const other=candidates.find(d=>d.swing!==candidate.swing&&distance(d.b,candidate.b)<=tolerance&&distance(d.a,candidate.a)>.5/metresPerPixel&&
      (alignedEnd(candidate,candidate.a)||alignedEnd(d,d.a))&&Math.abs(distance(candidate.a,d.a)-distance(candidate.a,candidate.b)-distance(d.a,d.b))<=tolerance);
    if(other){const sourceIds=[...candidate.sourceIds,...other.sourceIds];add({a:candidate.a,b:other.a,sourceIds});pairedSwings.add(candidate.swing);pairedSwings.add(other.swing);}
  }
  // A swing describes one opening. The other radial direction is the open leaf
  // and may sit beside a wall or frame; prefer the direction with a clear gap.
  const singles=new Map<VectorPath['subpaths'][number],typeof candidates[number]>();
  const clearance=(candidate:DoorEvidence)=>{
    const mid:Point=[(candidate.a[0]+candidate.b[0])/2,(candidate.a[1]+candidate.b[1])/2];
    return Math.min(...physical.map(w=>distPointSeg(mid,[w.a,w.b])*metresPerPixel-('thicknessM' in w?Number(w.thicknessM)/2:0)));
  };
  for(const candidate of candidates){
    if(pairedSwings.has(candidate.swing)||!alignedEnd(candidate,candidate.b))continue;
    const previous=singles.get(candidate.swing);
    if(!previous||clearance(candidate)>clearance(previous)+.02)singles.set(candidate.swing,candidate);
  }
  for(const candidate of singles.values())add(candidate);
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
