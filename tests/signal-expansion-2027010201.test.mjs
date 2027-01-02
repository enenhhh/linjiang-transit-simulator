import assert from 'node:assert/strict';
import{readFileSync}from'node:fs';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const root=new URL('..',import.meta.url).pathname,old=process.argv[2]||null,src=pathToFileURL(resolve(root,'src')+'/'),load=n=>import(new URL(n+'.js',src));
const [{buildCitySteps},{SignalSystem},{ARROW_EXPANSION_0201},{signalPlacements,buildSignalPoles},{directionHeadLayout,directionDisplay,countdownDisplay,HEAD_WIDTH,TIMER_WIDTH}]=await Promise.all(['city','signals','signal_arrow_expansion','city_props','signal_lamp_layout'].map(load));
const raw=readFileSync(resolve(root,'dist_single/index.html'),'utf8'),at=raw.indexOf('{"seed":20261029,"routes":'),plan=JSON.parse(raw.slice(at,raw.indexOf("')",at)));const gen=buildCitySteps(20261029,false,{plan});let r;do{r=gen.next()}while(!r.done);const city=r.value,sg=new SignalSystem(city,7331);
let baseline;if(old){const {SignalSystem:Prev}=await import(pathToFileURL(resolve(old,'src/signals.js')));baseline=new Prev(city,7331);}else{baseline=new SignalSystem(city,7331);baseline.visualArrowHeads.clear();}
assert.equal(sg.visualArrowHeads.size,97);assert.equal(ARROW_EXPANSION_0201.length,97);
const allowed=new Map(ARROW_EXPANSION_0201.map(([n,e,b,t])=>[n+':'+e,{b,t}]));
const before=signalPlacements(city,baseline),after=signalPlacements(city,sg);assert.equal(before.length,3866);assert.equal(after.length,3866);
const total=s=>({imports:s.filter(a=>a.directional).length,nodes:new Set(s.filter(a=>a.directional).map(a=>a.node)).size,heads:s.filter(a=>a.directional).reduce((v,a)=>v+Object.keys(a.directionOffsets).length,0),timers:s.filter(a=>a.countdownEnabled).length,circle:s.filter(a=>!a.directional&&!a.railOnly).length});
assert.deepEqual(total(before),{imports:395,nodes:293,heads:1262,timers:3866,circle:3471});assert.deepEqual(total(after),{imports:492,nodes:390,heads:1553,timers:3866,circle:3374});
let changed=0,movementChecks=0,pedChecks=0,redMapChecks=0,directionChecks=0,displayPermit=0,displayRedBan=0,existingLayoutChecks=0;let minPoleClearance=Infinity,maxArm=0,nearSide=0;const poleIssues=[];
const layouts=[];
for(let i=0;i<after.length;i++){
 const a=after[i],b=before[i];assert.equal(a.node,b.node);assert.equal(a.edge,b.edge);
 const key=a.node+':'+a.edge,expected=allowed.get(key);
 if(!expected){assert.deepEqual(a,b);existingLayoutChecks++;continue;}
 assert(b.directional===false&&a.directional&&a.countdownEnabled);assert.equal(a.bank,expected.b);
 const h=directionHeadLayout(city,a,a.bank);assert.equal(h.map(x=>x.turn).sort().join(','),expected.t);
 const n=city.nodes[a.node],e=city.edges[a.edge],dir=e.b===a.node?1:-1;
 if(expected.b==='natural-left'){assert((a.x-n.x)*e.dir.x*dir+(a.z-n.z)*e.dir.z*dir<0);nearSide++;}
 const clear=city.carriageDist?.(a.x,a.z);if(Number.isFinite(clear)){minPoleClearance=Math.min(minPoleClearance,clear);if(clear<.5)poleIssues.push({node:a.node,edge:a.edge,clear});}
 maxArm=Math.max(maxArm,a.arm);assert(a.directionSpanLo!==undefined&&a.directionSpanHi!==undefined);

 assert.equal(buildSignalPoles([a]).attributes.position.count/30,4);
 for(const x of h)assert(Math.abs(x.offset-a.cdAt)>=HEAD_WIDTH/2+TIMER_WIDTH/2+.18-1e-4);
 layouts.push({a,h});changed++;
}
assert.equal(changed,97);
// Full city, every phase boundary, centre, and just before transition.
// Exact time, offset, group assignment, direction state, red-entry map and
// pedestrian state remain invariant. No substitutions for either controller.
for(const [id,info] of sg.nodes){
 const b=baseline.nodes.get(id);assert(b);assert.deepEqual([...info.groups],[...b.groups]);for(const k of ['gA','gB','Y','R','cycle','offset','pedOnlyB','rePaired','switched'])assert.equal(info[k],b[k]);
 const p=[0,info.gA,info.gA+info.Y,info.gA+info.Y+info.R,info.gA+info.Y+info.R+info.gB,info.cycle-info.R,info.cycle];
 const times=new Set();for(let k=0;k<p.length-1;k++){times.add(p[k]);times.add((p[k]+p[k+1])/2);times.add(p[k+1]-1e-4);}
 for(const t of times){
  sg.time=baseline.time=t-info.offset+info.cycle;
  for(const edge of info.groups.keys()){
   assert.deepEqual(sg.entryReds(id,edge),baseline.entryReds(id,edge));redMapChecks++;
   assert.deepEqual(sg.pedState(id,edge),baseline.pedState(id,edge));pedChecks++;
   for(const turn of ['straight','left','right','uturn']){assert.deepEqual(sg.rawState(id,edge,turn),baseline.rawState(id,edge,turn));movementChecks++;}
  }
 }
}
for(const {a,h} of layouts){
 const info=sg.nodes.get(a.node);
 for(const t of [info.gA*.5,info.gA+info.Y*.5,info.gA+info.Y+info.R*.5,info.gA+info.Y+info.R+info.gB*.5,info.cycle-info.R-info.Y*.5,info.cycle-info.R*.5]){
  sg.time=baseline.time=t-info.offset+info.cycle;
  for(const q of h){const st=baseline.rawState(q.node,q.edge,q.turn),v=directionDisplay(sg,q,false),hud=sg.getState(q.node,q.edge,q.turn);
   if(q.turn==='right'&&st.color==='red'&&!baseline.entryReds(q.node,q.edge).right){assert.equal(v.color,'none');assert(v.permissive);assert(!hud.arrow);displayPermit++;}
   else{assert.equal(v.color,st.color);assert(hud.arrow);assert.equal(hud.color,st.color);if(q.turn==='right'&&st.color==='red')displayRedBan++;}
   directionChecks++;
  }
  const st=baseline.rawState(a.node,a.edge,a.countdownTurn),cnt=countdownDisplay(sg,a);assert.equal(cnt.color,st.color);assert.equal(cnt.remain,Math.min(99,Math.max(0,Math.ceil(st.remain))));directionChecks++;
 }
}
let tramChecks=0;
for(const id of sg.railArrowNodes)for(const age of [0,1.3,2.7,8]){
 sg.tramLocks=baseline.tramLocks=new Map([[id,{age}]]);
 for(const e of city.nodes[id].edges){
  assert.deepEqual(sg.entryReds(id,e),baseline.entryReds(id,e));assert.deepEqual(sg.pedState(id,e),baseline.pedState(id,e));
  for(const turn of ['straight','left','right','uturn']){assert.deepEqual(sg.rawState(id,e,turn),baseline.rawState(id,e,turn));assert.deepEqual(sg.getState(id,e,turn),baseline.getState(id,e,turn));tramChecks++;}
 }
}
const natural=layouts.filter(x=>x.a.bank==='natural-left'),ped=layouts.filter(x=>x.a.bank==='ped-right-ban');
const stats=values=>{const v=values.slice().sort((a,b)=>a-b);return{min:v[0],max:v.at(-1),median:v[Math.floor(v.length/2)],distinct:new Set(v.map(a=>a.toFixed(3))).size};};
const durations=rows=>({count:rows.length,cycle:stats(rows.map(x=>sg.nodes.get(x.a.node).cycle)),actualGreen:stats(rows.map(x=>{const inf=sg.nodes.get(x.a.node);return inf.groups.get(x.a.edge)==='A'?inf.gA:inf.gB;})),yellow:stats(rows.map(x=>sg.nodes.get(x.a.node).Y)),allRed:stats(rows.map(x=>sg.nodes.get(x.a.node).R)),threeArm:rows.filter(x=>city.nodes[x.a.node].edges.length===3).length,fourArm:rows.filter(x=>city.nodes[x.a.node].edges.length===4).length});
const ordinaryGeo=buildSignalPoles(before).attributes.position.count,newGeo=buildSignalPoles(after).attributes.position.count;
console.log(JSON.stringify({baseline:total(before),candidate:total(after),changed,existingLayoutChecks,movementChecks,pedChecks,redMapChecks,directionChecks,displayPermit,displayRedBan,tramChecks,natural:durations(natural),pedBan:{...durations(ped),pedExclusive:stats(ped.map(x=>sg.nodes.get(x.a.node).gB))},poleGeometryVertices: {before:ordinaryGeo,after:newGeo},newPolePlacement:{nearSide,minPoleClearance,maxArm,poleIssues},zeroControlChanges:true},null,2));
