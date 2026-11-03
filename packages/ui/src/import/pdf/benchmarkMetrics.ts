import { distPointSeg, isSimplePolygon, signedArea } from '@behavior-sim/sim-core';
import type { Point } from './pdfDraft';

export interface BenchmarkPolygon { points: Point[]; certainty?: 'clear' | 'uncertain'; name?: string; id?: string; kind?: string; category?: string }
export interface BenchmarkWall { a: Point; b: Point; certainty?: 'clear' | 'uncertain'; id?: string }
export interface BenchmarkGeometry { rooms: BenchmarkPolygon[]; furniture: BenchmarkPolygon[]; walls: BenchmarkWall[] }
export interface BenchmarkSettings { metresPerPixel: number; polygonIouThreshold?: number; wallToleranceM?: number; wallSampleSpacingM?: number; wallAngleToleranceDeg?: number }
export interface ScopedBenchmarkSettings extends BenchmarkSettings { deskCoverageThreshold?: number; negativeIouThreshold?: number }
export interface BenchmarkReference extends BenchmarkGeometry { negativeRegions?: BenchmarkPolygon[] }
export interface PolygonMetrics {
  predictionCount: number; referenceCount: number; uncertainReferenceCount: number;
  matches: { prediction: number; reference: number; iou: number }[];
  missedReferenceIndices: number[]; extraPredictionIndices: number[]; ignoredPredictionIndices: number[];
  precision: number | null; recall: number | null; meanMatchedIou: number | null;
}
export interface WallCoverage { index: number; lengthM: number; coveredM: number; ignoredM: number; coveredFraction: number | null; meanDistanceM: number | null }
export interface WallMetrics {
  predictionLengthM: number; evaluatedPredictionLengthM: number; referenceLengthM: number; uncertainReferenceLengthM: number;
  matchedPredictionLengthM: number; matchedReferenceLengthM: number; precision: number | null; recall: number | null;
  predictionCoverage: WallCoverage[]; referenceCoverage: WallCoverage[];
  mostlyUnsupportedPredictionIndices: number[]; mostlyMissedReferenceIndices: number[];
}
const ratio = (a: number, b: number) => b > 0 ? a / b : null;
const finitePoint = (p: Point) => p.length === 2 && p.every(Number.isFinite);
const polygonValid = (p: Point[]) => p.length >= 3 && p.every(finitePoint) && Math.abs(signedArea(p)) > 1e-8 && isSimplePolygon(p);
const box = (p: Point[]) => ({ x0: Math.min(...p.map(p => p[0])), y0: Math.min(...p.map(p => p[1])), x1: Math.max(...p.map(p => p[0])), y1: Math.max(...p.map(p => p[1])) });

