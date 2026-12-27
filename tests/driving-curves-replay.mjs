// Same game controller and route geometry as the game. Each trial starts with a fresh
// driver's car, empty road, no signal or active passenger stops (not a travel-time test).
// node tests/driving-curves-replay.mjs [--src=../old/src] [--json=report.json] [--check]
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url'; import {resolve} from 'node:path';
const arg=k=>process.argv.find(v=>v.startsWith('--'+k+'='))?.slice(k.length+3);
const src=arg('src')?pathToFileURL(resolve(arg('src'))+'/'):new URL('../src/',import.meta.url);
const [{buildCity},{Traffic}]=await Promise.all(['city','traffic'].map(m=>import(new URL(m+'.js',src))));
const city=buildCity(20261029), net=Object.assign(Object.create(city),{busDepots:[],depots:[]});
const setting={driverSeed:7331,passengerRate:0,maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,busPriority:false};
const dt=.05, wrap=x=>Math.atan2(Math.sin(x),Math.cos(x)), r=x=>+x.toFixed(4);
const make=(name,rev,pace=5)=>{
 const line=net.lines.find(l=>l.name===name); assert(line,name);
 const t=new Traffic(null,net,null,setting); t._nid=1;
 const b=t.addRideBus(line.id,'normal',null,rev,{pace,lane:5,horn:5}); return {b,t};
};
function sample(name,rev,lo,hi,pace=5,vStart=0,recordStall=false) {
 const {b,t}=make(name,rev,pace);const s=Math.max(0,lo);
 Object.assign(b,{s,pi:0,v:vStart,acc:0,stopIdx:b.geo.stopAt.length,laneCooldown:10000});
 t._placeBus(b);
 const seq=[],ctx={timeOfDay:8,weather:'clear',grip:1,player:{noHash:true,ped:true,x:b.x,z:b.z,h:0}};
 for(let i=0;i<300/dt;i++){
  ctx.player.x=b.x+150;ctx.player.z=b.z+150;
  const h=b.h,v=b.v;t.update(dt,ctx);
  assert(!t.cars.length&&!t.bikes.length&&!t.peds.length&&t.buses.length===1);
  seq.push({s:b.s,v:b.v,lat:wrap(b.h-h)*(v+b.v)*.5/dt,a:(b.v-v)/dt,edge:b.roadEdge});
  if(b.s>hi)break;
 }
 if (!recordStall) assert(seq.at(-1).s>=hi,`could not finish ${name} ${lo}`);
 return seq;
}
const rows=[];
function turn(name,rev,L,pace=5){
 const seq=sample(name,rev,L.s-95,L.sExit+10,pace);
 const b=seq.filter(a=>a.s>=L.s&&a.s<=L.sExit);
 assert(b.length>=10);
 let half=0;
 for(let i=9;i<b.length;i++)half=Math.max(half,Math.abs(b.slice(i-9,i+1).reduce((s,a)=>s+a.lat,0)/10));
 const entry=seq.find(a=>a.s>=L.s).v*3.6;
 return {name,rev,node:L.node,turn:L.tt,roads:city.edges[L.edge].name+'→'+city.edges[L.edgeOut].name,pace,
    entry:r(entry),len:r(L.sExit-L.s),atMinus20:r(seq.find(a=>a.s>=L.s-20).v*3.6),
    peak:r(Math.max(...b.map(a=>Math.abs(a.lat)))),half:r(half)};
}
for(const rev of [false,true]){
 const {b}=make('102路',rev);
 for(const L of b.geo.lines.filter(l=>l.tt!=='straight'))rows.push(turn('102路',rev,L));
}
assert.equal(rows.length,18);
const high=rows.find(a=>a.node===1290&&!a.rev), wide=rows.find(a=>a.node===143&&!a.rev);
const section=make('102路',false).b.geo.lines.find(l=>l.node===7154);
const styles=[1,5,10].map(p=>turn('102路',false,section,p));
// Two negative controls: a real continuous 70 km/h straight corridor plus the actual
// B4 motorway ramp sequence (not a fabricated circular track).
function corridor(name,lo,hi,rampStart) {
 const s=sample(name,false,lo,hi,5,0,true), passed100=s.filter(a=>a.s>lo+100);
 const core=rampStart==null?null:s.filter(a=>a.s>=rampStart+15), entry=rampStart==null?null:s.filter(a=>a.s>=rampStart-3&&a.s<=rampStart+15);
 const minV=points=>points?.length?r(Math.min(...points.map(a=>a.v))*3.6):null;
 const slow=entry?.reduce((a,b)=>!a||b.v<a.v?b:a,null);
 return {name,metres:r(hi-lo),completed:s.at(-1).s>=hi,travelled:r(s.at(-1).s-lo),seconds:r(s.length*dt),topKmh:r(Math.max(...s.map(a=>a.v))*3.6),
  finishKmh:r(s.at(-1).v*3.6),minAfter100:passed100.length?r(Math.min(...passed100.map(a=>a.v))*3.6):null,
  ...(core?{entryMinKmh:minV(entry),entryMinAt:slow?{edge:slow.edge,metresFromRamp:r(slow.s-rampStart)}:null,
   rampAfter15MinKmh:minV(core),noRollback:s.every((a,i)=>a.s>=(i?s[i-1].s:lo))}:{}),
  rampEdges:[...new Set(s.filter(a=>city.edges[a.edge]?.ramp).map(a=>a.edge))].length};
}
const fast=corridor('快1',12450,13050), rampG=make('B4',false).b.geo;
const lo=rampG.pts.find(a=>a.edge===17313).s, hi=rampG.pts.findLast(a=>a.edge===17326).s;
// Exact join endpoint, approached from the left (sample resets pi=0); not
// the first full ramp segment. Second run starts from rest on the ordinary road.
const ramp=corridor('B4',lo,hi,lo), approachRamp=corridor('B4',lo-160,hi,lo);
const sorted=rows.map(a=>a.half).sort((a,b)=>a-b);
const report={dt,mode:'fresh each run; no signals, pedestrians, stops or other traffic',rows,styles,fast,ramp,approachRamp,
 maxHalf:sorted.at(-1),p95Half:r(sorted[16]+.15*(sorted[17]-sorted[16])),maxInstant:Math.max(...rows.map(a=>a.peak))};
console.log(JSON.stringify(report,null,2));
if(arg('json'))writeFileSync(arg('json'),JSON.stringify(report,null,2));
if(process.argv.includes('--check')){
 // A lateral acceleration proxy, not a phone sensor measurement. Tolerances
 // allow meaningful driver/road differences rather than a global speed limit.
 assert(fast.completed&&fast.topKmh>52&&fast.minAfter100>42,'fast arterial keeps cruising');
 for (const run of [ramp,approachRamp])
   assert(run.completed&&run.rampEdges===14&&run.noRollback&&run.rampAfter15MinKmh>12,'B4 must clear every ramp edge without rolling back or stalling on the grade');
 assert(ramp.minAfter100>20 && approachRamp.entryMinKmh>2,'B4 restarts on seam; moving approach keeps rolling through the tight entrance');
 assert(report.maxHalf<2.15&&report.maxInstant<3.3,'lateral acceleration on 102');
 assert(high.atMinus20>high.entry+4&&wide.entry>high.entry+8,'before narrow turn and wide turn');
 assert(styles[2].entry>styles[0].entry+.4,'driver variety');
}
