import type { Point } from './pdfDraft';

/** One paint operation, including all its holes. Coordinates are preview pixels, y down. */
export interface VectorPath {
  id: string;
  layer?: string;
  subpaths: { points: Point[]; closed: boolean }[];
  paint: 'stroke' | 'fill' | 'fill-stroke';
  strokeWidth: number;
  strokeColor: [number, number, number];
  fillColor: [number, number, number];
  fillRule?: 'nonzero' | 'evenodd';
  /** Exact active rectangular clip in preview pixels; absent for arbitrary/unknown clip regions. */
  clipRect?: {x:number;y:number;width:number;height:number};
  dash: number[];
}
export interface VectorPage { paths: VectorPath[]; width: number; height: number; notes: string[] }
type Matrix = number[];
type Color = VectorPath['fillColor'];
type FillRule = 'nonzero' | 'evenodd';
type Bounds = [number,number,number,number];
type Subpaths = VectorPath['subpaths'];
type ClipRegion = { subpaths: Subpaths; rule: FillRule; bounds: Bounds };
type State = { matrix: Matrix; width: number; stroke: Color; fill: Color; dash: number[]; strokeAlpha: number; fillAlpha: number; strokeTransparent: boolean; fillTransparent: boolean; clipBox: Bounds; clips: ClipRegion[]; unknownClip: boolean };
const multiply = (a: Matrix, b: Matrix): Matrix => [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]];
const point = (m: Matrix, x: number, y: number): Point => [m[0]*x+m[2]*y+m[4], m[1]*x+m[3]*y+m[5]];
const color = (value: unknown): Color | undefined => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
  ? [parseInt(value.slice(1,3),16)/255, parseInt(value.slice(3,5),16)/255, parseInt(value.slice(5,7),16)/255] : undefined;

/** PDF.js 6 numeric DrawOPS; deliberately separate from PDF.js's public OPS values. */
export function decodeDrawPath(data: ArrayLike<number>, matrix: Matrix): VectorPath['subpaths'] {
  const result: VectorPath['subpaths'] = [];
  let active: VectorPath['subpaths'][number] | undefined, current: Point = [0,0], origin: Point = [0,0];
  const add = (x: number, y: number) => {
    // Canvas/PDF closePath starts the next segment at the closed subpath's origin.
    if(active?.closed) { active={points:[point(matrix,...current)],closed:false};result.push(active);origin=current; }
    current = [x,y]; active?.points.push(point(matrix,x,y));
  };
  for (let i=0; i<data.length;) {
    const op = data[i++];
    if (op === 0) { active = { points: [], closed: false }; result.push(active); add(data[i++],data[i++]);origin=current; }
    else if (op === 1) add(data[i++],data[i++]);
    else if (op === 2 || op === 3) {
      const start = current, c1: Point = [data[i++],data[i++]], c2: Point = op === 2 ? [data[i++],data[i++]] : c1;
      const end: Point = [data[i++],data[i++]];
      // Curves support door/furniture evidence; wall strips require straight edges.
      const length = Math.hypot(...point([matrix[0],matrix[1],matrix[2],matrix[3],0,0], end[0]-start[0],end[1]-start[1]));
      const steps = Math.min(64,Math.max(8,Math.ceil(length/2)));
      for (let j=1;j<=steps;j++) { const t=j/steps,u=1-t;
        add(...(op===2 ? [u*u*u*start[0]+3*u*u*t*c1[0]+3*u*t*t*c2[0]+t*t*t*end[0],u*u*u*start[1]+3*u*u*t*c1[1]+3*u*t*t*c2[1]+t*t*t*end[1]]
          : [u*u*start[0]+2*u*t*c1[0]+t*t*end[0],u*u*start[1]+2*u*t*c1[1]+t*t*end[1]]) as Point);
      }
    } else if (op === 4) { if (active) { active.closed = true; current=origin; } }
    else throw new Error('Unsupported numeric PDF path.');
  }
  if (result.some(s=>s.points.some(p=>!p.every(Number.isFinite)))) throw new Error('Invalid PDF path coordinates.');
  return result.filter(s=>s.points.length>=2);
}

