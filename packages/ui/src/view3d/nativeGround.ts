const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
/** Source triangles only, in the native ground datum band ±1.5 m. A drawing overlay, never navigation evidence. */
export function nativeGroundTriangles(raw:unknown):number[]{
 if(!object(raw)||!object(raw.native_source)||!Array.isArray(raw.native_source.groundGeometry)||!Array.isArray(raw.levels))return [];
 const elevations=raw.levels.filter(object).map(l=>l.elevation_m).filter((z):z is number=>typeof z==='number'&&Number.isFinite(z));if(!elevations.length)return [];
 const lo=Math.min(...elevations)-1.5,hi=Math.max(...elevations)+1.5,points:number[]=[];
 for(const geometry of raw.native_source.groundGeometry.slice(0,10000)){if(!object(geometry)||!Array.isArray(geometry.surfaces))continue;for(const surface of geometry.surfaces){if(!object(surface)||!Array.isArray(surface.triangles))continue;for(const triangle of surface.triangles){if(points.length>=900000)return points;if(!Array.isArray(triangle)||triangle.length!==3||!triangle.every(p=>Array.isArray(p)&&p.length===3&&p.every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<10000000)&&p[2]>=lo&&p[2]<=hi))continue;points.push(...triangle.flat());}}}
 return points;
}
