import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {buildCity} from '../src/city.js';
import {busTimetable} from '../src/bus_service.js';
import {createFlowNetwork,hydrateFlowNetwork,busServiceId,metroServiceId,busStopId,metroStopId} from '../src/flow_network.js';
import {AIRPORT_FAST_NAMES} from '../src/metro/airport10.js';
const close=(x,y)=>assert(Math.abs(x-y)<.0001);
const sn=(id,mode,x)=>({id,mode,x,z:0,name:id});
const sv=(id,mode,stops,travelSec,departures,opts={})=>({id,mode,line:id,dir:1,stops,travelSec,departures,capacity:100,seats:30,fare:2,...opts});
const table=Array.from({length:200},(_,i)=>8*3600+i*60),newTable=Array.from({length:200},(_,i)=>8*3600+i*60+30);
const fixture={stops:['a','b','c','d','e','f','g'].map((s,i)=>sn(s,i<3||i===6?'bus':'metro',i*300)),services:[
  sv('b1','bus',['a','b'],[91],table),
  sv('b2','bus',['b','c'],[83],newTable),
  sv('m1','metro',['d','e'],[55],newTable),sv('m2','metro',['e','f'],[77],table),
  sv('b3','bus',['g','a'],[85],table)
],walks:[{from:'c',to:'d',m:90,sec:100,kind:'entrance'},{from:'f',to:'g',m:70,sec:64,kind:'entrance'}]};
const n=hydrateFlowNetwork(structuredClone(fixture));
const route=(o,d,p={},ctx={})=>n.plan(o,d,p,{nowSec:8*3600,...ctx});
for(const [from,to,ids] of [['a','c',['b1','b2']],['b','e',['b2','m1']],['d','f',['m1','m2']],['e','a',['m2','b3']]]){
  const path=route(from,to);assert.deepEqual(path.map(l=>l.service),ids);assert(path.every(l=>l.alightIndex>l.boardIndex));
}
assert.equal(route('b','e',{maxWalkM:89}),null);
assert.equal(route('a','c',{}, {avoidService:'b2'}),null);
assert.equal(route('a','b',{}, {nowSec:23*3600}),null);
assert.equal(route('a','c',{maxTransfers:0}),null);
const shortExit=route('b','d');assert.equal(shortExit.at(-1).to,'c');assert.equal(shortExit.at(-1).destination,'d');assert.equal(shortExit.at(-1).egressSec,100);
assert.equal(route('b','d',{maxWalkM:60}),null);
const at=route('a','b',{}, {nowSec:8*3600+20});close(at[0].waitSec,40);
assert.equal(at[0].walkM,0);assert.equal(route('a','b',{}, {nowSec:8*3600+30})[0].waitSec,30);
assert(n.stats.hits>0);
const prev=hydrateFlowNetwork({stops:[sn('x','bus',0),sn('y','bus',5)],walks:[],services:[sv('night','bus',['x','y'],[50],[24*3600+600])]});
assert.equal(prev.plan('x','y',{maxWaitSec:301},{nowSec:300})[0].waitSec,300);
const pre=hydrateFlowNetwork({stops:[sn('x','bus',0),sn('y','bus',5),sn('z','bus',12)],walks:[],services:[
  sv('cheap','bus',['x','y','z'],[180,205],table,{fare:1}),sv('express','bus',['x','z'],[300],table,{fare:4})
]});
assert.equal(pre.plan('x','z',{fareWeight:0},{nowSec:8*3600})[0].service,'express');
assert.equal(pre.plan('x','z',{fareWeight:150},{nowSec:8*3600})[0].service,'cheap');
assert.equal(pre.plan('x','z',{fareWeight:0,crowdWeight:1.3},{nowSec:8*3600,crowding:{express:1.2}})[0].service,'cheap');
const fares=hydrateFlowNetwork({stops:['x','y','z'].map((id,i)=>sn(id,'metro',i*5000)),walks:[],services:[
  sv('mA','metro',['x','y'],[100],table,{distances:[5000]}),sv('mB','metro',['y','z'],[100],table,{distances:[5000]})]});