/** One-to-one maximum-cardinality matching; high IoU candidates are preferred deterministically. */
export function polygonMetrics(predictions: BenchmarkPolygon[], references: BenchmarkPolygon[], threshold = .5): PolygonMetrics {
  if (!(threshold > 0 && threshold <= 1)) throw new Error('Polygon IoU threshold must be between zero and one.');
  const validP = predictions.map(p => polygonValid(p.points)), validR = references.map(p => polygonValid(p.points));
  const areasP = predictions.map((p, i) => validP[i] ? Math.abs(signedArea(p.points)) : 0), areasR = references.map((p, i) => validR[i] ? Math.abs(signedArea(p.points)) : 0);
  const boxesP = predictions.map((p, i) => validP[i] ? box(p.points) : null), boxesR = references.map((p, i) => validR[i] ? box(p.points) : null);
  const iou = (p: number, r: number) => {
    const a = boxesP[p], b = boxesR[r];
    if (!a || !b || a.x0 >= b.x1 || b.x0 >= a.x1 || a.y0 >= b.y1 || b.y0 >= a.y1) return 0;
    const intersection = unionOverlapArea([predictions[p].points], [references[r].points]);
    return Math.max(0, intersection / (areasP[p] + areasR[r] - intersection));
  };
  const clear = references.map((r, i) => ({ r, i })).filter(({r}) => r.certainty !== 'uncertain').map(({i}) => i);
  const uncertain = references.map((r, i) => ({ r, i })).filter(({r}) => r.certainty === 'uncertain').map(({i}) => i);
  const candidates = predictions.map((_, p) => clear.map(r => ({ reference: r, iou: iou(p, r) })).filter(pair => pair.iou >= threshold).sort((a,b) => b.iou-a.iou || a.reference-b.reference));
  const assignment = new Map<number, number>();
  const assign = (p: number, seen: Set<number>): boolean => {
    for (const pair of candidates[p]) {
      if (seen.has(pair.reference)) continue;
      seen.add(pair.reference);
      const previous = assignment.get(pair.reference);
      if (previous === undefined || assign(previous, seen)) { assignment.set(pair.reference, p); return true; }
    }
    return false;
  };
  predictions.map((_, i) => i).sort((a,b) => (candidates[b][0]?.iou ?? 0) - (candidates[a][0]?.iou ?? 0) || a-b).forEach(p => assign(p, new Set()));
  const matches = [...assignment].map(([reference,prediction]) => ({prediction,reference,iou:iou(prediction,reference)})).sort((a,b)=>a.prediction-b.prediction);
  const matchedP = new Set(matches.map(m=>m.prediction)), matchedR = new Set(matches.map(m=>m.reference));
  const ignoredPredictionIndices = predictions.map((_,i)=>i).filter(p=>!matchedP.has(p) && candidates[p].length===0 && uncertain.some(r=>iou(p,r)>=threshold));
  const ignored = new Set(ignoredPredictionIndices);
  return { predictionCount: predictions.length, referenceCount: clear.length, uncertainReferenceCount: uncertain.length, matches,
    missedReferenceIndices: clear.filter(r=>!matchedR.has(r)), extraPredictionIndices: predictions.map((_,i)=>i).filter(p=>!matchedP.has(p)&&!ignored.has(p)), ignoredPredictionIndices,
    precision: ratio(matches.length,predictions.length-ignored.size), recall: ratio(matches.length,clear.length), meanMatchedIou: ratio(matches.reduce((n,m)=>n+m.iou,0),matches.length) };
}

const wallLength = (w: BenchmarkWall) => finitePoint(w.a) && finitePoint(w.b) ? Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]) : 0;
/** Wall scores measure supported length, not the number of arbitrarily split segments. */
export function wallMetrics(predictions: BenchmarkWall[], references: BenchmarkWall[], settings: BenchmarkSettings): WallMetrics {
  const mpp=settings.metresPerPixel, tolerance=settings.wallToleranceM ?? .15, spacing=settings.wallSampleSpacingM ?? .1, angle=settings.wallAngleToleranceDeg ?? 10;
  if (!(Number.isFinite(mpp)&&mpp>0&&Number.isFinite(tolerance)&&tolerance>0&&Number.isFinite(spacing)&&spacing>0&&angle>=0&&angle<90)) throw new Error('Use finite positive scale, wall tolerance and sample spacing.');
  const clear=references.map((r,i)=>({r,i})).filter(({r})=>r.certainty!=='uncertain'), uncertain=references.filter(r=>r.certainty==='uncertain');
  const cos=Math.cos(angle*Math.PI/180);
  const coverage=(source:BenchmarkWall,index:number,targets:BenchmarkWall[],ignored:BenchmarkWall[]):WallCoverage=>{
    const length=wallLength(source), lengthM=length*mpp;
    if(!length) return {index,lengthM:0,coveredM:0,ignoredM:0,coveredFraction:null,meanDistanceM:null};
    const parallel=(w:BenchmarkWall)=>{ const d=wallLength(w); return d>0&&Math.abs((w.b[0]-w.a[0])*(source.b[0]-source.a[0])+(w.b[1]-w.a[1])*(source.b[1]-source.a[1]))/(d*length)>=cos-1e-12; };
    const t=targets.filter(parallel), ig=ignored.filter(parallel), steps=Math.max(1,Math.ceil(lengthM/spacing));
    if(steps>100_000) throw new Error('Wall benchmark exceeds its sampling limit. Check drawing scale.');
    let hits=0,ignore=0,distances=0;
    for(let i=0;i<steps;i++){
      const f=(i+.5)/steps,p:Point=[source.a[0]+(source.b[0]-source.a[0])*f,source.a[1]+(source.b[1]-source.a[1])*f];
      const d=Math.min(...t.map(w=>distPointSeg(p,[w.a,w.b])*mpp));
      if(d<=tolerance){hits++;distances+=d;}
      else if(ig.some(w=>distPointSeg(p,[w.a,w.b])*mpp<=tolerance))ignore++;
    }
    return {index,lengthM,coveredM:lengthM*hits/steps,ignoredM:lengthM*ignore/steps,coveredFraction:ratio(hits,steps-ignore),meanDistanceM:ratio(distances,hits)};
  };
  const predictionCoverage=predictions.map((p,i)=>coverage(p,i,clear.map(({r})=>r),uncertain));
  const referenceCoverage=clear.map(({r,i})=>coverage(r,i,predictions,[]));
  const sum=(items:WallCoverage[],key:'lengthM'|'coveredM'|'ignoredM')=>items.reduce((n,item)=>n+item[key],0);
  const predictionLengthM=sum(predictionCoverage,'lengthM'), evaluatedPredictionLengthM=predictionLengthM-sum(predictionCoverage,'ignoredM'), referenceLengthM=sum(referenceCoverage,'lengthM');
  const matchedPredictionLengthM=sum(predictionCoverage,'coveredM'),matchedReferenceLengthM=sum(referenceCoverage,'coveredM');
  return {predictionLengthM,evaluatedPredictionLengthM,referenceLengthM,uncertainReferenceLengthM:uncertain.reduce((n,w)=>n+wallLength(w)*mpp,0),matchedPredictionLengthM,matchedReferenceLengthM,
    precision:ratio(matchedPredictionLengthM,evaluatedPredictionLengthM),recall:ratio(matchedReferenceLengthM,referenceLengthM),predictionCoverage,referenceCoverage,
    mostlyUnsupportedPredictionIndices:predictionCoverage.filter(c=>c.coveredFraction!==null&&c.coveredFraction<.5).map(c=>c.index),mostlyMissedReferenceIndices:referenceCoverage.filter(c=>c.coveredFraction!==null&&c.coveredFraction<.5).map(c=>c.index)};
}

