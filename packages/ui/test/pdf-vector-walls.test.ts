import { describe, expect, it } from 'vitest';
import { detectVectorWalls } from '../src/import/pdf/vectorWalls';
import type { VectorPath } from '../src/import/pdf/pdfVector';
import type { Point } from '../src/import/pdf/pdfDraft';

const options = { metresPerPixel: .02 };
function path(points: Point[], extra: Partial<VectorPath> = {}): VectorPath {
  return { id: 'shape', subpaths: [{ points, closed: true }], paint: 'fill', strokeWidth: 1,
    strokeColor: [0, 0, 0], fillColor: [1, 1, 1], dash: [], ...extra };
}
const rect = (x: number, y: number, width: number, height: number): Point[] => [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
const columnStrokes=(points:Point[],layer='Column',prefix='edge')=>points.map((a,i)=>path([],{id:`${prefix}-${i}`,layer,paint:'stroke',subpaths:[{points:[a,points[(i+1)%points.length]],closed:false}]}));

describe('vector wall evidence', () => {
  it('retains unlayered dark jamb caps beside a wall but rejects isolated and white caps', () => {
    const wall=path(rect(0,0,5,60),{id:'wall',fillColor:[0,0,0]});
    const cap=path(rect(0,60,5,8),{id:'cap',fillColor:[0,0,0]});
    const found=detectVectorWalls([wall,cap],options);
    expect(found.jambs?.map(c=>c.sourceIds)).toEqual([['cap']]);
    expect(detectVectorWalls([cap],options).jambs).toEqual([]);
    expect(detectVectorWalls([wall,{...cap,fillColor:[1,1,1]}],options).jambs).toEqual([]);
  });
  it('keeps a short bevel-ended unlayered wall return only beside confirmed structure', () => {
    const wall=path(rect(0,0,100,5),{id:'wall',fillColor:[0,0,0]});
    const tip=path([[100,0],[100,20],[95,20],[95,5]],{id:'return',fillColor:[0,0,0]});
    expect(detectVectorWalls([wall,tip],options).walls.some(w=>w.sourceIds.includes('return'))).toBe(true);
    expect(detectVectorWalls([tip],options).walls).toEqual([]);
  });
  it('finds paired outline walls with explicit wall-layer support, but not floor cutout pairs', () => {
    const stroke=(x:number,layer:string,id:string):VectorPath=>path([],{id,layer,paint:'stroke',subpaths:[{closed:false,points:[[x,0],[x,150]]}]});
    const found=detectVectorWalls([stroke(0,'Wall','face-a'),stroke(7.5,'Structural - Bearing','face-b')],options);
    expect(found.walls).toHaveLength(1);expect(found.walls[0].thicknessM).toBeCloseTo(.15);expect(found.walls[0].evidence).toBe('outline');
    expect(detectVectorWalls([stroke(0,'Structural - Bearing','cut-a'),stroke(7.5,'Structural - Bearing','cut-b')],options).walls).toEqual([]);
    expect(detectVectorWalls([stroke(0,'Furniture','chair-a'),stroke(7.5,'Furniture','chair-b')],options).walls).toEqual([]);
  });
  it('finds horizontal and vertical walls from filled faces without relying on layer names', () => {
    const found = detectVectorWalls([path(rect(10, 20, 200, 10), { id: 'horizontal' }),
      path(rect(210, 20, 10, 150), { id: 'vertical', layer: 'Drafting' })], options);
    expect(found.walls).toHaveLength(2);
    expect(found.walls.map(w => w.thicknessM)).toEqual([.2, .2]);
    expect(found.walls[0].a[1]).toBe(25); expect(found.walls[0].b[1]).toBe(25);
    expect(found.walls[1].a[0]).toBe(215); expect(found.walls[1].b[0]).toBe(215);
  });

  it('preserves physical thickness and location when page resolution changes', () => {
    const points = rect(10, 20, 200, 10), before = detectVectorWalls([path(points)], options).walls[0];
    const after = detectVectorWalls([path(points.map(([x, y]) => [x * 3, y * 3]))], { metresPerPixel: options.metresPerPixel / 3 }).walls[0];
    expect(after.thicknessM).toBeCloseTo(before.thicknessM);
    expect(after.a.map(n => n / 3)).toEqual(before.a);
  });

  it('decomposes an L-shaped solid wall into its two actual strips', () => {
    const found = detectVectorWalls([path([[0, 0], [10, 0], [10, 90], [120, 90], [120, 100], [0, 100]])], options);
    expect(found.walls).toHaveLength(2);
    expect(found.walls.every(w => Math.abs(w.thicknessM - .2) < 1e-9)).toBe(true);
  });

  it('handles diagonal filled strips without forcing them onto an orthogonal grid', () => {
    const angle = Math.PI / 6, points = rect(0, 0, 200, 10).map(([x, y]): Point =>
      [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)]);
    const walls = detectVectorWalls([path(points)], options).walls;
    expect(walls).toHaveLength(1); expect(walls[0].thicknessM).toBeCloseTo(.2);
    expect(Math.hypot(walls[0].b[0] - walls[0].a[0], walls[0].b[1] - walls[0].a[1])).toBeCloseTo(200);
  });

  it('rejects room floor fills even on a layer named Structural Bearing', () => {
    const found = detectVectorWalls([path(rect(0, 0, 200, 180), { layer: 'Structural - Bearing' })], options);
    expect(found.walls).toEqual([]); expect(found.columns).toEqual([]);
  });

  it('does not turn furniture holes in a compound floor fill into room boundaries', () => {
    const found = detectVectorWalls([path([], { layer: 'Structural - Bearing', subpaths: [
      { points: rect(0, 0, 240, 180), closed: true }, { points: rect(60, 50, 60, 30), closed: true },
    ] })], options);
    expect(found.walls).toEqual([]); expect(found.notes.join(' ')).toContain('compound fills');
  });

  it('rejects desk strips, annotation rectangles and hatch lines', () => {
    const found = detectVectorWalls([
      path(rect(0, 0, 100, 8), { layer: 'Furniture' }),
      path(rect(0, 30, 100, 8), { layer: 'OBJECT' }),
      path(rect(0, 60, 100, 8), { layer: 'Legend' }),
      path(rect(0, 90, 100, 8), { layer: 'Structural - Bearing', paint: 'stroke' }),
      ...Array.from({ length: 10 }, (_, i) => path([[i * 5, 0], [i * 5 + 20, 20]], { paint: 'stroke', layer: 'hatch' })),
    ], options);
    expect(found.walls).toEqual([]);
  });

  it('keeps supported compact columns separate from walls and furniture', () => {
    const found = detectVectorWalls([
      path(rect(10, 10, 20, 20), { id: 'column', layer: 'hatch' }),
      path(rect(40, 10, 20, 20), { id: 'table', layer: 'Furniture' }),
    ], options);
    expect(found.walls).toEqual([]); expect(found.columns).toHaveLength(1);
    expect(found.columns[0].sourceIds).toEqual(['column']);
  });

  it('recovers a compact column drawn as four separately painted edges',()=>{
    const points=rect(10,20,20,10),found=detectVectorWalls(columnStrokes(points),options);
    expect(found.columns).toHaveLength(1);expect(found.columns[0].points).toEqual(points);expect(found.columns[0].sourceIds).toHaveLength(4);
    expect(found.walls).toEqual([]);
  });

  it('preserves rotated stroked column corners rather than inventing an axis-aligned box',()=>{
    const angle=Math.PI/6,points=rect(0,0,20,10).map(([x,y]):Point=>[100+x*Math.cos(angle)-y*Math.sin(angle),100+x*Math.sin(angle)+y*Math.cos(angle)]);
    const found=detectVectorWalls(columnStrokes(points,'Structural Columns'),options);
    expect(found.columns).toHaveLength(1);expect(found.columns[0].points).toEqual(points);
  });

  it('uses physical endpoint and size tolerances across PDF resolutions',()=>{
    const original=columnStrokes(rect(0,0,20,10));original[1].subpaths[0].points[0]=[20.1,0]; // 2 mm endpoint gap.
    const first=detectVectorWalls(original,options);
    const enlarged=original.map(p=>({...p,subpaths:p.subpaths.map(s=>({...s,points:s.points.map(([x,y]):Point=>[x*4,y*4])}))}));
    const second=detectVectorWalls(enlarged,{metresPerPixel:options.metresPerPixel/4});
    expect(first.columns).toHaveLength(1);expect(second.columns).toHaveLength(1);
    expect(second.columns[0].points.map(([x,y])=>[x/4,y/4])).toEqual(first.columns[0].points);
  });

  it('accepts closed column outlines and deduplicates overpainted edges',()=>{
    const points=rect(0,0,20,20),closed=path(points,{id:'closed',layer:'Column',paint:'stroke'});
    const found=detectVectorWalls([closed,...columnStrokes([...points].reverse(),'Column','overpaint')],options);
    expect(found.columns).toHaveLength(1);expect(found.columns[0].sourceIds).toHaveLength(5);
  });

  it('requires an explicit column layer and rejects hatch, furniture and description frames',()=>{
    const points=rect(0,0,20,20);
    const found=detectVectorWalls([...columnStrokes(points),...columnStrokes(rect(30,0,20,20),'hatch'),...columnStrokes(rect(60,0,20,20),'Furniture'),...columnStrokes(rect(90,0,20,20),'Column annotation'),...columnStrokes(rect(120,0,20,20),'Structural - Bearing'),
      ...Array.from({length:20},(_,i)=>path([],{id:`hatch-${i}`,layer:'hatch',paint:'stroke',subpaths:[{points:[[i,0],[i+10,20]],closed:false}]}))],options);
    expect(found.columns).toHaveLength(1);expect(found.columns[0].points).toEqual(points);expect(found.columns[0].sourceIds).toEqual(expect.arrayContaining(['edge-0','edge-1','edge-2','edge-3']));
  });

  it('rejects incomplete, nonrectangular, too-small, too-large and cropped column outlines',()=>{
    const incomplete=columnStrokes(rect(0,0,20,20)).slice(0,3);
    const skewed:Point[]=[[0,0],[20,0],[25,20],[0,20]];
    for(const paths of [incomplete,columnStrokes(skewed),columnStrokes(rect(0,0,5,20)),columnStrokes(rect(0,0,35,20))])expect(detectVectorWalls(paths,options).columns).toEqual([]);
    expect(detectVectorWalls(columnStrokes(rect(0,0,20,20)),{...options,crop:{x:0,y:0,width:15,height:30}}).columns).toEqual([]);
  });

  it('recovers a structural column frame with split edges and spurs only with independent clipped hatch support',()=>{
    const edge=(id:string,a:Point,b:Point,layer='Structural - Bearing')=>path([],{id,layer,paint:'stroke',subpaths:[{points:[a,b],closed:false}]});
    const frame=[edge('top',[-2,0],[20,0]),edge('right',[20,0],[20,20]),edge('bottom',[20,20],[0,20]),edge('left-a',[0,20],[0,10.1]),edge('left-b',[0,10],[0,0])];
    const hatch=[edge('h1',[2,2],[6,6],'hatch'),edge('h2',[2,7],[12,17],'hatch'),edge('h3',[10,2],[18,10],'hatch')];
    const found=detectVectorWalls([...frame,...hatch],options);
    expect(found.columns).toHaveLength(1);expect(found.columns[0].points).toEqual(rect(0,0,20,20));expect(found.columns[0].sourceIds).toContain('left-a');
    expect(detectVectorWalls(frame,options).columns).toEqual([]);
    expect(detectVectorWalls([...frame,...hatch.map(p=>({...p,subpaths:[{points:[[-10,-10],[30,30]] as Point[],closed:false}]}))],options).columns).toEqual([]);
    expect(detectVectorWalls([...frame.map(p=>({...p,layer:'Furniture'})),...hatch],options).columns).toEqual([]);
    const mixed=frame.map((p,i)=>({...p,layer:i===0?'WINDOW':i===1?'2D Drafting - General':p.layer}));
    expect(detectVectorWalls([...mixed,...hatch],options).columns).toHaveLength(1);
  });

  it('recovers physically short filled wall stubs on structural/drafting layers without interpreting furniture strips',()=>{
    const stub=rect(0,0,18,6);
    expect(detectVectorWalls([path(stub,{layer:'2D Drafting - General'})],options).walls).toHaveLength(1);
    expect(detectVectorWalls([path(stub,{layer:'Furniture'})],options).walls).toEqual([]);
    expect(detectVectorWalls([path(stub)],options).walls).toEqual([]);
  });

  it('retains a compact filled jamb beside a confirmed column but rejects furniture and isolated drafting symbols',()=>{
    const cap=path(rect(0,0,9,6),{id:'cap',layer:'Structural - Bearing'}),column=path(rect(9,0,20,20),{id:'column',layer:'Column'});
    const found=detectVectorWalls([cap,column],options);
    expect(found.jambs).toHaveLength(1);expect(found.jambs?.[0].points).toEqual(cap.subpaths[0].points);expect(found.jambs?.[0].sourceIds).toEqual(['cap']);
    expect(detectVectorWalls([{...cap,layer:'Furniture'},column],options).jambs??[]).toEqual([]);
    expect(detectVectorWalls([{...cap,layer:'2D Drafting - General'}],options).jambs??[]).toEqual([]);
  });

  it('uses an exact compact PDF clip as hatch evidence instead of fitting a bounding box to hatch endpoints',()=>{
    const clipRect={x:0,y:0,width:20,height:20};
    const hatch=[[[0,4],[16,20]],[[0,10],[10,20]],[[4,0],[20,16]]] as [Point,Point][];
    const paths=hatch.map((points,i)=>path([],{id:`clipped-${i}`,layer:'hatch',paint:'stroke',clipRect,subpaths:[{points,closed:false}]}));
    const found=detectVectorWalls(paths,options);
    expect(found.columns).toHaveLength(1);expect(found.columns[0].points).toEqual(rect(0,0,20,20));
    expect(detectVectorWalls(paths.map(p=>({...p,clipRect:undefined})),options).columns).toEqual([]);
    expect(detectVectorWalls(paths.map(p=>({...p,clipRect:{x:0,y:0,width:1000,height:1000}})),options).columns).toEqual([]);
    expect(detectVectorWalls(paths.map(p=>({...p,layer:'Furniture hatch'})),options).columns).toEqual([]);
    expect(detectVectorWalls([paths[0],{...paths[0],id:'duplicate-a'},{...paths[0],id:'duplicate-b'}],options).columns).toEqual([]);
  });

  it('uses paired glazing lines as boundaries while rejecting isolated lines on the same layer', () => {
    const line = (id: string, y: number, x = 10) => path([[x, y], [x + 120, y]], { id, layer: 'WINDOW', paint: 'stroke', subpaths: [{ points: [[x, y], [x + 120, y]], closed: false }] });
    const found = detectVectorWalls([line('glass-a', 10), line('glass-b', 15), line('glass-c', 20), line('isolated', 80)], options);
    expect(found.walls).toEqual([]); expect(found.windowBoundaries).toHaveLength(1);
    expect(found.windowBoundaries[0]).toEqual({ a: [10, 15], b: [130, 15], sourceIds: ['glass-a', 'glass-b', 'glass-c'] });
  });

  it('keeps door gaps open and does not connect independent wall fragments', () => {
    const walls = detectVectorWalls([path(rect(0, 0, 100, 8)), path(rect(150, 0, 100, 8), { id: 'second' })], options).walls;
    expect(walls).toHaveLength(2);
    expect(Math.max(walls[0].a[0], walls[0].b[0])).toBe(100);
    expect(Math.min(walls[1].a[0], walls[1].b[0])).toBe(150);
  });

  it('recognises glazing whose outer faces are drawn on another layer', () => {
    const found = detectVectorWalls([
      path([[10, 0], [10, 140]], { id: 'face-a', layer: 'Wall', paint: 'stroke' }),
      path([[15, 0], [15, 140]], { id: 'glass', layer: 'WINDOW', paint: 'stroke' }),
      path([[20, 0], [20, 140]], { id: 'face-b', layer: 'Wall', paint: 'stroke' }),
    ], options);
    expect(found.windowBoundaries).toHaveLength(1);
    expect(found.windowBoundaries[0].a).toEqual([15, 0]);
    expect(found.windowBoundaries[0].b).toEqual([15, 140]);
  });

  it('keeps only geometry inside the selected plan and rejects invalid scale', () => {
    const paths = [path(rect(0, 0, 100, 8)), path(rect(200, 0, 100, 8), { id: 'other-plan' })];
    expect(detectVectorWalls(paths, { ...options, crop: { x: 0, y: 0, width: 120, height: 120 } }).walls).toHaveLength(1);
    expect(detectVectorWalls(paths, { metresPerPixel: NaN }).walls).toEqual([]);
  });

  it('does not count overpainted copies of walls or columns twice', () => {
    const found = detectVectorWalls([
      path(rect(0, 0, 100, 8), { id: 'wall-a' }), path(rect(0, 0, 100, 8).reverse(), { id: 'wall-b' }),
      path(rect(0, 20, 20, 20), { id: 'column-a', layer: 'hatch' }),
      path(rect(0, 20, 20, 20).reverse(), { id: 'column-b', layer: 'hatch' }),
    ], options);
    expect(found.walls).toHaveLength(1); expect(found.columns).toHaveLength(1);
    expect(found.walls[0].sourceIds).toEqual(['wall-a', 'wall-b']);
    expect(found.columns[0].sourceIds).toEqual(['column-a', 'column-b']);
  });

  it('recognises actual development-sheet wall excerpts while rejecting its broad floor fill', () => {
    // Local PDF page 4: anonymised straight vertices only, no drawing or document text.
    // The L-shaped WC wall and a short partition are positive controls; the floor is negative.
    const wc: Point[] = [[267.2947, 395.4008], [370.5818, 395.4008], [370.5818, 400.5376],
      [260.8845, 400.5376], [260.8845, 253.1987], [267.2947, 253.1987]];
    const partition: Point[] = [[546.6886, 490.5505], [541.5498, 490.5505], [541.5498, 464.8732],
      [544.1181, 464.8732], [546.6886, 464.8732]];
    const floor = rect(242.6, 467.3, 154.6, 125.5);
    const found = detectVectorWalls([path(wc, { id: 'wc', layer: 'Structural - Bearing' }),
      path(partition, { id: 'partition', layer: '2D Drafting - General' }), path(floor, { id: 'floor', layer: 'Structural - Bearing' })], { metresPerPixel: 13.33 / 572.4 });
    expect(found.walls).toHaveLength(3);
    expect(found.walls.filter(w => w.sourceIds.includes('wc'))).toHaveLength(2);
    expect(found.walls.find(w => w.sourceIds.includes('partition'))?.thicknessM).toBeCloseTo(.11967, 4);
    expect(found.walls.some(w => w.sourceIds.includes('floor'))).toBe(false);
  });
});
