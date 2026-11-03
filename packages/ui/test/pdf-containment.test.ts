import {describe,it,expect} from 'vitest';
import {containsPolygon} from '../src/import/pdf/containsPolygon';
import type {Point} from '../src/import/pdf/pdfDraft';
const square:Point[]=[[0,0],[10,0],[10,10],[0,10]];
describe('furniture containment without area-subtraction error',()=>{
 it('accepts concave footprints, collinear vertices and boundary contact',()=>{
   expect(containsPolygon(square,[[0,1],[5,1],[5,3],[3,3],[3,4],[3,5],[1,5],[1,2],[0,2]])).toBe(true);
   expect(containsPolygon(square,square)).toBe(true);
 });
 it('rejects a real spill even when most of the footprint is inside',()=>{
   expect(containsPolygon(square,[[9,2],[10.001,2],[10.001,5],[9,5]])).toBe(false);
 });
 it('rejects an edge escaping through a concave room even if all its vertices are inside',()=>{
   const room:Point[]=[[0,0],[10,0],[10,10],[6,10],[6,4],[4,4],[4,10],[0,10]];
   expect(containsPolygon(room,[[2,2],[8,2],[8,8],[2,8]])).toBe(false);
 });
 it('checks every boundary intersection, including a brief excursion missed by the edge midpoint',()=>{
   const room:Point[]=[[0,0],[10,0],[10,10],[8,10],[8,5],[7,5],[7,10],[0,10]];
   expect(containsPolygon(room,[[1,6],[9,6],[9,7],[1,7]])).toBe(false);
 });
});
