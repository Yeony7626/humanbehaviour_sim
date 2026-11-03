import type { Point } from './pdfDraft';
import type { VectorPath } from './pdfVector';

export interface VectorWall {
  a: Point;
  b: Point;
  thicknessM: number;
  sourceIds: string[];
  evidence?: 'fill' | 'outline';
}
export interface VectorWallResult {
  walls: VectorWall[];
  columns: { points: Point[]; sourceIds: string[] }[];
  /** Compact filled wall caps beside confirmed structure; physical support, never room candidates. */
  jambs?: { points: Point[]; sourceIds: string[] }[];
  windowBoundaries: { a: Point; b: Point; sourceIds: string[] }[];
  notes: string[];
}
export interface VectorWallOptions {
  metresPerPixel: number;
  /** Full-page preview coordinates. Paths must fit inside the selected drawing. */
  crop?: { x: number; y: number; width: number; height: number };
}

// These are physical drafting tolerances, independent of PDF resolution and filename.
const MIN_THICKNESS_M = .06, MAX_THICKNESS_M = .45, MIN_LENGTH_M = .5;
const unrelatedLayer = /furnitur|fixture|equipment|casework|millwork|object|annotation|dimension|title|legend|text/i;
const columnLayer = /column|pillar|structur|bearing|hatch/i;
const glazingLayer = /window|glaz|curtain[\s_-]*wall/i;
const structuralFillLayer = /structur|bearing|wall|partition|drafting/i;
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const area = (points: Point[]) => Math.abs(points.reduce((sum, p, i) => sum + cross(p, points[(i + 1) % points.length]), 0)) / 2;

function inside(point: Point, polygon: Point[]): boolean {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a[1] > point[1]) !== (b[1] > point[1]) &&
      point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) result = !result;
  }
  return result;
}

function cleanPolygon(points: Point[], epsilon: number): Point[] {
  const result = points.filter((point, index) => !index || distance(point, points[index - 1]) > epsilon);
  if (result.length > 1 && distance(result[0], result[result.length - 1]) <= epsilon) result.pop();
  let changed = true;
  while (changed && result.length > 3) {
    changed = false;
    for (let i = 0; i < result.length; i++) {
      const a = result[(i + result.length - 1) % result.length], b = result[i], c = result[(i + 1) % result.length];
      const ab = subtract(b, a), bc = subtract(c, b);
      if (Math.abs(cross(ab, bc)) <= epsilon * (distance(a, b) + distance(b, c)) && dot(ab, bc) >= 0) {
        result.splice(i, 1); changed = true; break;
      }
    }
  }
  return result;
}

function inCrop(points: Point[], crop: VectorWallOptions['crop'], tolerance: number): boolean {
  return !crop || points.every(([x, y]) => x >= crop.x - tolerance && y >= crop.y - tolerance &&
    x <= crop.x + crop.width + tolerance && y <= crop.y + crop.height + tolerance);
}

