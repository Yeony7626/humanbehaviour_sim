// Illustrative journeys only. This is not the simulation engine or a behavioural result.
import fs from 'node:fs';
const dir = new URL('./', import.meta.url);
const geo = JSON.parse(fs.readFileSync(new URL('geometry.json', dir), 'utf8'));
const closed = ['L02-d-wc-women-s', 'L02-d-wc-men-n'];
const inside = (p, poly) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) hit = !hit;
  }
  return hit;
};
const distance = (p,a,b) => {
  const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy || 1)));
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
};
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const intersects=(a,b,c,d)=>cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0 && Math.max(a[0],b[0])>=Math.min(c[0],d[0]) && Math.min(a[0],b[0])<=Math.max(c[0],d[0]) && Math.max(a[1],b[1])>=Math.min(c[1],d[1]) && Math.min(a[1],b[1])<=Math.max(c[1],d[1]);
const cell=.25, nx=104,ny=144,origin=[32,12],N=nx*ny;
const point=i=>[origin[0]+(i%nx+.5)*cell,origin[1]+(Math.floor(i/nx)+.5)*cell];
const pts=Array.from({length:N},(_,i)=>point(i));
const clear=(p,walls)=>geo.rooms.some(r=>inside(p,r.poly)) && !geo.obstacles.some(o=>inside(p,o.poly)||o.poly.some((a,k)=>distance(p,a,o.poly[(k+1)%o.poly.length])<.16)) && !walls.some(w=>distance(p,w.a,w.b)<.09);
function grid(proposed){
  const walls=[...geo.walls,...(proposed?geo.doors.filter(d=>closed.includes(d.id)).map(d=>({a:d.seg[0],b:d.seg[1]})):[])];
  const ok=pts.map(p=>clear(p,walls));
  const snap=p=>{let best=-1,dist=Infinity;pts.forEach((q,i)=>{const d=Math.hypot(p[0]-q[0],p[1]-q[1]);if(ok[i]&&d<dist){best=i;dist=d;}});return best;};
  const segment=(a,b)=>!walls.some(w=>intersects(a,b,w.a,w.b)) && Array.from({length:Math.max(2,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.1))},(_,k)=>k).every((k,_,arr)=>clear([a[0]+(b[0]-a[0])*k/arr.length,a[1]+(b[1]-a[1])*k/arr.length],walls));
  function route(a,b){
    const s=snap(a),g=snap(b),from=new Int32Array(N).fill(-1),cost=new Float64Array(N).fill(Infinity),seen=new Uint8Array(N),open=[[s,0]];
    cost[s]=0;
    while(open.length){
      let best=0;for(let j=1;j<open.length;j++)if(open[j][1]<open[best][1])best=j;
      const [i]=open.splice(best,1)[0];if(i===g)break;if(seen[i])continue;seen[i]=1;
      for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){
        const x=i%nx+dx,y=Math.floor(i/nx)+dy,n=y*nx+x;
        if(x<0||y<0||x>=nx||y>=ny||!ok[n]||seen[n]||walls.some(w=>intersects(pts[i],pts[n],w.a,w.b)))continue;
        if(dx&&dy&&(!ok[i+dx]||!ok[i+dy*nx]))continue;
        const next=cost[i]+Math.hypot(dx,dy);
        if(next<cost[n]){cost[n]=next;from[n]=i;open.push([n,next+Math.hypot(pts[n][0]-pts[g][0],pts[n][1]-pts[g][1])/cell]);}
      }
    }
    if(from[g]<0)throw new Error(`No route ${a} → ${b}`);
    const cells=[];for(let i=g;i>=0;i=from[i])cells.unshift(pts[i]);
    const path=[cells[0]];let last=0;
    for(let j=2;j<cells.length;j++)if(!segment(cells[last],cells[j])){path.push(cells[j-1]);last=j-1;}
    path.push(cells.at(-1));
    for(let j=1;j<path.length;j++)if(!segment(path[j-1],path[j]))throw new Error('Invalid route segment');
    return path;
  }
  return {route};
}
const pairs=[[[40,46],[43,29]],[[40,14.5],[43,29]],[[40,46],[40,14.5]],[[40,46],[43,37]],[[40,14.5],[43,23]]];
const worlds=[grid(false),grid(true)];
const routes=worlds.map(w=>pairs.map(([a,b])=>w.route(a,b)));
const journeys=Array.from({length:32},(_,i)=>({id:i,type:i%8<6?i%3:3+i%2,start:i*4.1,speed:1.05+(i%4)*.07,reverse:i%5===0}));
function heat(paths){
  const counts=new Map();
  for(const j of journeys){const cells=new Set();const path=paths[j.type];
    for(let k=1;k<path.length;k++){const a=path[k-1],b=path[k],n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])*8);for(let s=0;s<=n;s++)cells.add(`${Math.floor(a[0]+(b[0]-a[0])*s/n)},${Math.floor(a[1]+(b[1]-a[1])*s/n)}`);}
    for(const key of cells)counts.set(key,(counts.get(key)||0)+1);
  }
  return [...counts].map(([key,count])=>({p:key.split(',').map(Number),count}));
}
const result={description:'Scripted geometry-based journeys; no sim-core run, crowd dynamics or validated prediction.',closed,journeys,routes,heat:routes.map(heat),duration:180,source:'Existing mockup geometry from arch540-a-private-offices; seagram-a.js, generated at 0c87f7e.'};
fs.writeFileSync(new URL('demo.json',dir),JSON.stringify(result));
console.log(JSON.stringify({routes:routes.map(a=>a.map(p=>p.length)),journeys:journeys.length,checked:'Every route segment clears walls, furniture and both proposed closures.'}));
