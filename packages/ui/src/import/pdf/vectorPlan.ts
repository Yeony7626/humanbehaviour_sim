import { detectVectorWalls, type VectorWallOptions, type VectorWallResult } from './vectorWalls';
import { detectVectorDoors, cutOutlinedDoorGaps, type DoorEvidence } from './vectorDoors';
import { reconstructVectorRooms } from './vectorRooms';
import type { DetectionResult } from './detectRooms';
import type { VectorPath } from './pdfVector';
import type { Point } from './pdfDraft';
import { distPointSeg, polygonEdges } from '@behavior-sim/sim-core';
import { assignRoomLabels } from './roomLabels';
import type { TextBox } from './pdfDocument';
export interface VectorPlanResult extends DetectionResult {
  method:'vector'; doors:DoorEvidence[]; columns:VectorWallResult['columns'];
}

/** Suggestions only. No reference annotations or filename-specific geometry are used. */
export function detectVectorPlan(paths:VectorPath[], options:Required<VectorWallOptions>):VectorPlanResult {
  const raw=detectVectorWalls(paths,options), doors=detectVectorDoors(paths,raw,options.metresPerPixel);
  const boundaries=cutOutlinedDoorGaps(raw,doors,options.metresPerPixel);
  const rooms=reconstructVectorRooms(boundaries,{...options,doors,doorGapM:0});
  const notes=[...boundaries.notes,...rooms.notes];
  const margin=.3/options.metresPerPixel,crop=options.crop;
  if(boundaries.walls.some(w=>[w.a,w.b].some(([x,y])=>Math.min(x-crop.x,y-crop.y,crop.x+crop.width-x,crop.y+crop.height-y)<margin)))
    notes.unshift('Some walls are close to the selected area edge. Include the whole exterior wall and columns if any rooms are missing.');
  if(!rooms.rooms.length)notes.unshift('No complete room enclosures were recovered. Expand the plan area or correct the missing boundaries.');
  return {...rooms,method:'vector',doors,columns:boundaries.columns,notes};
}

/** On labelled plans, leave unnamed enclosures unresolved: a shaft is not automatically a room. */
export function reviewVectorRoomLabels(result:DetectionResult,texts:TextBox[]) {
  const labels=assignRoomLabels(result.rooms,texts), labelled=result.rooms.map((room,i)=>({...room,...labels[i]}));
  const hasNames=labelled.some(room=>room.name);
  const unresolvedEnclosures=hasNames?labelled.filter(room=>!room.name):[];
  return {rooms:hasNames?labelled.filter(room=>room.name):labelled,unresolvedEnclosures,
    notes:unresolvedEnclosures.length?[`${unresolvedEnclosures.length} unnamed enclosure${unresolvedEnclosures.length===1?' was':'s were'} left unresolved. Check shafts, stores and service spaces; add a room only where people can enter.`]:[]};
}

/** Project inferred thresholds onto the reviewed shared room boundary. Never invent exterior access. */
export function sharedDoorThresholds(doors:DoorEvidence[],rooms:{points:Point[]}[],metresPerPixel:number):[Point,Point][] {
  const result:[Point,Point][]=[];
  if(!(metresPerPixel>0))return result;
  const tolerance=.25/metresPerPixel;
  for(const door of doors){
    const horizontal=Math.abs(door.a[1]-door.b[1])<Math.abs(door.a[0]-door.b[0]),along=horizontal?0:1,across=horizontal?1:0;
    const lo=Math.min(door.a[along],door.b[along]),hi=Math.max(door.a[along],door.b[along]);
    for(let i=0;i<rooms.length;i++)for(let j=i+1;j<rooms.length;j++){
      let matched=false;
      for(const [a,b] of polygonEdges(rooms[i].points)){
        if(Math.abs(a[across]-b[across])>1e-6||Math.abs(a[across]-door.a[across])>tolerance)continue;
        const start=Math.max(lo,Math.min(a[along],b[along]))+.005/metresPerPixel,end=Math.min(hi,Math.max(a[along],b[along]))-.005/metresPerPixel;
        if((end-start)*metresPerPixel<.45)continue;
        const x:Point=horizontal?[start,a[across]]:[a[across],start],y:Point=horizontal?[end,a[across]]:[a[across],end];
        if(!polygonEdges(rooms[j].points).some(e=>distPointSeg(x,e)<.001&&distPointSeg(y,e)<.001))continue;
        result.push([x,y]);matched=true;break;
      }
      if(matched)break;
    }
  }
  return result;
}