/** Only explicitly named column strokes can supply this evidence; generic hatch rectangles cannot. */
function outlinedColumns(paths:VectorPath[],options:VectorWallOptions):VectorWallResult['columns'] {
  const scale=options.metresPerPixel,tolerance=.005/scale;
  const nodes:Point[]=[],buckets=new Map<string,number[]>(),segments:{a:number;b:number;sourceIds:string[]}[]=[],segmentKeys=new Map<string,number>();
  const node=(p:Point)=>{
    const x=Math.floor(p[0]/tolerance),y=Math.floor(p[1]/tolerance);
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const i of buckets.get(`${x+dx},${y+dy}`)??[])if(distance(nodes[i],p)<=tolerance)return i;
    const index=nodes.length,key=`${x},${y}`;nodes.push(p);buckets.set(key,[...(buckets.get(key)??[]),index]);return index;
  };
  for(const path of paths){
    const layer=path.layer??'';
    if(path.paint==='fill'||path.dash.length||unrelatedLayer.test(layer)||/description|schedule|hatch/i.test(layer)||!/(?:^|[\s_-])(?:columns?|pillars?)(?=$|[\s_-])/i.test(layer))continue;
    for(const subpath of path.subpaths){
      const points=subpath.closed?[...subpath.points,subpath.points[0]]:subpath.points;
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];
        if(!a||!b||!a.every(Number.isFinite)||!b.every(Number.isFinite)||!inCrop([a,b],options.crop,.01/scale)||distance(a,b)*scale>.61)continue;
        const first=node(a),second=node(b);if(first===second)continue;
        const key=first<second?`${first},${second}`:`${second},${first}`,duplicate=segmentKeys.get(key);
        if(duplicate!==undefined){if(!segments[duplicate].sourceIds.includes(path.id))segments[duplicate].sourceIds.push(path.id);}
        else {segmentKeys.set(key,segments.length);segments.push({a:first,b:second,sourceIds:[path.id]});}
      }
    }
  }
  const adjacent:number[][]=nodes.map(()=>[]);
  segments.forEach((s,i)=>{adjacent[s.a].push(i);adjacent[s.b].push(i);});
  const visited=new Set<number>(),columns:VectorWallResult['columns']=[];
  for(let first=0;first<nodes.length;first++){
    if(visited.has(first)||!adjacent[first].length)continue;
    const component:number[]=[],pending=[first],sourceIds=new Set<string>();visited.add(first);
    while(pending.length){
      const current=pending.pop()!;component.push(current);
      for(const edge of adjacent[current]){
        const s=segments[edge],next=s.a===current?s.b:s.a;s.sourceIds.forEach(id=>sourceIds.add(id));
        if(!visited.has(next)){visited.add(next);pending.push(next);}
      }
    }
    // An open or branching graph is insufficient evidence of one solid column.
    if(component.length<4||component.length>256||component.some(i=>adjacent[i].length!==2))continue;
    const ring:Point[]=[];let current=first,previousEdge=-1;
    do {
      ring.push(nodes[current]);const edge=adjacent[current].find(i=>i!==previousEdge)!;const s=segments[edge];current=s.a===current?s.b:s.a;previousEdge=edge;
    }while(current!==first&&ring.length<=component.length);
    if(current!==first||ring.length!==component.length)continue;
    const points=cleanPolygon(ring,.002/scale);if(points.length!==4)continue;
    const vectors=points.map((p,i)=>subtract(points[(i+1)%4],p)),lengths=vectors.map(v=>Math.hypot(...v));
    if(lengths.some(length=>length*scale<.15-1e-6||length*scale>.6+1e-6)||vectors.some((v,i)=>Math.abs(dot(v,vectors[(i+1)%4]))>lengths[i]*lengths[(i+1)%4]*.02))continue;
    if(Math.abs(lengths[0]-lengths[2])*scale>.005||Math.abs(lengths[1]-lengths[3])*scale>.005||area(points)<lengths[0]*lengths[1]*.98)continue;
    columns.push({points,sourceIds:[...sourceIds]});
  }
  return columns;
}

