import { describe, expect, it } from 'vitest';
import { polygonMetrics, wallMetrics, evaluateDetection, polygonUnionCoverage, negativeRegionMetrics, evaluateScopedDetection, type BenchmarkPolygon } from '../src/import/pdf/benchmarkMetrics';
import type { Point } from '../src/import/pdf/pdfDraft';
const rect=(x:number,y:number,w:number,h:number):BenchmarkPolygon=>({points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]});
const wall=(x:number,y:number,xx:number,yy:number)=>({a:[x,y] as Point,b:[xx,yy] as Point});
describe('complete-plan detection benchmark metrics',()=>{
  it('counts duplicate predictions once and measures both missing and spurious rooms',()=>{
    const result=polygonMetrics([rect(0,0,10,10),rect(0,0,10,10),rect(60,0,10,10)],[rect(0,0,10,10),rect(30,0,10,10)]);
    expect(result.matches).toHaveLength(1);expect(result.precision).toBeCloseTo(1/3);expect(result.recall).toBe(.5);expect(result.extraPredictionIndices).toHaveLength(2);expect(result.missedReferenceIndices).toEqual([1]);
  });
  it('finds a maximum one-to-one assignment instead of losing matches to a greedy first choice',()=>{
    const result=polygonMetrics([rect(2,0,10,10),rect(0,0,8,10)],[rect(0,0,10,10),rect(6,0,10,10)],.4);
    expect(result.matches).toHaveLength(2);expect(result.recall).toBe(1);
  });
  it('keeps a concave footprint distinct from its filled bounding box',()=>{
    const l={points:[[0,0],[10,0],[10,2],[2,2],[2,10],[0,10]] as Point[]};
    expect(polygonMetrics([rect(0,0,10,10)],[l]).matches).toEqual([]);
    expect(polygonMetrics([l],[l]).meanMatchedIou).toBeCloseTo(1);
  });
  it('excludes uncertain reference objects without rewarding their predictions',()=>{
    const result=polygonMetrics([rect(0,0,10,10),rect(30,0,10,10)],[rect(0,0,10,10),{...rect(30,0,10,10),certainty:'uncertain'}]);
    expect(result.referenceCount).toBe(1);expect(result.ignoredPredictionIndices).toEqual([1]);expect(result.precision).toBe(1);
  });
  it('does not hide a duplicate clear-object prediction behind an overlapping uncertain reference',()=>{
    const result=polygonMetrics([rect(0,0,10,10),rect(0,0,10,10)],[rect(0,0,10,10),{...rect(1,0,10,10),certainty:'uncertain'}]);
    expect(result.matches).toHaveLength(1);expect(result.precision).toBe(.5);expect(result.ignoredPredictionIndices).toEqual([]);
  });
  it('does not reward a merged room twice',()=>{
    const result=polygonMetrics([rect(0,0,20,10)],[rect(0,0,10,10),rect(10,0,10,10)]);
    expect(result.matches).toHaveLength(1);expect(result.recall).toBe(.5);
  });
  it('reports undefined rates for empty denominators, not fabricated perfect recognition',()=>{
    expect(polygonMetrics([],[])).toMatchObject({precision:null,recall:null,meanMatchedIou:null});
    expect(polygonMetrics([],[rect(0,0,10,10)])).toMatchObject({precision:null,recall:0});
  });
  it('counts an invalid predicted polygon as extra without crashing overlap geometry',()=>{
    expect(polygonMetrics([{points:[[0,0],[10,10],[0,10],[10,0]]}],[rect(0,0,10,10)]).extraPredictionIndices).toEqual([0]);
  });
  it('scores wall lengths independently of prediction segmentation',()=>{
    const a=wallMetrics([wall(0,0,10,0)],[wall(0,0,10,0)],{metresPerPixel:1});
    const b=wallMetrics([wall(0,0,3,0),wall(3,0,10,0)],[wall(0,0,10,0)],{metresPerPixel:1});
    expect(a.precision).toBe(1);expect(b.precision).toBe(1);expect(b.recall).toBe(1);expect(b.referenceLengthM).toBe(10);
  });
  it('does not mistake a perpendicular crossing for a supported wall',()=>{
    const result=wallMetrics([wall(5,-5,5,5)],[wall(0,0,10,0)],{metresPerPixel:1});
    expect(result.precision).toBe(0);expect(result.recall).toBe(0);
  });
  it('applies wall tolerance in calibrated metres rather than drawing pixels',()=>{
    const near=wallMetrics([wall(0,1,100,1)],[wall(0,0,100,0)],{metresPerPixel:.1});
    const far=wallMetrics([wall(0,2,100,2)],[wall(0,0,100,0)],{metresPerPixel:.1});
    expect(near.precision).toBe(1);expect(near.predictionCoverage[0].meanDistanceM).toBeCloseTo(.1);
    expect(far.precision).toBe(0);expect(far.recall).toBe(0);
  });
  it('omits uncertain wall portions from the precision denominator',()=>{
    const result=wallMetrics([wall(0,0,20,0)],[wall(0,0,10,0),{...wall(10,0,20,0),certainty:'uncertain'}],{metresPerPixel:1,wallToleranceM:.01});
    expect(result.precision).toBe(1);expect(result.recall).toBe(1);expect(result.evaluatedPredictionLengthM).toBeCloseTo(10);
  });
  it('validates calibration and returns the published benchmark settings',()=>{
    const empty={rooms:[],furniture:[],walls:[]};
    expect(()=>evaluateDetection(empty,empty,{metresPerPixel:NaN})).toThrow();
    expect(evaluateDetection(empty,empty,{metresPerPixel:.02}).settings).toMatchObject({polygonIouThreshold:.5,wallToleranceM:.15,wallSampleSpacingM:.1});
  });
});