const paid=fares.plan('x','z',{},{nowSec:28800});assert.equal(paid.reduce((a,l)=>a+l.fareYuan,0),3);
assert(n.stats.treeHits>0);
const oldHits=n.stats.templateHits;route('a','c',{fareWeight:77,waitWeight:1.27});assert(n.stats.templateHits>oldHits);assert(n.stats.templatesRevalidated>0);
const city=buildCity(),st=performance.now(),net=createFlowNetwork(city),buildMs=performance.now()-st;
const counts={stops:net.stops.length,services:net.services.length,walkEdges:net.walks.length,serviceDepartures:net.services.reduce((v,s)=>v+s.departures.length,0)};
assert.equal(city.lines.length,206);assert.equal(city.metro.lines.length,13);
assert.equal(net.stops.filter(s=>s.mode==='metro').length,134);
for(const s of net.services){
  assert.equal(s.travelSec.length,s.stops.length-1,s.id);assert.equal(s.arrivals.length,s.stops.length);assert(s.seats>0&&s.seats<s.capacity);
  assert(s.departures.every((v,i)=>!i||v>=s.departures[i-1]),'ascending timetable');
  if(s.mode==='bus')assert.deepEqual(s.departures,busTimetable(city.lines[s.line],s.dir<0));
  assert(s.stops.every(id=>net.stopById.has(id)));assert(s.arrivals.every((t,k)=>!k||t>s.arrivals[k-1]));
  if(s.loop)assert.equal(s.stops[0],s.stops.at(-1));
}
for(const dir of [1,-1]){
  const fast=net.serviceById.get(metroServiceId(10,dir,true)),local=net.serviceById.get(metroServiceId(10,dir));
  const names=fast.stops.map(id=>net.stopById.get(id).name);assert.deepEqual(names,dir===1?AIRPORT_FAST_NAMES:[...AIRPORT_FAST_NAMES].reverse());
  assert.equal(local.stops.length,21);assert.equal(fast.stops.length,6);
}
for(const w of net.walks.filter(w=>w.kind==='entrance')){
  const st=net.stopById.get(w.from.startsWith('metro:')?w.from:w.to);
  assert(city.metro.stations[st.rawId].entrances.some(e=>e.label===w.label&&!e.closed));
}
const aa=city.lines.find(l=>l.name==='102路');const fs=net.serviceById.get(busServiceId(aa.id)),rs=net.serviceById.get(busServiceId(aa.id,true));
assert.deepEqual(fs.stops,aa.stops.map(busStopId));assert.deepEqual(rs.stops,aa.stopsBack.map(busStopId));
const sec=8*3600,od=(i,k)=>net.stops[(i*k+11)%net.stops.length].id;
const samples=[],probes=[],actualTypes={},examples=[],long=net.services.filter(s=>s.mode==='bus').sort((a,b)=>b.travelSec.length-a.travelSec.length)[0];
for(const [a,b,now] of [[fs.stops[0],fs.stops.at(-1),sec],[long.stops[0],long.stops.at(-1),sec],[metroStopId(0),metroStopId(115),24*3600+1800],
  ...Array.from({length:160},(_,i)=>[od(i+1,79),od(i+30,47),sec])]){
  if(a===b)continue;const t=performance.now(),path=net.plan(a,b,{maxWaitSec:1800},{nowSec:now});const dt=performance.now()-t;if(samples.length<3)probes.push({from:a,to:b,timeSec:now,routeTimeMs:dt,legs:path?.length??0});samples.push(dt);
  if(path){
    assert.equal(path.at(-1).destination??path.at(-1).to,b);
    for(let i=0;i<path.length;i++){const l=path[i],s=net.serviceById.get(l.service);assert.equal(s.stops[l.boardIndex],l.from);assert.equal(s.stops[l.alightIndex],l.to);
      if(i){let pair=path[i-1].mode+'>'+l.mode;if(!(pair in actualTypes))examples.push({type:pair,route:path.map(x=>net.serviceById.get(x.service).name),origin:net.stopById.get(a).name,destination:net.stopById.get(b).name});actualTypes[pair]=(actualTypes[pair]||0)+1}}
  }
}
assert.equal(Object.keys(actualTypes).length,4);
const sorted=samples.toSorted?samples.toSorted((a,b)=>a-b):[...samples].sort((a,b)=>a-b);
console.log(JSON.stringify({counts,buildMs,route102:[fs.name,fs.stops.length],longestByStops:[long.name,long.stops.length],actualTypes,examples,probes,
  search:{count:samples.length,meanMs:samples.reduce((x,y)=>x+y,0)/samples.length,p95Ms:sorted[Math.floor(.95*sorted.length)],maxMs:sorted.at(-1)},cache:n.stats},null,2));