/** Structural outlines need independent hatch clipped to the compact frame, not generic floor hatch. */
function hatchedColumnFrames(paths:VectorPath[],options:VectorWallOptions):VectorWallResult['columns'] {
  const scale=options.metresPerPixel,tolerance=.005/scale;
  type Face={axis:number;start:number;end:number;sourceIds:string[]};
  const horizontal:Face[]=[],vertical:Face[]=[],hatch:{a:Point;b:Point;sourceId:string}[]=[];
  for(const path of paths){
    if(path.paint==='fill'||path.dash.length||unrelatedLayer.test(path.layer??''))continue;
    const isHatch=/hatch/i.test(path.layer??''),isStructure=structuralFillLayer.test(path.layer??'')||glazingLayer.test(path.layer??'')||/column|pillar/i.test(path.layer??'');
    if(!isHatch&&!isStructure)continue;
    for(const s of path.subpaths){
      const points=s.closed?[...s.points,s.points[0]]:s.points;
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];if(!a||!b||!a.every(Number.isFinite)||!b.every(Number.isFinite)||!inCrop([a,b],options.crop,tolerance))continue;
        const dx=Math.abs(a[0]-b[0]),dy=Math.abs(a[1]-b[1]);
        if(isHatch){if(s.points.length===2&&Math.min(dx,dy)*scale>.015)hatch.push({a,b,sourceId:path.id});continue;}
        if(Math.max(dx,dy)*scale<.01)continue;
        if(dy*scale<=.002)horizontal.push({axis:(a[1]+b[1])/2,start:Math.min(a[0],b[0]),end:Math.max(a[0],b[0]),sourceIds:[path.id]});
        else if(dx*scale<=.002)vertical.push({axis:(a[0]+b[0])/2,start:Math.min(a[1],b[1]),end:Math.max(a[1],b[1]),sourceIds:[path.id]});
      }
    }
  }
  const merge=(faces:Face[])=>{
    const groups:Face[][]=[];
    for(const face of faces.sort((a,b)=>a.axis-b.axis||a.start-b.start)){
      const last=groups.at(-1);if(last&&face.axis-last[0].axis<=tolerance)last.push(face);else groups.push([face]);
    }
    return groups.flatMap(group=>{
      const merged:Face[]=[];
      for(const face of group.sort((a,b)=>a.start-b.start)){
        const last=merged.at(-1);if(last&&face.start<=last.end+tolerance){last.end=Math.max(last.end,face.end);last.sourceIds=[...new Set([...last.sourceIds,...face.sourceIds])];}
        else merged.push({...face,axis:group[0].axis,sourceIds:[...face.sourceIds]});
      }return merged;
    });
  };
  const hs=merge(horizontal),vs=merge(vertical).sort((a,b)=>a.axis-b.axis),result:VectorWallResult['columns']=[];
  for(let i=0;i<vs.length;i++)for(let j=i+1;j<vs.length;j++){
    const left=vs[i],right=vs[j],width=(right.axis-left.axis)*scale;
    if(width>.6+1e-6)break;if(width<.15-1e-6)continue;
    const crossing=hs.filter(h=>h.start<=left.axis+tolerance&&h.end>=right.axis-tolerance&&h.axis>=Math.max(left.start,right.start)-tolerance&&h.axis<=Math.min(left.end,right.end)+tolerance).sort((a,b)=>a.axis-b.axis);
    for(let top=0;top<crossing.length;top++)for(let bottom=top+1;bottom<crossing.length;bottom++){
      const a=crossing[top],b=crossing[bottom],height=(b.axis-a.axis)*scale;
      if(height>.6+1e-6)break;if(height<.15-1e-6)continue;
      const contains=([x,y]:Point)=>x>=left.axis-tolerance&&x<=right.axis+tolerance&&y>=a.axis-tolerance&&y<=b.axis+tolerance;
      const clipped=hatch.filter(h=>contains(h.a)&&contains(h.b));
      const unique=new Set(clipped.map(h=>[h.a,h.b].map(p=>p.map(v=>Math.round(v/tolerance)).join(',')).sort().join('|')));
      if(unique.size<3)continue;
      result.push({points:[[left.axis,a.axis],[right.axis,a.axis],[right.axis,b.axis],[left.axis,b.axis]],sourceIds:[...new Set([...left.sourceIds,...right.sourceIds,...a.sourceIds,...b.sourceIds,...clipped.map(h=>h.sourceId)])]});
    }
  }
  return result;
}

/** The PDF's exact compact clipping rectangle is evidence; a box fitted to hatch extents is not. */
function clippedHatchColumns(paths:VectorPath[],options:VectorWallOptions):VectorWallResult['columns'] {
  const scale=options.metresPerPixel,tolerance=.005/scale;
  const groups=new Map<string,{points:Point[];sourceIds:Set<string>;lines:Set<string>}>();
  for(const path of paths){
    const clip=path.clipRect;
    if(!clip||path.paint==='fill'||path.dash.length||! /hatch/i.test(path.layer??'')||unrelatedLayer.test(path.layer??''))continue;
    if(!Object.values(clip).every(Number.isFinite)||Math.min(clip.width,clip.height)*scale<.15||Math.max(clip.width,clip.height)*scale>.6)continue;
    const points:Point[]=[[clip.x,clip.y],[clip.x+clip.width,clip.y],[clip.x+clip.width,clip.y+clip.height],[clip.x,clip.y+clip.height]];
    if(!inCrop(points,options.crop,tolerance))continue;
    const key=[clip.x,clip.y,clip.width,clip.height].map(n=>Math.round(n*scale/.001)).join(',');
    for(const s of path.subpaths){
      if(s.closed||s.points.length!==2)continue;
      const [a,b]=s.points;
      if(!a.every(Number.isFinite)||!b.every(Number.isFinite)||Math.min(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]))*scale<=.015||!inCrop([a,b],clip,tolerance))continue;
      const group=groups.get(key)??{points,sourceIds:new Set<string>(),lines:new Set<string>()};groups.set(key,group);
      group.sourceIds.add(path.id);group.lines.add([a,b].map(p=>p.map(n=>Math.round(n/tolerance)).join(',')).sort().join('|'));
    }
  }
  return [...groups.values()].filter(g=>g.lines.size>=3).map(g=>({points:g.points,sourceIds:[...g.sourceIds]}));
}

