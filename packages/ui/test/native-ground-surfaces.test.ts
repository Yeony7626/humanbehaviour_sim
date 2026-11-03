import {it,expect} from 'vitest';
import {nativeGroundTriangles} from '../src/view3d/nativeGround';
it('retains actual native surface XYZ in the ground review band without turning it into a walk plane',()=>{const raw:any={levels:[{elevation_m:-1.8},{elevation_m:0}],native_source:{groundGeometry:[{surfaces:[{triangles:[[[0,0,-1.7526],[1,0,-1.7526],[0,1,-1.7526]],[[0,0,12],[1,0,12],[0,1,12]]]}]}]}};expect(nativeGroundTriangles(raw)).toEqual([0,0,-1.7526,1,0,-1.7526,0,1,-1.7526]);});