// Browser Worker parity check (no performance claim for 3D). Optional for CI without Chromium.
// CHROMIUM_PATH=/usr/bin/chromium node tests/flow-network.test.mjs --browser
if(process.argv.includes('--browser')){
  const {chromium}=await import('playwright'),{createServer}=await import('node:http'),{readFile}=await import('node:fs/promises');
  const modules=['flow_route_worker.js','flow_choice.js','flow_router.js','metro/fare.js'],sources=new Map();
  for(const key of modules)sources.set('/src/'+key,await readFile(new URL('../src/'+key,import.meta.url)));
  const srv=createServer((req,res)=>{if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!DOCTYPE html><title>Passenger routing worker test</title>');return}
    if(!sources.has(req.url)){res.statusCode=404;res.end();return}res.setHeader('Content-Type','text/javascript');res.end(sources.get(req.url));});
  await new Promise((resolve,reject)=>srv.listen(0,'127.0.0.1',resolve).on('error',reject));
  let browser;try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-gpu']});const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+srv.address().port+'/');
    const jobs=Array.from({length:80},(_,i)=>[i,{from:od(i+1,79),to:od(i+30,47),profile:{maxWaitSec:1800},access:0,egress:0},null]);
    const result=await page.evaluate(async ({data,jobs,now})=>{
      const w=new Worker('/src/flow_route_worker.js',{type:'module'});w.postMessage({network:data});
      let callbacks=0,run=true;function animate(){if(run){callbacks++;requestAnimationFrame(animate)}}requestAnimationFrame(animate);
      const t=performance.now();const results=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('worker timeout')),60000);
        w.onmessage=({data})=>{clearTimeout(timer);if(data.error)reject(Error(data.error));else resolve(data.results)};
        w.onerror=e=>{clearTimeout(timer);reject(Error(e.message))};w.postMessage({jobs,now,crowding:{}});});run=false;w.terminate();
      return {results,callbacks,ms:performance.now()-t};
    },{data:{stops:net.stops,services:net.services,walks:net.walks},jobs,now:sec});
    let routes=0;for(const [id,choice] of result.results){const [i,{from:a,to:b,profile:p}]=jobs[id];assert.equal(i,id);const path=choice.legs??null;
      const expected=net.plan(a,b,p,{nowSec:sec});assert.deepEqual(path?.map(l=>[l.service,l.from,l.to])??null,expected?.map(l=>[l.service,l.from,l.to])??null);if(path)routes++;}
    assert.equal(result.results.length,jobs.length);assert(result.callbacks>0);console.log('Chromium Worker:',JSON.stringify({queries:jobs.length,found:routes,exactNodeParity:jobs.length,rAFWhileWorkerRan:result.callbacks,elapsedMs:result.ms}));
  }finally{await browser?.close();await new Promise(r=>srv.close(r))}
}