const bounds = (subpaths: Subpaths): Bounds => {
  const b: Bounds=[Infinity,Infinity,-Infinity,-Infinity];
  for(const s of subpaths)for(const [x,y] of s.points){b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);}return b;
};
const intersect = (a:Bounds,b:Bounds):Bounds => [Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];
const cross = (a:Point,b:Point,c:Point) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const edges = (subpaths:Subpaths,close:boolean):[Point,Point][] => subpaths.flatMap(s=>s.points.flatMap((p,i)=>i+1<s.points.length?[[p,s.points[i+1]] as [Point,Point]]:(close||s.closed)?[[p,s.points[0]] as [Point,Point]]:[]));
const touches = (a:Point,b:Point,c:Point,d:Point) => Math.max(a[0],b[0])+1e-8>=Math.min(c[0],d[0])&&Math.max(c[0],d[0])+1e-8>=Math.min(a[0],b[0])&&Math.max(a[1],b[1])+1e-8>=Math.min(c[1],d[1])&&Math.max(c[1],d[1])+1e-8>=Math.min(a[1],b[1])&&cross(a,b,c)*cross(a,b,d)<=1e-12&&cross(c,d,a)*cross(c,d,b)<=1e-12;
function inside(p:Point,subpaths:Subpaths,rule:FillRule) {
  let winding=0;
  for(const [a,b] of edges(subpaths,true)) {
    if(Math.abs(cross(a,b,p))<1e-8&&p[0]>=Math.min(a[0],b[0])-1e-8&&p[0]<=Math.max(a[0],b[0])+1e-8&&p[1]>=Math.min(a[1],b[1])-1e-8&&p[1]<=Math.max(a[1],b[1])+1e-8)return true;
    if(a[1]<=p[1]){if(b[1]>p[1]&&cross(a,b,p)>0)winding++;}
    else if(b[1]<=p[1]&&cross(a,b,p)<0)winding--;
  }
  return rule==='evenodd'?Math.abs(winding)%2===1:winding!==0;
}
function rectangular(subpaths:Subpaths,b:Bounds) {
  if(subpaths.length!==1)return false;
  const original=subpaths[0].points,last=original.at(-1),first=original[0];
  const p=last&&first&&last[0]===first[0]&&last[1]===first[1]?original.slice(0,-1):original;
  return p.length===4&&b[0]<b[2]&&b[1]<b[3]&&new Set(p.map(v=>v.join(','))).size===4&&p.every((v,i)=>(v[0]===b[0]||v[0]===b[2])&&(v[1]===b[1]||v[1]===b[3])&&(v[0]===p[(i+1)%4][0]||v[1]===p[(i+1)%4][1]));
}
function addClip(state:State,subpaths:Subpaths,rule:FillRule) {
  const b=bounds(subpaths);state.clipBox=intersect(state.clipBox,b);
  if(subpaths.length&&!rectangular(subpaths,b))state.clips=[...state.clips,{subpaths,rule,bounds:b}];
}
/** Preserve only complete paint operations. Cropping a compound fill can turn its cut edge into a false wall. */
function clipStatus(state:State,subpaths:Subpaths,fill:boolean,rule:FillRule):'inside'|'outside'|'partial' {
  if(state.unknownClip)return 'partial';
  const b=bounds(subpaths),c=state.clipBox;
  if(c[0]>=c[2]||c[1]>=c[3]||b[2]<c[0]||b[0]>c[2]||b[3]<c[1]||b[1]>c[3])return 'outside';
  if(b[0]<c[0]-1e-8||b[1]<c[1]-1e-8||b[2]>c[2]+1e-8||b[3]>c[3]+1e-8)return 'partial';
  const points=subpaths.flatMap(s=>s.points),segments=state.clips.length?edges(subpaths,fill):[];
  for(const clip of state.clips){
    const membership=points.map(p=>inside(p,clip.subpaths,clip.rule));
    if(edges(clip.subpaths,true).some(([a,b])=>segments.some(([c,d])=>touches(a,b,c,d))))return 'partial';
    // A clip hole can lie wholly inside a filled shape without touching its boundary.
    if(fill&&clip.subpaths.some(s=>s.points.some(p=>inside(p,subpaths,rule))))return 'partial';
    if(membership.every(Boolean))continue;
    return membership.some(Boolean)?'partial':'outside';
  }
  return 'inside';
}