export function evaluateDetection(prediction: BenchmarkGeometry, reference: BenchmarkGeometry, settings: BenchmarkSettings) {
  return { rooms:polygonMetrics(prediction.rooms,reference.rooms,settings.polygonIouThreshold),furniture:polygonMetrics(prediction.furniture,reference.furniture,settings.polygonIouThreshold),walls:wallMetrics(prediction.walls,reference.walls,settings),
    settings:{metresPerPixel:settings.metresPerPixel,polygonIouThreshold:settings.polygonIouThreshold??.5,wallToleranceM:settings.wallToleranceM??.15,wallSampleSpacingM:settings.wallSampleSpacingM??.1,wallAngleToleranceDeg:settings.wallAngleToleranceDeg??10} };
}

type Interval = [number,number];
const boxesOverlap=(a:ReturnType<typeof box>,b:ReturnType<typeof box>)=>a.x0<b.x1&&b.x0<a.x1&&a.y0<b.y1&&b.y0<a.y1;
/** At a non-vertex x, a simple polygon crosses an even number of times. */
function verticalUnion(polygons:Point[][],x:number):Interval[] {
  const intervals:Interval[]=[];
  for(const polygon of polygons){
    const ys:number[]=[];
    for(let i=0;i<polygon.length;i++){
      const a=polygon[i],b=polygon[(i+1)%polygon.length];
      if(x>Math.min(a[0],b[0])&&x<Math.max(a[0],b[0]))ys.push(a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]));
    }
    ys.sort((a,b)=>a-b);for(let i=0;i+1<ys.length;i+=2)intervals.push([ys[i],ys[i+1]]);
  }
  intervals.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const merged:Interval[]=[];
  for(const interval of intervals){const last=merged.at(-1);if(last&&interval[0]<=last[1]+1e-9)last[1]=Math.max(last[1],interval[1]);else merged.push([...interval]);}
  return merged;
}
/** Exact piecewise-linear integration of (union A) ∩ (union B), including overlapping predictions. */
function unionOverlapArea(a:Point[][],b:Point[][]) {
  if(!a.length||!b.length)return 0;
  const polygons=[...a,...b],xs=polygons.flatMap(p=>p.map(v=>v[0]));
  const segments=polygons.flatMap(p=>p.map((v,i)=>[v,p[(i+1)%p.length]] as [Point,Point]));
  // Interval ordering can change only at a vertex or a segment intersection.
  for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
    const [p,q]=segments[i],[r,s]=segments[j],dx=q[0]-p[0],dy=q[1]-p[1],ex=s[0]-r[0],ey=s[1]-r[1],den=dx*ey-dy*ex;
    if(Math.abs(den)<1e-12)continue;
    const t=((r[0]-p[0])*ey-(r[1]-p[1])*ex)/den,u=((r[0]-p[0])*dy-(r[1]-p[1])*dx)/den;
    if(t>0&&t<1&&u>0&&u<1)xs.push(p[0]+t*dx);
  }
  const cuts=xs.sort((x,y)=>x-y).filter((x,i,s)=>i===0||x-s[i-1]>1e-9);let area=0;
  for(let k=0;k+1<cuts.length;k++){
    const width=cuts[k+1]-cuts[k],x=(cuts[k]+cuts[k+1])/2,aa=verticalUnion(a,x),bb=verticalUnion(b,x);let i=0,j=0,length=0;
    while(i<aa.length&&j<bb.length){length+=Math.max(0,Math.min(aa[i][1],bb[j][1])-Math.max(aa[i][0],bb[j][0]));if(aa[i][1]<bb[j][1])i++;else j++;}
    area+=width*length;
  }
  return area;
}

