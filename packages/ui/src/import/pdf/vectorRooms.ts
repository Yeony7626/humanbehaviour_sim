import { pointInPolygon, isSimplePolygon, signedArea } from '@behavior-sim/sim-core';
import { detectRooms, type DetectionResult } from './detectRooms';
import type { Point } from './pdfDraft';
import type { VectorWallResult } from './vectorWalls';
import type { DoorEvidence } from './vectorDoors';

/** Build enclosures only from classified physical boundaries, never furniture or sheet ink. */
export function reconstructVectorRooms(boundaries: VectorWallResult, options: {
  crop: {x:number;y:number;width:number;height:number}; metresPerPixel:number; doorGapM?:number; doors?:DoorEvidence[];
}): DetectionResult {
  const {crop,metresPerPixel}=options;
  if(![crop.x,crop.y,crop.width,crop.height,metresPerPixel].every(Number.isFinite)||crop.width<=0||crop.height<=0||metresPerPixel<=0)
    return {rooms:[],walls:[],notes:['Set a valid plan area and scale before reconstructing rooms.']};
  const ratio=Math.min(1200/crop.width,1200/crop.height),width=Math.ceil(crop.width*ratio),height=Math.ceil(crop.height*ratio);
  const data=new Uint8ClampedArray(width*height*4);data.fill(255);
  const local=([x,y]:Point):Point=>[(x-crop.x)*ratio,(y-crop.y)*ratio];
  const paint=(x:number,y:number)=>{if(x>=0&&y>=0&&x<width&&y<height){const i=(y*width+x)*4;data[i]=data[i+1]=data[i+2]=0;}};
  // Thin centre lines avoid conflating wall thickness with a tiny room. Filled
  // columns connect adjacent wall/glazing segments and stay separate obstacles.
  for(const segment of [...boundaries.walls,...boundaries.windowBoundaries,...options.doors??[]]) {
    const a=local(segment.a),b=local(segment.b),steps=Math.ceil(Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1])));
    for(let n=0;n<=steps;n++){const t=steps?n/steps:0,x=Math.round(a[0]+(b[0]-a[0])*t),y=Math.round(a[1]+(b[1]-a[1])*t);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)paint(x+dx,y+dy);
    }
  }
  for(const column of [...boundaries.columns,...boundaries.jambs??[]]){const points=column.points.map(local),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    for(let y=Math.max(0,Math.floor(Math.min(...ys)));y<=Math.min(height-1,Math.ceil(Math.max(...ys)));y++)
      for(let x=Math.max(0,Math.floor(Math.min(...xs)));x<=Math.min(width-1,Math.ceil(Math.max(...xs)));x++)if(pointInPolygon([x+.5,y+.5],points))paint(x,y);
  }
  const result=detectRooms({width,height,data},{metresPerPixel:metresPerPixel/ratio,doorGapM:options.doorGapM??0,minimumRoomAreaM2:2});
  const toPage=([x,y]:Point):Point=>[crop.x+x/ratio,crop.y+y/ratio];
  const physical=[...boundaries.walls,...boundaries.windowBoundaries];
  const axes=(horizontal:boolean)=>physical.filter(w=>Math.abs(w.a[horizontal?1:0]-w.b[horizontal?1:0])*metresPerPixel<.01)
    .map(w=>({axis:(w.a[horizontal?1:0]+w.b[horizontal?1:0])/2,length:Math.hypot(w.a[0]-w.b[0],w.a[1]-w.b[1])}));
  const xAxes=axes(false),yAxes=axes(true);
  const nearest=(value:number,candidates:{axis:number;length:number}[])=>{
    const grouped=new Map<number,number>();for(const candidate of candidates){if(Math.abs(candidate.axis-value)*metresPerPixel>.25)continue;const key=Math.round(candidate.axis*1000)/1000;grouped.set(key,(grouped.get(key)??0)+candidate.length);}
    let found=value,best=0;for(const [axis,length] of grouped){const score=length/(1+Math.abs(axis-value)*metresPerPixel/.25);if(score>best){best=score;found=axis;}}return found;
  };
  const rooms=result.rooms.map(r=>{
    const original=r.points.map(toPage),snapped=original.map(([x,y]):Point=>[nearest(x,xAxes),nearest(y,yAxes)]);
    // Raster clustering may follow a door hinge/column face. Register its axes
    // back to the actual wall centre lines before materialising shared boundaries.
    const points=isSimplePolygon(snapped)?snapped:original;
    return {...r,points,areaM2:Math.abs(signedArea(points))*metresPerPixel**2};
  });
  return {...result,rooms,walls:physical,
    notes:['Room outlines use classified wall, column and glazing geometry. Named open zones remain connected unless a boundary is present.',...(options.doors?.length?[`${options.doors.length} door swings support provisional room closures. Check these openings before simulation.`]:[]),...result.notes]};
}
