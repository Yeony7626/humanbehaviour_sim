import { describe, expect, it } from 'vitest';
import { reviewFurniture } from '../src/import/pdf/reviewFurniture';
import type { Point } from '../src/import/pdf/pdfDraft';
const box = (x:number,y:number,w:number,h:number):Point[] => [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const rooms = [{ points: box(0,0,500,500) }];
const options = { metresPerPixel:.02, analysisPixelSize:.5 };
describe('furniture review against independent structure', () => {
  it('withholds a thin L-shaped wall stroke with structural support', () => {
    const item={id:'wall-stroke',points:[[-1,50],[1.5,50],[1.5,298.5],[200,298.5],[200,300],[-1,300]] as Point[]};
    const result=reviewFurniture([item],rooms,[{a:[0,50],b:[0,300]},{a:[0,300],b:[200,300]}],options);
    expect(result.items).toEqual([]); expect(result.withheld).toEqual([item]);
    expect(result.notes.join(' ')).toMatch(/withheld/);
  });
  it('retains a substantial desk touching a wall and a thin object without structural support', () => {
    const desk={points:box(0,40,50,70)},thin={points:box(200,100,2,100)};
    const result=reviewFurniture([desk,thin],rooms,[{a:[0,0],b:[0,500]}],options);
    expect(result.items).toEqual([desk,thin]); expect(result.withheld).toEqual([]);
  });
  it('retains a fully contained thin L-shaped screen next to two walls', () => {
    const screen={points:[[5,5],[7,5],[7,103],[105,103],[105,105],[5,105]] as Point[]};
    const result=reviewFurniture([screen],rooms,[{a:[0,0],b:[0,110]},{a:[0,110],b:[110,110]}],options);
    expect(result.items).toEqual([screen]); expect(result.withheld).toEqual([]);
  });
  it('registers a sub-pixel overshoot, preserves identity, and reports it', () => {
    const item={id:'cabinet',name:'Cabinet',points:box(-.2,40,30,50)};
    const result=reviewFurniture([item],rooms,[],options);
    expect(result.items[0]).toMatchObject({id:'cabinet',name:'Cabinet'});
    expect(Math.min(...result.items[0].points.map(p=>p[0]))).toBe(0);
    expect(result.adjusted).toHaveLength(1); expect(result.notes.join(' ')).toMatch(/one analysis pixel/);
  });
  it('registers a thin screen before considering structural withholding', () => {
    const screen={points:[[-.05,20],[1.95,20],[1.95,98],[100,98],[100,100],[-.05,100]] as Point[]};
    const result=reviewFurniture([screen],[{points:box(0,0,500,100)}],[{a:[0,0],b:[0,100]},{a:[0,100],b:[500,100]}],options);
    expect(result.adjusted).toHaveLength(1); expect(result.withheld).toEqual([]);
  });
  it('keeps larger crossing objects unchanged for user correction', () => {
    const item={points:box(-2,40,30,50)};
    expect(reviewFurniture([item],rooms,[],options)).toMatchObject({items:[item],adjusted:[],withheld:[]});
  });
  it('does not move an object when registration would discard over two percent of its area', () => {
    const item={points:box(-.2,40,.8,50)};
    expect(reviewFurniture([item],rooms,[],options).adjusted).toEqual([]);
  });
  it('does not close a concave-room notch by checking only vertices', () => {
    const notched={points:[[0,0],[500,0],[500,500],[300,500],[300,200],[200,200],[200,500],[0,500]] as Point[]};
    const item={points:box(100,300,300,50)};
    expect(reviewFurniture([item],[notched],[],options).adjusted).toEqual([]);
  });
});