/** Coverage, not classification accuracy: split desks may jointly cover one annotated desk group. */
export function polygonUnionCoverage(predictions:BenchmarkPolygon[],references:BenchmarkPolygon[],settings:{metresPerPixel:number;coverageThreshold?:number}) {
  const threshold=settings.coverageThreshold??.8,mpp=settings.metresPerPixel;
  if(!(Number.isFinite(mpp)&&mpp>0&&threshold>0&&threshold<=1))throw Error('Use a positive scale and coverage threshold between zero and one.');
  const refs=references.map((r,index)=>({r,index})).filter(({r})=>r.certainty!=='uncertain'&&polygonValid(r.points));
  const preds=predictions.map((p,index)=>({p,index})).filter(({p})=>polygonValid(p.points));
  const perReference=refs.map(({r,index})=>{
    const nearby=preds.filter(({p})=>boxesOverlap(box(p.points),box(r.points))&&unionOverlapArea([p.points],[r.points])>1e-8);
    const referenceAreaM2=Math.abs(signedArea(r.points))*mpp*mpp,coveredAreaM2=Math.min(referenceAreaM2,unionOverlapArea(nearby.map(({p})=>p.points),[r.points])*mpp*mpp);
    return {reference:index,referenceAreaM2,coveredAreaM2,coverage:ratio(coveredAreaM2,referenceAreaM2),contributingPredictionIndices:nearby.map(({index})=>index)};
  });
  const contributingPredictionIndices=[...new Set(perReference.flatMap(r=>r.contributingPredictionIndices))].sort((a,b)=>a-b);
  const polygons=refs.map(({r})=>r.points),referenceAreaM2=unionOverlapArea(polygons,polygons)*mpp*mpp;
  const coveredAreaM2=Math.min(referenceAreaM2,unionOverlapArea(preds.filter(({index})=>contributingPredictionIndices.includes(index)).map(({p})=>p.points),polygons)*mpp*mpp);
  return {referenceCount:refs.length,referenceAreaM2,coveredAreaM2,coverage:ratio(coveredAreaM2,referenceAreaM2),threshold,perReference,contributingPredictionIndices,
    coveredReferenceIndices:perReference.filter(r=>r.coverage!==null&&r.coverage+1e-9>=threshold).map(r=>r.reference),
    missedReferenceIndices:perReference.filter(r=>r.coverage===null||r.coverage+1e-9<threshold).map(r=>r.reference)};
}

