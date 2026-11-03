import { describe, expect, it } from 'vitest';
import { decodeDrawPath, extractVectorPaths } from '../src/import/pdf/pdfVector';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
const ops={save:1,restore:2,transform:3,setFillRGBColor:4,setLineWidth:5,constructPath:6,fill:7,stroke:8,fillStroke:9,beginMarkedContentProps:10,endMarkedContent:11,paintFormXObjectBegin:12,paintFormXObjectEnd:13};
const rectangle=[0,0,0,1,10,0,1,10,2,1,0,2,4];
const view={transform:[2,0,0,-2,10,80],width:100,height:100};

/** Parse actual PDF bytes through the installed PDF.js, including its optimized operator order. */
async function fromPdf(content:string,resources='',extra:string[]=[]) {
  const stream=(body:string,entries='')=>`<< /Length ${Buffer.byteLength(body)} ${entries} >>\nstream\n${body}\nendstream`;
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << ${resources} >> /Contents 4 0 R >>`,stream(content),...extra];
  let pdf='%PDF-1.7\n';const offsets=[0];
  objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${object}\nendobj\n`;});
  const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const task=getDocument({data:new Uint8Array(Buffer.from(pdf))}),doc=await task.promise;
  try { const page=await doc.getPage(1),list=await page.getOperatorList();return extractVectorPaths(list,OPS,page.getViewport({scale:1}),[]); }
  finally { await task.destroy(); }
}
describe('original PDF vector paths',()=>{
  it('keeps holes in one compound paint and transforms to preview coordinates',()=>{
    const r=extractVectorPaths({fnArray:[4,6],argsArray:[['#ffffff'],[7,[new Float32Array([...rectangle,...rectangle])]]]},ops,view,[]);
    expect(r.paths).toHaveLength(1);expect(r.paths[0].subpaths).toHaveLength(2);
    expect(r.paths[0].subpaths[0]).toEqual({points:[[10,80],[30,80],[30,76],[10,76]],closed:true});
    expect(r.paths[0].fillColor).toEqual([1,1,1]);
  });
  it('restores transformations and paint state across nested forms',()=>{
    const r=extractVectorPaths({fnArray:[12,5,6,13,6],argsArray:[[[1,0,0,1,3,4],null],[3],[8,[rectangle]],[],[8,[rectangle]]]},ops,view,[]);
    expect(r.paths.map(p=>p.subpaths[0].points[0])).toEqual([[16,72],[10,80]]);
    expect(r.paths.map(p=>p.strokeWidth)).toEqual([6,2]);
  });
  it('preserves original layer names and excludes invisible content',()=>{
    const r=extractVectorPaths({fnArray:[10,6,11,10,6],argsArray:[['OC',{id:'a'}],[7,[rectangle]],[],['OC',{id:'b'}],[7,[rectangle]]]},ops,view,[['a',{name:'Partition',visible:true}],['b',{name:'Furniture',visible:false}]]);
    expect(r.paths).toHaveLength(1);expect(r.paths[0].layer).toBe('Partition');
  });
  it('flattens curves, preserves the exact endpoint, and fails on unknown draw operations',()=>{
    const p=decodeDrawPath([0,0,0,2,0,5,5,10,10,10],[1,0,0,1,0,0]);
    expect(p[0].points.length).toBeGreaterThan(8);expect(p[0].points.at(-1)).toEqual([10,10]);
    expect(()=>decodeDrawPath([0,0,0,99],[1,0,0,1,0,0])).toThrow();
  });
  it('reports uninspectable path objects instead of fabricating a bounding box',()=>{
    const r=extractVectorPaths({fnArray:[6],argsArray:[[7,[{}],[1,2,30,40]]]},ops,view,[]);
    expect(r.paths).toHaveLength(0);expect(r.notes.join(' ')).toMatch(/unsupported/);
  });
  it('resets closePath current point before a following curve without adding a false connecting edge',()=>{
    const result=decodeDrawPath([0,10,10,1,30,10,1,30,30,4,2,10,20,20,20,20,30],[1,0,0,1,0,0]);
    expect(result).toHaveLength(2);expect(result[0].closed).toBe(true);
    expect(result[1].points[0]).toEqual([10,10]);expect(result[1].points[1][0]).toBeLessThan(11);
    expect(result[1].points.at(-1)).toEqual([20,30]);expect(result[1].closed).toBe(false);
  });
  it('applies deferred rectangular clips and restores them after Q using real PDF.js operators',async()=>{
    const r=await fromPdf('q 10 10 20 20 re W n 15 15 2 2 re f 50 50 2 2 re f Q 50 50 2 2 re f');
    expect(r.paths).toHaveLength(2);expect(r.paths.map(p=>p.subpaths[0].points[0][0])).toEqual([15,50]);
  });
  it('intersects nested rectangular clips and omits partly clipped geometry with a review note',async()=>{
    const r=await fromPdf('10 10 30 30 re W n 20 0 30 30 re W n 25 15 2 2 re f 15 15 2 2 re f 25 35 2 2 re f 19 15 4 4 re f');
    expect(r.paths).toHaveLength(1);expect(r.paths[0].subpaths[0].points[0][0]).toBe(25);expect(r.notes.join(' ')).toMatch(/clipped.*omitted/i);
  });
  it('honours transformed Form BBox and restores the outer clip',async()=>{
    const body='5 5 2 2 re f 40 40 2 2 re f 19 5 4 4 re f';
    const form=`<< /Type /XObject /Subtype /Form /BBox [0 0 20 20] /Matrix [1 0 0 1 40 20] /Resources << >> /Length ${body.length} >>\nstream\n${body}\nendstream`;
    const r=await fromPdf('/F Do 80 60 2 2 re f','/XObject << /F 5 0 R >>',[form]);
    expect(r.paths).toHaveLength(2);expect(r.paths.map(p=>p.subpaths[0].points[0][0])).toEqual([45,80]);expect(r.notes.join(' ')).toMatch(/clipped.*omitted/i);
  });
  it('preserves inside paths under an arbitrary clip but excludes outside and crossing paths',async()=>{
    const r=await fromPdf('10 10 m 90 10 l 10 90 l h W n 20 20 4 4 re f 75 75 4 4 re f 45 45 20 20 re f');
    expect(r.paths).toHaveLength(1);expect(r.paths[0].subpaths[0].points[0][0]).toBe(20);expect(r.notes.join(' ')).toMatch(/clipped.*omitted/i);
  });
  it('uses even-odd clip holes and preserves compound paints without bounding-box substitution',async()=>{
    const r=await fromPdf('0 0 80 80 re 20 20 40 40 re W* n 5 5 5 5 re f 30 30 5 5 re f 10 10 60 60 re f 5 65 10 10 re 7 67 4 4 re f*');
    expect(r.paths).toHaveLength(2);expect(r.paths[1].subpaths).toHaveLength(2);expect(r.paths[1].fillRule).toBe('evenodd');
  });
  it('keeps transparent colours separate from graphics alpha when an opaque colour follows',()=>{
    const r=extractVectorPaths({fnArray:[OPS.setFillTransparent,OPS.constructPath,OPS.setFillRGBColor,OPS.constructPath,OPS.setStrokeTransparent,OPS.constructPath,OPS.setStrokeRGBColor,OPS.constructPath],argsArray:[[],[OPS.fill,[rectangle]],['#000000'],[OPS.fill,[rectangle]],[],[OPS.stroke,[rectangle]],['#000000'],[OPS.stroke,[rectangle]]]},OPS,view,[]);
    expect(r.paths.map(p=>p.paint)).toEqual(['fill','stroke']);
  });
  it('does not reset CA/ca when an opaque RGB colour replaces a transparent colour',()=>{
    const r=extractVectorPaths({fnArray:[OPS.setGState,OPS.setFillTransparent,OPS.setFillRGBColor,OPS.setStrokeTransparent,OPS.setStrokeRGBColor,OPS.constructPath],argsArray:[[[['ca',0],['CA',0]]],[],['#000000'],[],['#000000'],[OPS.fillStroke,[rectangle]]]},OPS,view,[]);
    expect(r.paths).toEqual([]);
  });
  it('honours PDF.js transparent-colour recovery followed by valid RGB paint',async()=>{
    // A named colour without a pattern colour space becomes setFill/StrokeTransparent in PDF.js 6.
    const r=await fromPdf('/Missing scn 10 10 2 2 re f 0 0 0 rg 20 20 2 2 re f /Missing SCN 40 40 2 2 re S 0 0 0 RG 50 50 2 2 re S');
    expect(r.paths.map(p=>p.subpaths[0].points[0][0])).toEqual([20,50]);
  });
  it('omits geometry behind an uninspectable clip until its graphics state is restored',()=>{
    const r=extractVectorPaths({fnArray:[OPS.save,OPS.clip,OPS.constructPath,OPS.constructPath,OPS.restore,OPS.constructPath],argsArray:[[],[],[OPS.endPath,[{}]],[OPS.fill,[rectangle]],[],[OPS.fill,[rectangle]]]},OPS,view,[]);
    expect(r.paths).toHaveLength(1);expect(r.notes.join(' ')).toMatch(/clipping paths could not be inspected/);
  });
  it('does not preserve a segment whose endpoints are inside but which crosses a concave clip notch',async()=>{
    const r=await fromPdf('10 10 m 90 10 l 90 90 l 60 90 l 60 40 l 40 40 l 40 90 l 10 90 l h W n 20 70 m 80 70 l S 20 20 m 80 20 l S');
    expect(r.paths).toHaveLength(1);expect(r.paths[0].subpaths[0].points).toEqual([[20,80],[80,80]]);expect(r.notes.join(' ')).toMatch(/clipped.*omitted/i);
  });
  it('records an exact rectangular clip and restores inherited clip metadata',async()=>{
    const r=await fromPdf('q 10 10 20 20 re W n 15 15 2 2 re f Q 50 50 2 2 re f');
    expect(r.paths[0].clipRect).toEqual({x:10,y:70,width:20,height:20});
    expect(r.paths[1].clipRect).toEqual({x:0,y:0,width:100,height:100});
  });
  it('does not misrepresent an arbitrary clipping region as its rectangular bounds',async()=>{
    const r=await fromPdf('10 10 m 90 10 l 10 90 l h W n 20 20 4 4 re f');
    expect(r.paths).toHaveLength(1);expect(r.paths[0].clipRect).toBeUndefined();
  });
  it('safely clips a single hatch-like stroke to the actual rectangle and preserves that rectangle',async()=>{
    const r=await fromPdf('0 0 20 20 re W n -10 0 m 30 20 l S');
    expect(r.paths).toHaveLength(1);expect(r.paths[0].subpaths[0].points).toEqual([[0,95],[20,85]]);
    expect(r.paths[0].clipRect).toEqual({x:0,y:80,width:20,height:20});
  });
  it('does not retain an outside diagonal just because its bounding box overlaps the rectangular clip',async()=>{
    const r=await fromPdf('0 0 20 20 re W n -10 15 m 15 40 l S');
    expect(r.paths).toEqual([]);
  });
});