function compactCap(points:Point[],scale:number) {
  if(points.length!==4||area(points)*scale*scale<=.005)return false;
  const sides=points.map((p,i)=>subtract(points[(i+1)%4],p)),lengths=sides.map(s=>Math.hypot(...s));
  return lengths.every(l=>l*scale>=.06&&l*scale<=.45)&&sides.every((s,i)=>Math.abs(dot(s,sides[(i+1)%4]))<=lengths[i]*lengths[(i+1)%4]*.02);
}
function pointSegmentDistance(p:Point,a:Point,b:Point) {
  const ab=subtract(b,a),length=dot(ab,ab),t=length?Math.max(0,Math.min(1,dot(subtract(p,a),ab)/length)):0;
  return distance(p,[a[0]+t*ab[0],a[1]+t*ab[1]]);
}

/** A fill supplies the area between both faces; a pair of unrelated dark lines does not. */
function filledStrips(points: Point[], sourceId: string, scale: number, allowShort=false): VectorWall[] {
  const walls: VectorWall[] = [];
  const minimumLength=allowShort ? .2 : MIN_LENGTH_M;
  const edges = points.map((a, i) => ({ a, b: points[(i + 1) % points.length] }));
  for (let i = 0; i < edges.length; i++) {
    const { a, b } = edges[i], length = distance(a, b);
    if (length * scale < minimumLength) continue;
    const direction: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const normal: Point = [-direction[1], direction[0]];
    for (let j = i + 1; j < edges.length; j++) {
      const { a: c, b: d } = edges[j], second = subtract(d, c), secondLength = distance(c, d);
      if (secondLength * scale < minimumLength || Math.abs(cross(direction, second)) > secondLength * .002) continue;
      // Opposing faces of a filled strip traverse in opposite directions.
      if (dot(direction, second) >= 0) continue;
      const offset = dot(subtract(c, a), normal), thicknessM = Math.abs(offset) * scale;
      if (thicknessM < MIN_THICKNESS_M || thicknessM > MAX_THICKNESS_M) continue;
      const from = Math.max(0, Math.min(dot(subtract(c, a), direction), dot(subtract(d, a), direction)));
      const to = Math.min(length, Math.max(dot(subtract(c, a), direction), dot(subtract(d, a), direction)));
      if ((to - from) * scale < Math.max(minimumLength, thicknessM * ((to-from)*scale<MIN_LENGTH_M?2:3))) continue;
      const point = (t: number, fraction = .5): Point => [a[0] + direction[0] * t + normal[0] * offset * fraction,
        a[1] + direction[1] * t + normal[1] * offset * fraction];
      // Check the strip interior as well as its centre, rejecting exterior-facing concavities.
      if (![.1, .5, .9].every(t => [.2, .5, .8].every(fraction => inside(point(from + (to - from) * t, fraction), points)))) continue;
      walls.push({ a: point(from), b: point(to), thicknessM, sourceIds: [sourceId], evidence:'fill' });
    }
  }
  return walls;
}