export function negativeRegionMetrics(predictions:BenchmarkPolygon[],references:BenchmarkPolygon[],threshold=.5) {
  if(!(threshold>0&&threshold<=1))throw Error('Negative-region IoU threshold must be between zero and one.');
  const matches:{prediction:number;reference:number;iou:number;kind?:string}[]=[];
  predictions.forEach((p,prediction)=>{
    if(!polygonValid(p.points))return;
    references.forEach((r,reference)=>{
      if(r.certainty==='uncertain'||!polygonValid(r.points)||!boxesOverlap(box(p.points),box(r.points)))return;
      const intersection=unionOverlapArea([p.points],[r.points]),iou=intersection/(Math.abs(signedArea(p.points))+Math.abs(signedArea(r.points))-intersection);
      if(iou>=threshold)matches.push({prediction,reference,iou,kind:r.kind});
    });
  });
  return {threshold,matches,predictionIndices:[...new Set(matches.map(m=>m.prediction))],descriptionTablePredictionIndices:[...new Set(matches.filter(m=>m.kind==='room-description-table').map(m=>m.prediction))]};
}

/** Reference scope is deliberately narrower for major walls and recognizable furniture than for rooms. */
export function evaluateScopedDetection(prediction:BenchmarkGeometry,reference:BenchmarkReference,settings:ScopedBenchmarkSettings) {
  const fullWall=wallMetrics(prediction.walls,reference.walls,settings);
  const deskIndices=reference.furniture.map((r,i)=>({r,i})).filter(({r})=>['desk','desk-group','table','table-group','meeting-table'].includes(r.kind??'')).map(({i})=>i);
  const chairIndices=reference.furniture.map((r,i)=>({r,i})).filter(({r})=>r.kind==='chair').map(({i})=>i);
  const desk=polygonUnionCoverage(prediction.furniture,deskIndices.map(i=>reference.furniture[i]),{metresPerPixel:settings.metresPerPixel,coverageThreshold:settings.deskCoverageThreshold});
  const chair=polygonMetrics(prediction.furniture,chairIndices.map(i=>reference.furniture[i]),settings.polygonIouThreshold);
  const scored=new Set([...desk.contributingPredictionIndices,...chair.matches.map(m=>m.prediction)]);
  const negatives=reference.negativeRegions??[];
  return {
    rooms:polygonMetrics(prediction.rooms,reference.rooms,settings.polygonIouThreshold),
    walls:{scope:'major-boundaries-only',referenceLengthM:fullWall.referenceLengthM,matchedReferenceLengthM:fullWall.matchedReferenceLengthM,matchedPredictionLengthM:fullWall.matchedPredictionLengthM,predictionLengthM:fullWall.predictionLengthM,uncertainReferenceLengthM:fullWall.uncertainReferenceLengthM,recall:fullWall.recall,predictionCoverage:fullWall.predictionCoverage,referenceCoverage:fullWall.referenceCoverage,mostlyMissedReferenceIndices:fullWall.mostlyMissedReferenceIndices,unscoredPredictionIndices:fullWall.mostlyUnsupportedPredictionIndices},
    furniture:{scope:'desk-groups-and-chairs-only',deskGroups:{...desk,perReference:desk.perReference.map(r=>({...r,reference:deskIndices[r.reference]})),coveredReferenceIndices:desk.coveredReferenceIndices.map(i=>deskIndices[i]),missedReferenceIndices:desk.missedReferenceIndices.map(i=>deskIndices[i])},
      chairs:{referenceCount:chair.referenceCount,uncertainReferenceCount:chair.uncertainReferenceCount,matches:chair.matches.map(m=>({...m,reference:chairIndices[m.reference]})),missedReferenceIndices:chair.missedReferenceIndices.map(i=>chairIndices[i]),recall:chair.recall,meanMatchedIou:chair.meanMatchedIou},
      unscoredPredictionIndices:prediction.furniture.map((_,i)=>i).filter(i=>!scored.has(i))},
    negativeRegions:{rooms:negativeRegionMetrics(prediction.rooms,negatives,settings.negativeIouThreshold),furniture:negativeRegionMetrics(prediction.furniture,negatives,settings.negativeIouThreshold)},
    settings:{metresPerPixel:settings.metresPerPixel,polygonIouThreshold:settings.polygonIouThreshold??.5,wallToleranceM:settings.wallToleranceM??.15,wallSampleSpacingM:settings.wallSampleSpacingM??.1,wallAngleToleranceDeg:settings.wallAngleToleranceDeg??10,deskCoverageThreshold:settings.deskCoverageThreshold??.8,negativeIouThreshold:settings.negativeIouThreshold??.5}
  };
}
