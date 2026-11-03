import { describe, expect, it } from 'vitest';
import { reviewDetection } from '../src/import/pdf/reviewDetection';
import type { Point } from '../src/import/pdf/pdfDraft';
const rect = (x: number, y: number, w: number, h: number): Point[] => [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
describe('room evidence after furniture separation', () => {
  it('withholds a desk-shaped enclosure while retaining a room containing that desk', () => {
    const desk = { points: rect(30,30,30,15) };
    const result = reviewDetection([{...desk,areaM2:4.5,name:'Office'},{points:rect(0,0,100,80),areaM2:80,name:'Office'}], [desk], [], .1, true);
    expect(result.rooms).toHaveLength(1); expect(result.rooms[0].areaM2).toBe(80); expect(result.withheld).toBe(1);
  });
  it('rejects a false room that follows a workstation recess even with a genuine room label', () => {
    const desk = {points:rect(50,0,40,30)};
    const room = {points:[[0,0],[50,0],[50,30],[90,30],[90,0],[100,0],[100,80],[0,80]] as Point[],areaM2:68,name:'Pool Office'};
    expect(reviewDetection([room],[desk],[],.1,true).rooms).toEqual([]);
  });
  it('does not promote title blocks containing room-related drawing titles', () => {
    const room={points:rect(0,0,100,100),areaM2:100,name:'Office'};
    const text=['CLIENT','PROJECT','OFFICE FLOOR PLAN'].map((text,i)=>({text,x:10,y:10+i*20,width:50,height:10,source:'pdf' as const}));
    expect(reviewDetection([room],[],text,.1,false).rooms).toEqual([]);
  });
  it('requires named evidence on a furnished layered drawing while retaining simple unlayered sketches', () => {
    const room={points:rect(0,0,100,100),areaM2:100}, desk={points:rect(20,20,20,10)};
    expect(reviewDetection([room],[desk],[],.1,true).rooms).toEqual([]);
    expect(reviewDetection([room],[],[],.1,false).rooms).toHaveLength(1);
  });
});
