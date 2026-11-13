// Exact archived plan geometry and recorded frames; no invented paths or measurements.
const point=p=>`${p[0]},${-p[1]}`, polygon=p=>p.map(point).join(' ');
let serial=0;
export const escapeHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const area=poly=>Math.abs(poly.reduce((s,p,i)=>{const q=poly[(i+1)%poly.length];return s+p[0]*q[1]-q[0]*p[1];},0))/2;
export function actors(data,index,time) {
  const frames=data.cases[index].frames,k=Math.min(frames.length-1,Math.floor(time)),f=time-k;
  const next=new Map((frames[Math.min(k+1,frames.length-1)]||[]).map(p=>[p[0],p]));
  return frames[k].map(p=>{let [,x,y,s]=p;const n=next.get(p[0]);if(n&&s===2&&n[3]===2&&Math.hypot(n[1]-x,n[2]-y)<3){x+=(n[1]-x)*f;y+=(n[2]-y)*f;}return `<circle cx="${x}" cy="${-y}" r="${s>=1&&s<=5?.16:.11}" fill="${s===3?'#a33e22':s>=1&&s<=5?'#194b5b':'#84938e'}" stroke="white" stroke-width=".035"/>`;}).join('');
}
export function planSVG(data,index,{focus=false,room=data.room,heat=null,edits=false,editOption=null,people=false,time=60,interactive=false,programmes=false,furniture=true,viewBox=null,annotation=''}={}) {
  const g=data.cases[index].geometry,selected=g.rooms.find(r=>r.id===room),id=`plan-clip-${++serial}`;
  let view='-1 -63 63 65';
  if(focus&&selected){const xs=selected.poly.map(p=>p[0]),ys=selected.poly.map(p=>p[1]);view=`${Math.min(...xs)-4} ${-Math.max(...ys)-5} ${Math.max(...xs)-Math.min(...xs)+8} ${Math.max(...ys)-Math.min(...ys)+10}`;}
  if(viewBox)view=viewBox;
  let s=`<svg viewBox="${view}" role="img" aria-label="${escapeHTML(data.cases[index].label)}${heat?', archived '+(heat==='held_s'?'modeled stop time':'movement'):' · plan geometry'}"><defs><clipPath id="${id}">${g.rooms.map(r=>`<polygon points="${polygon(r.poly)}"/>`).join('')}</clipPath></defs>`;
  s+=g.rooms.map(r=>`<polygon points="${polygon(r.poly)}" fill="${programmes?(['cellular','open-plan'].includes(r.tag)?'#edf2ef':r.tag==='corridor'?'#f5f2e9':'#fafbfa'):r.id===room?'#f5f8f6':r.tag==='stair'?'#e9edeb':'#fff'}"/>`).join('');
  if(heat)s+=`<g clip-path="url(#${id})" opacity=".76">${data.cases[index].heat.filter(h=>h.p[0]===0&&h[heat]>0).map(h=>{const v=h[heat]/60;return `<rect x="${h.p[1]}" y="${-h.p[2]-1}" width="1" height="1" fill="${v<=.5?'#98c9ce':v<=2?'#e6cc74':'#d98251'}"/>`;}).join('')}</g>`;
  if(furniture)s+=g.obstacles.map(o=>`<polygon points="${polygon(o.poly)}" fill="#e9edeb" stroke="#96a4a0" stroke-width=".055"/>`).join('');
  if(furniture)s+=g.targets.filter(t=>t.type==='desk'||t.type==='seat').map(t=>`<circle cx="${t.p[0]}" cy="${-t.p[1]}" r="${t.type==='desk'?.18:.12}" fill="white" stroke="#93a29b" stroke-width=".045"/>`).join('');
  s+=g.walls.map(w=>`<line x1="${w.a[0]}" y1="${-w.a[1]}" x2="${w.b[0]}" y2="${-w.b[1]}" stroke="#52615e" stroke-width=".09"/>`).join('');
  if(edits)for(const table of data.cases[editOption??(index||1)].removedTables){const o=data.cases[0].geometry.obstacles.find(o=>o.id===table);if(!o)continue;s+=`<polygon points="${polygon(o.poly)}" fill="none" stroke="#b84424" stroke-width=".1" stroke-dasharray=".16 .12"/>`;}
  if(selected)s+=`<polygon points="${polygon(selected.poly)}" fill="none" stroke="#b84424" stroke-width="${focus?.07:.13}" stroke-dasharray=".3 .18"/>`;
  if(people)s+=`<g data-actors="${index}">${actors(data,index,time)}</g>`;
  if(!focus){for(const [x,y,label] of [[47,50,'North work area'],[43,30,'Coffee bar'],[48,12,'South work area'],[10,31,'West work areas']])s+=`<text x="${x}" y="${-y}" text-anchor="middle" class="plan-label">${label}</text>`;}
  else if(selected){const x=selected.poly.reduce((n,p)=>n+p[0],0)/selected.poly.length,y=Math.max(...selected.poly.map(p=>p[1]));s+=`<text x="${x}" y="${-y+1.2}" text-anchor="middle" class="plan-label">${escapeHTML(selected.label)}</text>`;}
  if(interactive)s+=data.baselineRooms.map(r=>{const p=g.rooms.find(g=>g.id===r.id);return p?`<polygon class="room-hit" points="${polygon(p.poly)}" fill="transparent" data-room="${r.id}" tabindex="0" role="button" aria-label="Select ${escapeHTML(r.label)}"/>`:'';}).join('');
  return s+annotation+'</svg>';
}