describe('reference-scoped detection evidence',()=>{
  it('allows separate desk footprints to cover a workstation group',()=>{
    const m=polygonUnionCoverage([rect(0,0,5,10),rect(5,0,5,10)],[rect(0,0,10,10)],{metresPerPixel:.1});
    expect(m.coverage).toBe(1);expect(m.coveredReferenceIndices).toEqual([0]);expect(m.referenceAreaM2).toBeCloseTo(1);
  });
  it('does not double-count duplicated or overlapping predicted desk area',()=>{
    const m=polygonUnionCoverage([rect(0,0,4,10),rect(0,0,4,10)],[rect(0,0,10,10)],{metresPerPixel:1});
    expect(m.coverage).toBeCloseTo(.4);expect(m.coveredReferenceIndices).toEqual([]);
  });
  it('integrates a diagonal union at its edge crossings, not only at original vertices',()=>{
    const a={points:[[0,0],[10,0],[0,10]] as Point[]},b={points:[[0,0],[10,0],[10,10]] as Point[]};
    const m=polygonUnionCoverage([a,b],[rect(0,0,10,10)],{metresPerPixel:1});
    expect(m.coveredAreaM2).toBeCloseTo(75);expect(m.coverage).toBeCloseTo(.75);
  });
  it('counts overlapping reference areas once in aggregate coverage',()=>{
    const m=polygonUnionCoverage([rect(0,0,5,10)],[rect(0,0,10,10),rect(5,0,10,10)],{metresPerPixel:1});
    expect(m.referenceAreaM2).toBe(150);expect(m.coverage).toBeCloseTo(1/3);
  });
  it('preserves concave missing regions and handles an empty prediction set',()=>{
    const l={points:[[0,0],[10,0],[10,2],[2,2],[2,10],[0,10]] as Point[]};
    expect(polygonUnionCoverage([l],[rect(0,0,10,10)],{metresPerPixel:1}).coverage).toBeCloseTo(.36);
    expect(polygonUnionCoverage([],[l],{metresPerPixel:1}).coverage).toBe(0);
    expect(polygonUnionCoverage([],[],{metresPerPixel:1}).coverage).toBeNull();
  });
  it('flags description-table lookalikes without flagging a legitimate room containing the table',()=>{
    const m=negativeRegionMetrics([rect(0,0,10,10),rect(2,2,2,2),rect(2,2,2,2)],[{...rect(2,2,2,2),kind:'room-description-table'}]);
    expect(m.predictionIndices).toEqual([1,2]);expect(m.descriptionTablePredictionIndices).toEqual([1,2]);
  });
  it('keeps unannotated walls and furniture unscored while matching chairs one-to-one',()=>{
    const m=evaluateScopedDetection({rooms:[],walls:[wall(0,0,10,0),wall(0,20,10,20)],furniture:[rect(0,0,5,10),rect(5,0,5,10),rect(20,0,2,2),rect(30,0,2,2)]},{rooms:[],walls:[wall(0,0,10,0)],furniture:[{...rect(20,0,2,2),kind:'chair'},{...rect(0,0,10,10),kind:'desk-group'}]},{metresPerPixel:1});
    expect(m.walls).not.toHaveProperty('precision');expect(m.walls.recall).toBe(1);expect(m.walls.unscoredPredictionIndices).toEqual([1]);
    expect(m.furniture.deskGroups.coveredReferenceIndices).toEqual([1]);expect(m.furniture.chairs.matches[0].reference).toBe(0);expect(m.furniture.unscoredPredictionIndices).toEqual([3]);
    expect(m.furniture).not.toHaveProperty('precision');expect(m.furniture.chairs).not.toHaveProperty('precision');
  });
  it('includes meeting-table references in table coverage while leaving cabinets unscored',()=>{
    const m=evaluateScopedDetection({rooms:[],walls:[],furniture:[rect(0,0,5,10),rect(5,0,5,10),rect(20,0,2,2)]},{rooms:[],walls:[],furniture:[{...rect(20,0,2,2),kind:'cabinet'},{...rect(0,0,10,10),kind:'meeting-table'}]},{metresPerPixel:1});
    expect(m.furniture.deskGroups.referenceCount).toBe(1);expect(m.furniture.deskGroups.coverage).toBe(1);expect(m.furniture.deskGroups.coveredReferenceIndices).toEqual([1]);expect(m.furniture.unscoredPredictionIndices).toEqual([2]);
  });
});