type GlassLine = { horizontal: boolean; axis: number; start: number; end: number; sourceId: string; glazing: boolean };
/** Unfilled structural faces need an explicit wall layer and parallel support. */
function outlinedWalls(paths:VectorPath[], options:VectorWallOptions, existing:VectorWallResult):VectorWall[] {
  const scale=options.metresPerPixel, lines:(Omit<GlassLine,'glazing'>&{wallLayer:boolean})[]=[];
  for(const path of paths){
    const layer=path.layer??'',wallLayer=/\b(?:wall|walls|partition|partitions)\b/i.test(layer.replace(/[_-]/g,' '));
    if((!wallLayer&&!/structur|bearing/i.test(layer))||glazingLayer.test(layer)||path.paint==='fill'||path.dash.length)continue;
    for(const s of path.subpaths){
      const points=s.closed?[...s.points,s.points[0]]:s.points;
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];if(!inCrop([a,b],options.crop,.01/scale)||distance(a,b)*scale<.7)continue;
        const horizontal=Math.abs(a[1]-b[1])*scale<=.01;if(!horizontal&&Math.abs(a[0]-b[0])*scale>.01)continue;
        const along=horizontal?0:1,across=horizontal?1:0;
        lines.push({horizontal,axis:(a[across]+b[across])/2,start:Math.min(a[along],b[along]),end:Math.max(a[along],b[along]),sourceId:path.id,wallLayer});
      }
    }
  }
  const result:VectorWall[]=[];
  for(let i=0;i<lines.length;i++)for(let j=i+1;j<lines.length;j++){
    const a=lines[i],b=lines[j],thicknessM=Math.abs(a.axis-b.axis)*scale;
    if(a.horizontal!==b.horizontal||(!a.wallLayer&&!b.wallLayer)||thicknessM<MIN_THICKNESS_M||thicknessM>MAX_THICKNESS_M)continue;
    const from=Math.max(a.start,b.start),to=Math.min(a.end,b.end);
    if((to-from)*scale<.7||to-from<.8*Math.min(a.end-a.start,b.end-b.start))continue;
    const axis=(a.axis+b.axis)/2, first:Point=a.horizontal?[from,axis]:[axis,from],last:Point=a.horizontal?[to,axis]:[axis,to];
    const near=(w:{a:Point;b:Point})=>{
      const along=a.horizontal?0:1,across=a.horizontal?1:0;
      return Math.abs(w.a[across]-w.b[across])*scale<.01&&Math.abs(w.a[across]-axis)*scale<.22&&
        Math.min(to,Math.max(w.a[along],w.b[along]))-Math.max(from,Math.min(w.a[along],w.b[along]))>=(to-from)*.8;
    };
    if([...existing.walls,...existing.windowBoundaries,...result].some(near))continue;
    result.push({a:first,b:last,thicknessM,sourceIds:[a.sourceId,b.sourceId],evidence:'outline'});
  }
  return result;
}
function glazingBoundaries(paths: VectorPath[], options: VectorWallOptions): VectorWallResult['windowBoundaries'] {
  const scale = options.metresPerPixel, lines: GlassLine[] = [];
  for (const path of paths) {
    if (unrelatedLayer.test(path.layer ?? '') || path.paint === 'fill' || path.dash.length) continue;
    const glazing = glazingLayer.test(path.layer ?? '');
    for (const subpath of path.subpaths) {
      const points = subpath.closed ? [...subpath.points, subpath.points[0]] : subpath.points;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (!a || !b || !inCrop([a, b], options.crop, .01 / scale) || distance(a, b) * scale < MIN_LENGTH_M) continue;
        const horizontal = Math.abs(a[1] - b[1]) * scale <= .01;
        if (!horizontal && Math.abs(a[0] - b[0]) * scale > .01) continue;
        const along = horizontal ? 0 : 1, across = horizontal ? 1 : 0;
        lines.push({ horizontal, axis: (a[across] + b[across]) / 2, start: Math.min(a[along], b[along]),
          end: Math.max(a[along], b[along]), sourceId: path.id, glazing });
      }
    }
  }
  const used = new Set<number>(), result: VectorWallResult['windowBoundaries'] = [];
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i) || !lines[i].glazing) continue;
    const a = lines[i], group = [i];
    for (let j = 0; j < lines.length; j++) {
      const b = lines[j];
      if (j !== i && !used.has(j) && a.horizontal === b.horizontal && Math.abs(a.start - b.start) * scale <= .05 &&
        Math.abs(a.end - b.end) * scale <= .05 && Math.abs(a.axis - b.axis) * scale <= .3) group.push(j);
    }
    // A named layer alone is insufficient: glazing must also have parallel boundary support.
    if (group.length < 2) continue;
    const axes = group.map(index => lines[index].axis), low = Math.min(...axes), high = Math.max(...axes);
    if ((high - low) * scale < .02 || (high - low) * scale > .3) continue;
    group.forEach(index => used.add(index));
    const axis = (low + high) / 2, start = Math.max(...group.map(index => lines[index].start)), end = Math.min(...group.map(index => lines[index].end));
    result.push({ a: a.horizontal ? [start, axis] : [axis, start], b: a.horizontal ? [end, axis] : [axis, end],
      sourceIds: [...new Set(group.map(index => lines[index].sourceId))] });
  }
  return result;
}

/**
 * Conservative vector suggestions. Compound floor fills, furniture and hatch strokes never
 * become walls. This recognises filled wall strips; it does not infer rooms or close door gaps.
 */