/** Liang–Barsky clipping of a single stroke centreline. It never invents a filled cut edge. */
function clipLine(a:Point,b:Point,box:Bounds):Point[]|null {
  const dx=b[0]-a[0],dy=b[1]-a[1],p=[-dx,dx,-dy,dy],q=[a[0]-box[0],box[2]-a[0],a[1]-box[1],box[3]-a[1]];
  let from=0,to=1;
  for(let i=0;i<4;i++){
    if(Math.abs(p[i])<1e-15){if(q[i]<0)return null;continue;}
    const t=q[i]/p[i];if(p[i]<0)from=Math.max(from,t);else to=Math.min(to,t);if(from>to)return null;
  }
  return from<to?[[a[0]+from*dx,a[1]+from*dy],[a[0]+to*dx,a[1]+to*dy]]:null;
}

/** Read original vector geometry, never raster text/hatch edges or a bounding rectangle around a compound fill. */
export function extractVectorPaths(operators: { fnArray: number[]; argsArray: unknown[][] }, ops: Record<string,number>, viewport: {transform: number[]; width:number; height:number}, layers: Iterable<[string,{name?:unknown;visible?:boolean}]>): VectorPage {
  const paths: VectorPath[] = [], notes: string[] = [], names = new Map(layers);
  let state: State = { matrix: viewport.transform, width:1,stroke:[0,0,0],fill:[0,0,0],dash:[],strokeAlpha:1,fillAlpha:1,strokeTransparent:false,fillTransparent:false,clipBox:[0,0,viewport.width,viewport.height],clips:[],unknownClip:false };
  const stack: State[] = [], marked: {layer?:string;visible:boolean}[] = [];
  let unsupported=0, vertices=0, clipped=0, uninspectableClips=0, pendingClip:FillRule|null=null;
  const save = () => stack.push({...state,matrix:[...state.matrix],dash:[...state.dash]});
  const restore = () => { state = stack.pop() ?? state;pendingClip=null; };
  const fills = new Set([ops.fill,ops.eoFill,ops.fillStroke,ops.eoFillStroke,ops.closeFillStroke,ops.closeEOFillStroke]);
  const strokes = new Set([ops.stroke,ops.closeStroke,ops.fillStroke,ops.eoFillStroke,ops.closeFillStroke,ops.closeEOFillStroke]);
  const evenOdd = new Set([ops.eoFill,ops.eoFillStroke,ops.closeEOFillStroke]);
  for (let i=0;i<operators.fnArray.length;i++) {
    const fn=operators.fnArray[i], a=operators.argsArray[i] ?? [];
    if (fn===ops.save) save();
    else if (fn===ops.restore) restore();
    else if (fn===ops.transform) state.matrix=multiply(state.matrix,a as number[]);
    else if (fn===ops.paintFormXObjectBegin) {
      save();if(a[0])state.matrix=multiply(state.matrix,a[0] as number[]);
      if(a[1]){
        const [x0,y0,x1,y1]=a[1] as number[];
        if([x0,y0,x1,y1].every(Number.isFinite))addClip(state,[{points:[[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([x,y])=>point(state.matrix,x,y)),closed:true}],'nonzero');
        else {state.unknownClip=true;uninspectableClips++;}
      }
    }
    else if (fn===ops.paintFormXObjectEnd) restore();
    else if (fn===ops.setLineWidth) state.width=Number(a[0]);
    else if (fn===ops.setDash) state.dash=Array.from(a[0] as number[]);
    else if (fn===ops.setStrokeRGBColor) {const c=color(a[0]);if(c){state.stroke=c;state.strokeTransparent=false;}}
    else if (fn===ops.setFillRGBColor) {const c=color(a[0]);if(c){state.fill=c;state.fillTransparent=false;}}
    else if (fn===ops.setStrokeTransparent) state.strokeTransparent=true;
    else if (fn===ops.setFillTransparent) state.fillTransparent=true;
    else if (fn===ops.clip) pendingClip='nonzero';
    else if (fn===ops.eoClip) pendingClip='evenodd';
    else if (fn===ops.setGState) {
      for(const [key,value] of a[0] as [string,unknown][]) {
        if(key==='LW')state.width=Number(value);
        if(key==='CA')state.strokeAlpha=Number(value);
        if(key==='ca')state.fillAlpha=Number(value);
        if(key==='D')state.dash=Array.from((value as [number[],number])[0]);
      }
    } else if (fn===ops.beginMarkedContent || fn===ops.beginMarkedContentProps) {
      const group=a[1] as {id?:string;type?:string}|undefined, info=group?.id ? names.get(group.id):undefined;
      marked.push({layer:typeof info?.name==='string'?info.name:undefined,visible:info?.visible!==false});
    } else if(fn===ops.endMarkedContent) marked.pop();
    else if(fn===ops.constructPath) {
      const paint=Number(a[0]), fill=fills.has(paint)&&state.fillAlpha>0&&!state.fillTransparent, stroke=strokes.has(paint)&&state.strokeAlpha>0&&!state.strokeTransparent;
      const visible=(fill||stroke)&&!marked.some(m=>!m.visible), rule:FillRule=evenOdd.has(paint)?'evenodd':'nonzero';
      if(!visible&&!pendingClip)continue;
      const data=(a[1] as unknown[])?.[0];
      try {
        if(data!==null&&data!==undefined&&!(Array.isArray(data)||ArrayBuffer.isView(data)))throw new Error('Uninspectable path.');
        let subpaths=data?decodeDrawPath(data as ArrayLike<number>,state.matrix):[];
        vertices+=subpaths.reduce((n,s)=>n+s.points.length,0);
        if(vertices>2_000_000 || paths.length>=200_000) {notes.push('Vector analysis reached its local size limit. Review incomplete geometry.');break;}
        const clippingSubpaths=subpaths;
        if(visible&&subpaths.length){
          let status=clipStatus(state,subpaths,fill,rule);
          const exactRectangle=!state.unknownClip&&state.clips.length===0;
          if(status==='partial'&&!fill&&stroke&&exactRectangle&&subpaths.length===1&&!subpaths[0].closed&&subpaths[0].points.length===2){
            const clippedLine=clipLine(subpaths[0].points[0],subpaths[0].points[1],state.clipBox);
            if(clippedLine){subpaths=[{points:clippedLine,closed:false}];status='inside';}else status='outside';
          }
          if(status==='partial')clipped++;
          if(status==='inside'){
            const scale=Math.sqrt(Math.abs(state.matrix[0]*state.matrix[3]-state.matrix[1]*state.matrix[2]));
            const [x,y,right,bottom]=state.clipBox;
            const clipRect=exactRectangle?{x,y,width:right-x,height:bottom-y}:undefined;
            paths.push({id:`pdf-path-${i}`,layer:[...marked].reverse().find(m=>m.layer)?.layer,subpaths,paint:fill?(stroke?'fill-stroke':'fill'):'stroke',strokeWidth:state.width*scale,strokeColor:state.stroke,fillColor:state.fill,fillRule:rule,clipRect,dash:state.dash.map(d=>d*scale)});
          }
        }
        // W/W* takes effect after this path is painted or ended, never as a painted shape itself.
        if(pendingClip)addClip(state,clippingSubpaths,pendingClip);
      } catch {unsupported++;if(pendingClip){state.unknownClip=true;uninspectableClips++;}}
      pendingClip=null;
    }
  }
  if(unsupported)notes.push(`${unsupported} unsupported vector paint operations were skipped; inspect the original drawing.`);
  if(uninspectableClips)notes.push(`${uninspectableClips} clipping paths could not be inspected; affected geometry was omitted until the enclosing graphics state was restored.`);
  if(clipped)notes.push(`${clipped} partly clipped or uninspectable clipped paint operations were omitted; review the original drawing for missing geometry.`);
  if(!paths.length)notes.push('No usable vector paths. Scanned drawings still need image-based review.');
  return {paths,width:viewport.width,height:viewport.height,notes};
}