describe('concave footprint intersection regressions',()=>{
  // Original PDF page 4, extracted Objects 27 and 34. Geometry only; the former ear-clipping
  // overlap calculation counted a discarded negative triangle as additional chair area.
  const chairs:Point[][]=[[[508.19444444444446,771.0416666666666],[509.5833333333333,771.3888888888889],[511.31944444444446,774.5138888888889],[513.4027777777778,773.8194444444445],[525.9027777777778,774.5138888888889],[527.9861111111111,771.0416666666666],[531.1111111111111,772.4305555555555],[528.3333333333333,776.5972222222222],[531.4583333333333,777.2916666666666],[532.8472222222222,778.6805555555555],[532.8472222222222,789.4444444444445],[531.8055555555555,790.4861111111111],[537.0138888888889,791.1805555555555],[537.0138888888889,793.2638888888889],[536.3194444444445,794.6527777777777],[534.9305555555555,794.6527777777777],[530.0694444444445,792.2222222222222],[529.375,796.3888888888889],[526.25,798.4722222222222],[523.8194444444445,798.8194444444445],[519.6527777777778,799.5138888888889],[520.3472222222222,806.4583333333333],[517.2222222222222,806.4583333333333],[516.875,801.9444444444445],[517.9166666666666,801.5972222222222],[517.9166666666666,799.5138888888889],[512.3611111111111,798.8194444444445],[508.54166666666663,797.0833333333333],[507.5,795.3472222222222],[507.5,791.875],[505.41666666666663,792.5694444444445],[505.41666666666663,793.6111111111111],[500.90277777777777,794.6527777777777],[500.2083333333333,791.1805555555555],[505.41666666666663,790.4861111111111],[504.375,789.0972222222222],[504.375,779.0277777777777],[506.1111111111111,777.2916666666666],[508.88888888888886,776.9444444444445],[506.4583333333333,773.8194444444445],[506.4583333333333,772.4305555555555]],[[633.5416666666666,630.7638888888889],[634.9305555555555,630.7638888888889],[637.0138888888889,633.8888888888889],[650.5555555555555,633.5416666666666],[651.5972222222222,634.2361111111111],[653.6805555555555,630.7638888888889],[656.4583333333333,631.8055555555555],[656.1111111111111,633.8888888888889],[654.0277777777778,636.3194444444445],[657.1527777777778,637.0138888888889],[658.5416666666666,638.4027777777778],[658.5416666666666,648.8194444444445],[657.5,650.2083333333333],[662.0138888888889,650.5555555555555],[662.7083333333333,652.2916666666666],[662.0138888888889,654.0277777777778],[659.9305555555555,654.0277777777778],[655.4166666666666,651.5972222222222],[655.0694444444443,655.7638888888889],[649.8611111111111,658.5416666666666],[645.3472222222222,658.8888888888889],[646.0416666666666,665.8333333333333],[642.5694444444443,665.8333333333333],[643.2638888888889,658.8888888888889],[635.2777777777778,657.5],[632.8472222222222,654.7222222222222],[632.8472222222222,651.5972222222222],[631.1111111111111,651.9444444444445],[631.1111111111111,652.9861111111111],[629.7222222222222,653.6805555555555],[626.25,653.6805555555555],[625.9027777777778,650.9027777777778],[631.1111111111111,650.2083333333333],[630.0694444444443,648.8194444444445],[630.0694444444443,638.4027777777778],[631.1111111111111,637.0138888888889],[634.2361111111111,636.6666666666666],[632.1527777777778,633.5416666666666],[632.1527777777778,631.8055555555555]]];
  const enclosure:Point[]=[[544.1192016396076,248.91589235954154],[768.4268787995802,248.91589235954154],[768.4268787995802,811.1859817727527],[189.11328725860562,811.1859817727527],[189.11328725860562,595.0756951773319],[544.1192016396076,595.0756951773319]];
  const area=(points:Point[])=>Math.abs(points.reduce((s,p,i)=>{const q=points[(i+1)%points.length];return s+p[0]*q[1]-p[1]*q[0];},0))/2;
  it.each(chairs.map((points,index)=>({points,index})))('does not overcount chair $index when wholly inside a concave enclosure',({points})=>{
    const mpp=.02334501,toMetres=([x,y]:Point):Point=>[(x-170)*mpp,(840-y)*mpp];
    for(const [chair,room] of [[points,enclosure],[points.map(toMetres),enclosure.map(toMetres)]]){
      for(const [source,target] of [[chair,room],[room,chair]]){
        const result=negativeRegionMetrics([{points:source}],[{points:target}],.0001);
        expect(result.matches).toHaveLength(1);expect(result.matches[0].iou).toBeCloseTo(area(chair)/area(room),11);
        expect(polygonMetrics([{points:source}],[{points:target}],.0001).matches[0].iou).toBeCloseTo(area(chair)/area(room),11);
      }
      expect(negativeRegionMetrics([{points:chair}],[{points:chair}]).matches[0].iou).toBeCloseTo(1,11);
    }
  });
});
