import { distPointSeg, pointInPolygon, polygonEdges } from '@behavior-sim/sim-core';
import type { Point } from './pdfDraft';
const EPS=1e-8;
const cross=(a:Point,b:Point)=>a[0]*b[1]-a[1]*b[0];
const minus=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]];

/** Test containment directly, without subtracting two independently triangulated areas. */
export function containsPolygon(outer:Point[],inner:Point[]):boolean {
  if(outer.length<3||inner.length<3)return false;
  const boundary=polygonEdges(outer);
  const contains=(p:Point)=>pointInPolygon(p,outer)||boundary.some(e=>distPointSeg(p,e)<=EPS);
  if(!inner.every(contains))return false;
  for(const [a,b] of polygonEdges(inner)){
    const direction=minus(b,a),length2=direction[0]**2+direction[1]**2;if(length2<EPS*EPS)continue;
    const cuts=[0,1];
    for(const [c,d] of boundary){const other=minus(d,c),offset=minus(c,a),den=cross(direction,other);
      if(Math.abs(den)>EPS){const t=cross(offset,other)/den,u=cross(offset,direction)/den;if(t>0&&t<1&&u>=-EPS&&u<=1+EPS)cuts.push(t);}
      else if(Math.abs(cross(offset,direction))<=EPS){
        for(const p of [c,d]){const t=((p[0]-a[0])*direction[0]+(p[1]-a[1])*direction[1])/length2;if(t>0&&t<1)cuts.push(t);}
      }
    }
    cuts.sort((x,y)=>x-y);
    for(let i=1;i<cuts.length;i++){if(cuts[i]-cuts[i-1]<=EPS)continue;const t=(cuts[i]+cuts[i-1])/2;
      if(!contains([a[0]+direction[0]*t,a[1]+direction[1]*t]))return false;
    }
  }
  return true;
}