export function detectVectorWalls(paths: VectorPath[], options: VectorWallOptions): VectorWallResult {
  const scale = options.metresPerPixel, result: VectorWallResult = { walls: [], columns: [], windowBoundaries: [], notes: [] };
  if (!Number.isFinite(scale) || scale <= 0) { result.notes.push('Calibrate a known distance before detecting vector walls.'); return result; }
  let rejectedCompound = 0;
  const caps:NonNullable<VectorWallResult['jambs']>=[];
  for (const path of paths) {
    if (path.paint === 'stroke' || unrelatedLayer.test(path.layer ?? '')) continue;
    if (path.subpaths.length !== 1) { rejectedCompound++; continue; }
    const source = path.subpaths[0].points;
    if (source.length < 3 || source.length > 2_048 || source.some(p => !p.every(Number.isFinite)) || !inCrop(source, options.crop, .01 / scale)) continue;
    const points = cleanPolygon(source, .002 / scale);
    if (points.length < 3 || points.length > 64) continue;
    const allowShort=structuralFillLayer.test(path.layer??'');
    if(allowShort&&compactCap(points,scale))caps.push({points,sourceIds:[path.id]});
    const polygonArea = area(points), perimeter = points.reduce((sum, p, i) => sum + distance(p, points[(i + 1) % points.length]), 0);
    if (!perimeter || polygonArea * scale * scale < .025) continue;
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const widthM = (Math.max(...xs) - Math.min(...xs)) * scale, heightM = (Math.max(...ys) - Math.min(...ys)) * scale;
    if (columnLayer.test(path.layer ?? '') && points.length === 4 && Math.min(widthM, heightM) >= .15 &&
      Math.max(widthM, heightM) <= .6 && polygonArea * scale * scale / (widthM * heightM) >= .95) {
      const duplicate = result.columns.find(column => points.every(point => column.points.some(other => distance(point, other) * scale <= .005)));
      if (duplicate) duplicate.sourceIds.push(path.id);
      else result.columns.push({ points, sourceIds: [path.id] });
      continue;
    }
    // A broad floor region cannot become walls merely because its outline has narrow details.
    if (2 * polygonArea / perimeter * scale > MAX_THICKNESS_M || Math.max(widthM, heightM) < (allowShort ? .2 : MIN_LENGTH_M)) continue;
    for (const wall of filledStrips(points, path.id, scale,allowShort)) {
      const duplicate = result.walls.find(other => Math.abs(wall.thicknessM - other.thicknessM) <= .005 &&
        (distance(wall.a, other.a) * scale <= .005 && distance(wall.b, other.b) * scale <= .005 ||
          distance(wall.a, other.b) * scale <= .005 && distance(wall.b, other.a) * scale <= .005));
      if (duplicate) duplicate.sourceIds.push(path.id);
      else result.walls.push(wall);
    }
  }
  const columnOutlines=[...outlinedColumns(paths,options),...hatchedColumnFrames(paths,options),...clippedHatchColumns(paths,options)];
  for(const column of columnOutlines){
    const duplicate=result.columns.find(other=>column.points.every(p=>other.points.some(q=>distance(p,q)*scale<=.005)));
    if(duplicate)duplicate.sourceIds=[...new Set([...duplicate.sourceIds,...column.sourceIds])];else result.columns.push(column);
  }
  result.windowBoundaries = glazingBoundaries(paths, options);
  result.walls.push(...outlinedWalls(paths,options,result));
  const supports=[...result.walls,...result.columns.flatMap(c=>c.points.map((a,i)=>({a,b:c.points[(i+1)%c.points.length]})))];
  result.jambs=[];
  for(const cap of caps){
    if([...result.walls,...result.columns].some(s=>s.sourceIds.some(id=>cap.sourceIds.includes(id))))continue;
    if(!cap.points.some(p=>supports.some(s=>pointSegmentDistance(p,s.a,s.b)*scale<=.25)))continue;
    const duplicate=result.jambs.find(c=>cap.points.every(p=>c.points.some(q=>distance(p,q)*scale<=.005)));
    if(duplicate)duplicate.sourceIds=[...new Set([...duplicate.sourceIds,...cap.sourceIds])];else result.jambs.push(cap);
  }
  result.notes.push('Vector suggestions use filled wall faces, supported outline pairs and paired glazing lines. Open door gaps remain open.');
  result.notes.push('Review these suggestions: unsupported outline walls, curved walls and scanned drawings need another detection method.');
  if(columnOutlines.length)result.notes.push('Compact columns use explicit column-layer cycles, structural frames with clipped hatch, or exact rectangular PDF clips containing distinct hatch lines; source geometry was retained.');
  if(result.jambs.length)result.notes.push(`${result.jambs.length} small filled wall caps beside confirmed structure were retained as physical jamb support, not room candidates.`);
  if (rejectedCompound) result.notes.push(`${rejectedCompound} compound fills were excluded to avoid treating floor fills and furniture cutouts as walls.`);
  return result;
}
