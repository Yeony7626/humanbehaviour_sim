const root = document.querySelector('#app');
const isSheet = document.body.dataset.view === 'sheet';
const state = {heat:true, routes:false, edits:true, focus:true, time:64, playing:false, speed:1, selected:1};
let geo, demo, serial = 0;
const icons = {
  play:'<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5 13 8 4 13.5Z" fill="currentColor" stroke="none"/></svg>',
  pause:'<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3v10M11 3v10" stroke-width="3"/></svg>',
  print:'<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 5V2h8v3M4 11H2V6h12v5h-2M4 9h8v5H4Z"/></svg>'
};
const findings=[
  {title:'Remove the shortcut through the washrooms',text:'The two café-side openings create a through-route. Closing them separates café circulation from washroom access.',p:[39.56,26.49]},
  {title:'Watch the movement that shifts east',text:'The same illustrated journeys now use the east corridor. Test its capacity before calling this an improvement.',p:[49.65,30.3]},
  {title:'Retain access from the vestibules',text:'Both washrooms keep their outer doors. A longer café-to-washroom journey is a tradeoff to review.',p:[39.56,40.1]}
];
const fmt=t=>`${String(12).padStart(2,'0')}:${String(15+Math.floor(t/60)).padStart(2,'0')}:${String(Math.floor(t%60)).padStart(2,'0')}`;
const point=p=>`${p[0]},${-p[1]}`;
const poly=points=>points.map(point).join(' ');
const color=n=>n<=4?'#98c9ce':n<=8?'#e6cc74':'#d98251';
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function position(path,d){
  for(let i=1;i<path.length;i++){const length=dist(path[i-1],path[i]);if(d<=length){const f=d/length;return [path[i-1][0]+f*(path[i][0]-path[i-1][0]),path[i-1][1]+f*(path[i][1]-path[i-1][1])];}d-=length;}
  return null;
}
function actors(side,t,{emphasis=false}={}){
  let marks='';
  for(const j of demo.journeys){
    const elapsed=t-j.start;if(elapsed<0)continue;
    let path=demo.routes[side][j.type];if(j.reverse)path=[...path].reverse();
    const at=position(path,elapsed*j.speed);if(!at)continue;
    const tail=position(path,Math.max(0,(elapsed-(emphasis?4:2))*j.speed));
    if(tail)marks+=`<line x1="${tail[0]}" y1="${-tail[1]}" x2="${at[0]}" y2="${-at[1]}" stroke="#286a78" stroke-width="${emphasis?.24:.15}" opacity=".75"/>`;
    marks+=`<circle cx="${at[0]}" cy="${-at[1]}" r="${emphasis?.48:.20}" fill="${j.type<3?'#194b5b':'#79503a'}" stroke="white" stroke-width="${emphasis?.12:.07}"/>`;
  }
  return marks;
}
function scene(side,{focus=state.focus,heat=state.heat,routes=state.routes,edits=state.edits,people=true,time=state.time,markers=true,small=false,context=false}={}){
  const id=`plan-${++serial}`;
  const box=focus?'31.8 -47.8 28.5 35.3':'-1 -62.5 63 65';
  const roomFill=r=>r.tag==='wc'?'#f1efea':r.tag==='stair'?'#e9edeb':r.id==='L02-cafe'?'#faf7ed':'#fff';
  let out=`<svg viewBox="${box}" class="${focus?'detail':'full'}" role="img" aria-label="${side?'Proposed':'Existing'} Seagram plan${heat?', illustrative journey heatmap':''}${people?', scripted replay':''}"><defs><clipPath id="${id}-rooms">${geo.rooms.map(r=>`<polygon points="${poly(r.poly)}"/>`).join('')}</clipPath><pattern id="${id}-hatch" width=".3" height=".3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2=".3" stroke="#b84424" stroke-width=".1"/></pattern></defs>`;
  out+=geo.rooms.map(r=>`<polygon points="${poly(r.poly)}" fill="${roomFill(r)}"/>`).join('');
  if(heat&&!context)out+=`<g clip-path="url(#${id}-rooms)" opacity="${small?.18:.72}">${demo.heat[side].map(c=>`<rect x="${c.p[0]}" y="${-c.p[1]-1}" width="1" height="1" fill="${color(c.count)}"/>`).join('')}</g>`;
  out+=geo.obstacles.map(o=>`<polygon points="${poly(o.poly)}" fill="#e9edeb" stroke="#a0aaa8" stroke-width=".06"/>`).join('');
  if(!context)out+=geo.targets.filter(t=>t.type==='seat'||t.type==='desk').map(t=>`<circle cx="${t.p[0]}" cy="${-t.p[1]}" r="${t.type==='desk'?.20:.15}" fill="white" stroke="#a7b0ad" stroke-width=".055"/>`).join('');
  out+=geo.walls.map(w=>`<line x1="${w.a[0]}" y1="${-w.a[1]}" x2="${w.b[0]}" y2="${-w.b[1]}" stroke="${context?'#9ca7a5':'#5a6566'}" stroke-width="${w.ext?.18:.1}" stroke-linecap="square"/>`).join('');
  for(const d of geo.doors){
    const changed=demo.closed.includes(d.id);
    if(side&&changed){out+=`<line x1="${d.seg[0][0]}" y1="${-d.seg[0][1]}" x2="${d.seg[1][0]}" y2="${-d.seg[1][1]}" stroke="${edits?'#b84424':'#5a6566'}" stroke-width="${edits?.30:.13}"/>`;continue;}
    if(d.open||!d.arc)continue;
    for(const [h,ux,uy,w]of d.leaves){const lx=h[0]+d.nx*w,ly=h[1]+d.ny*w,cx=h[0]+ux*w,cy=h[1]+uy*w,cross=(lx-h[0])*(cy-h[1])-(ly-h[1])*(cx-h[0]);out+=`<path d="M${h[0]},${-h[1]} L${lx},${-ly} A${w},${w} 0 0 ${cross>0?0:1} ${cx},${-cy}" fill="none" stroke="#9ba8a6" stroke-width=".055"/>`;}
  }
  if(routes&&!context&&!small)out+=`<g opacity=".72">${demo.routes[side].slice(0,3).map(p=>`<polyline points="${poly(p)}" fill="none" stroke="#276879" stroke-width=".15" stroke-dasharray=".4 .24"/>`).join('')}</g>`;
  if(edits&&!context){
    for(const door of geo.doors.filter(d=>demo.closed.includes(d.id))){const p=door.mid;out+=`<circle cx="${p[0]}" cy="${-p[1]}" r=".94" stroke="#b84424" stroke-width=".09" stroke-dasharray=".17 .12" fill="none"/>`;if(side)out+=`<rect x="${p[0]-.58}" y="${-p[1]-.27}" width="1.16" height=".54" fill="url(#${id}-hatch)" stroke="#b84424" stroke-width=".06"/>`;}
  }
  if(!context&&!small){
    const labels=focus?[[43.5,37.7,'North washroom'],[43.5,22.9,'South washroom'],[43.7,30.5,'Coffee bar'],[49.7,36.6,'East'],[49.7,35.65,'corridor'],[44.7,45.5,'North workspace'],[44.7,15.9,'South workspace'],[29.5,30.3,'Reception']]:[[20,30,'Core'],[43,30,'Coffee bar'],[46,50,'North workspace'],[46,11,'South workspace'],[10,30,'West workspace']];
    out+=labels.map(([x,y,label])=>`<text class="maplabel" x="${x}" y="${-y}" text-anchor="middle">${label}</text>`).join('');
  }
  if(people&&!context)out+=`<g data-actors="${side}">${actors(side,time,{emphasis:small})}</g>`;
  if(markers&&!small&&!context){
    const pins=side?findings:[findings[0]];
    pins.forEach((f,k)=>{const n=side?k+1:1,p=f.p,px=p[0]-(n===2?-3.1:2.8),py=p[1]-(n===3?-1.9:1.5);out+=`<g class="marker" data-finding="${n}" role="button" tabindex="0" aria-label="Finding ${n}: ${f.title}"><line x1="${p[0]}" y1="${-p[1]}" x2="${px}" y2="${-py}" stroke="#b84424" stroke-width=".07"/><circle cx="${px}" cy="${-py}" r=".62" fill="${state.selected===n?'#b84424':'white'}" stroke="#b84424" stroke-width=".08"/><text x="${px}" y="${-py+.23}" font-size=".68" font-weight="700" text-anchor="middle" fill="${state.selected===n?'white':'#b84424'}">${n}</text></g>`;});
  }
  if(context)out+=`<rect x="31.8" y="-47.8" width="28.5" height="35.3" fill="#b84424" fill-opacity=".05" stroke="#b84424" stroke-width=".5"/>`;
  return out+'</svg>';
}
const legend=()=>`<div class="legend"><div class="heatkey"><strong>Illustrative journey heatmap</strong><span><i class="swatch" style="background:#98c9ce"></i>1–4</span><span><i class="swatch" style="background:#e6cc74"></i>5–8</span><span><i class="swatch" style="background:#d98251"></i>9+</span><span>journeys / 1 m² cell</span></div><span class="linekey">Proposed closure</span></div>`;
const reading=(sheet=false)=>`<aside class="reading"><h2>What this move changes</h2><p class="sub">A private edge to the café.<br>A different burden on circulation.</p>${findings.map((f,i)=>`<${sheet?'div':'button'} class="finding" ${sheet?'':`data-select="${i+1}" aria-pressed="${state.selected===i+1}"`}><span class="num">${i+1}</span><span><strong>${f.title}</strong><span>${f.text}</span></span></${sheet?'div':'button'}>`).join('')}${sheet?`<div class="evidencenote"><p><strong>Architect’s next test</strong><br>Compare peak corridor delay, café-to-washroom travel and retained access using the production simulation. Check the proposed closures against the building’s requirements.</p></div>`:`<div class="inset">${scene(0,{focus:false,heat:false,people:false,markers:false,context:true})}<p>Seagram · option A<br>Floors 2–4, typical plan.<br>Highlighted: study area.</p></div><details class="evidencenote"><summary>Evidence &amp; limitations</summary><p>Drawing: existing Seagram mockup geometry, exported from the ARCH540 option A fixture.</p><p>Archived annotation: 217 daily crossings through the south washroom in the “Every desk” example. This is a historical result, not a measurement of this clip.</p><p>This comparison uses 32 scripted journeys with identical origins, destinations, start times and speeds. Routes avoid geometry. No crowd response, queues or actual behavioural rerun is included. The heatmap covers the complete 3-minute clip, at the same scale on both plans.</p><a href="../notes-rule.html" target="_blank" rel="noopener">Open archived findings</a></details>`}</aside>`;
const panel=(side,opts={})=>`<figure class="planpanel"><figcaption class="planhead"><span class="letter ${side?'proposal':''}">${side?'B':'A'}</span><div><h2>${side?'Close café-side connections':'Existing arrangement'}</h2><p>${side?'Design proposal · not simulation-tested':'Reference geometry · Seagram option A'}</p></div></figcaption><div class="planframe" id="plan-${side}">${scene(side,opts)}</div><div class="planfoot"><span>${side?'Retain both vestibule doors':'Café and washrooms connect on both sides'}</span><span>Same view &amp; scale</span></div></figure>`;
function header(){return `<header class="appbar"><a class="brand" href="index.html" style="text-decoration:none">behavior-sim.</a><span class="project">Seagram / Design study</span><nav aria-label="Deliverable"><a href="index.html" class="${!isSheet?'current':''}" ${!isSheet?'aria-current="page"':''}>Interactive study</a><a href="review.html" class="${isSheet?'current':''}" ${isSheet?'aria-current="page"':''}>Review sheet</a></nav><span class="status">Concept mockup</span></header>`;}
function interactive(){
  root.innerHTML=header()+`<main><section class="intro"><div><h1>Give the washrooms a private edge.</h1><p>Close the two café-side connections. See where movement shifts, then decide what to test.</p></div><div class="scope">Seagram · private-office option<br>One move / two matched views</div></section><div class="workspace"><section class="drawingdesk" aria-label="Matched plan comparison"><div class="toolbar"><div class="tools"><label><input type="checkbox" id="edits" checked>Design move</label><label><input type="checkbox" id="heat" checked>Heatmap</label><label><input type="checkbox" id="routes">Journey paths</label></div><div class="toolgroup"><button id="focus" aria-pressed="true">Study area</button><button id="whole" aria-pressed="false">Whole floor</button></div></div><div class="panels">${panel(0)}${panel(1)}</div>${legend()}<section class="replay" aria-label="Synchronized illustrative replay"><div class="playrow"><button id="play" aria-label="Play synchronized replay">${icons.play}<span>Play</span></button><output id="clock" for="timeline">${fmt(state.time)}</output><input id="timeline" aria-label="Replay time, seconds after 12:15" type="range" min="0" max="180" step=".1" value="64"><button id="speed" aria-label="Change replay speed">1×</button><button id="reset">Reset</button></div><div class="cliplabel"><span>12:15–12:18 · scripted clip · both plans synchronized</span><span>Heatmap = complete clip</span></div></section></section>${reading()}</div><footer class="evidencebar"><span><b>Illustrative evidence.</b> Actual plan geometry; scripted journeys and heatmaps. Proposal awaits a simulation comparison.</span><span>Same demand · same clock · same heat scale</span></footer></main>`;
  document.querySelector('.toolbar').insertAdjacentHTML('afterend','<p class="evidencecaption"><strong>Illustrative journeys</strong> · proposal not simulation-tested</p>');
  ['heat','routes','edits'].forEach(key=>document.getElementById(key).addEventListener('change',e=>{state[key]=e.target.checked;renderPlans();}));
  document.getElementById('focus').onclick=()=>setFocus(true);
  document.getElementById('whole').onclick=()=>setFocus(false);
  document.getElementById('play').onclick=()=>{if(state.time>=180)state.time=0;state.playing=!state.playing;updatePlay();};
  document.getElementById('timeline').oninput=e=>{state.time=Number(e.target.value);updateTime();};
  document.getElementById('speed').onclick=e=>{state.speed=state.speed===1?2:state.speed===2?4:1;e.currentTarget.textContent=state.speed+'×';};
  document.getElementById('reset').onclick=()=>{state.playing=false;state.time=0;updatePlay();updateTime();};
  document.querySelectorAll('[data-select]').forEach(b=>b.onclick=()=>select(Number(b.dataset.select)));
  attachMarkers();
  let last=0;
  function frame(now){const dt=last?Math.min((now-last)/1000,.1):0;last=now;if(state.playing){state.time=Math.min(180,state.time+dt*state.speed);if(state.time>=180){state.playing=false;updatePlay();}updateTime();}requestAnimationFrame(frame);}
  requestAnimationFrame(frame);
}
function setFocus(focus){state.focus=focus;document.getElementById('focus').setAttribute('aria-pressed',focus);document.getElementById('whole').setAttribute('aria-pressed',!focus);renderPlans();}
function renderPlans(){for(const side of [0,1])document.getElementById(`plan-${side}`).innerHTML=scene(side);attachMarkers();}
function attachMarkers(){document.querySelectorAll('[data-finding]').forEach(el=>{el.onclick=()=>select(Number(el.dataset.finding));el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(Number(el.dataset.finding));}};});}
function select(n){state.selected=n;state.focus=true;state.edits=true;state.routes=n!==1;state.time=n===1?38:n===2?78:108;state.playing=false;document.getElementById('edits').checked=true;document.getElementById('routes').checked=state.routes;document.querySelectorAll('[data-select]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.select)===n));setFocus(true);updatePlay();updateTime();}
function updatePlay(){const b=document.getElementById('play');b.innerHTML=(state.playing?icons.pause:icons.play)+`<span>${state.playing?'Pause':'Play'}</span>`;b.setAttribute('aria-label',`${state.playing?'Pause':'Play'} synchronized replay`);}
function updateTime(){document.getElementById('clock').textContent=fmt(state.time);document.getElementById('timeline').value=state.time;document.querySelectorAll('[data-actors]').forEach(g=>g.innerHTML=actors(Number(g.dataset.actors),state.time));}
function sheet(){
  root.innerHTML=header()+`<div class="sheettools"><span>Landscape review sheet · A3 print layout</span><div><a href="index.html">Open interactive study</a><button id="print">${icons.print}Print / save PDF</button></div></div><main class="sheet"><header class="sheettitle"><div><h1>Give the washrooms a private edge.</h1><p>Seagram · private-office option. Close the two café-side connections, retain vestibule access, and test the circulation that moves elsewhere.</p></div><div class="sheetid"><strong>Design study / DS–01</strong><br>06 November 2026<br><span class="status">Illustrative comparison · untested proposal</span></div></header><div class="sheetbody"><section><div class="panels">${panel(0,{people:false})}${panel(1,{people:false})}</div>${legend()}</section>${reading(true)}</div><section class="sequence"><div><h2>Read the movement<br>over time.</h2><p>Matched moments from the same scripted clip. The proposal diverts through-journeys toward the east corridor; the frames show where that movement goes.</p><p style="margin-top:10px"><strong>Dots:</strong> illustrative people<br><strong>Lines:</strong> recent movement<br><strong>Heat:</strong> the full clip, not each instant</p></div><div class="frames">${[38,78,108].map((time,i)=>`<div class="framepair"><div class="framelabel"><span>${fmt(time)}</span><span>${['Approach','Redistribution','Continued access'][i]}</span></div><div class="twins">${scene(0,{people:true,time,markers:false,small:true,routes:true})}${scene(1,{people:true,time,markers:false,small:true,routes:true})}</div><div class="smalllabels"><span>A · existing</span><span>B · proposal</span></div></div>`).join('')}</div></section><footer class="sheetfooter"><p><strong>Evidence status:</strong> Seagram geometry from the existing ARCH540 option A mock export. Heat and replay represent 32 scripted journeys, not a production simulation run. The same origins, destinations, start times, speeds and absolute heat scale are used in both options. No queue, capacity or behavioural improvement is claimed. <strong>Next:</strong> verify the proposal through simulation and architectural review.</p><span>behavior-sim.<br>Study DS–01 · 1 / 1</span></footer></main>`;
  document.querySelector('.sequence p:last-child').insertAdjacentHTML('beforeend','<br>People enlarged for legibility; heat faded to show motion.');
  document.getElementById('print').onclick=()=>window.print();
  // Sheet markers are drawing annotations, not interactive controls.
  document.querySelectorAll('.sheet .marker').forEach(el=>{el.removeAttribute('role');el.removeAttribute('tabindex');el.removeAttribute('data-finding');});
}
try {
  const results=await Promise.all(['geometry.json','demo.json'].map(async file=>{const r=await fetch(file);if(!r.ok)throw new Error(`${file}: ${r.status}`);return r.json();}));
  [geo,demo]=results;
  if(isSheet)sheet();else interactive();
  window.studyReady=true;
} catch(error) {
  root.innerHTML='<main class="error"><h1>The study could not load.</h1><p>Open this mockup through the local preview server so its drawing files can load.</p><button onclick="location.reload()">Try again</button></main>';
  console.error(error);
}
