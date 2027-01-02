import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
import {buildCitySteps} from '../src/city.js';import {SignalSystem} from '../src/signals.js';import {installCorridor,limits,stops,createTrain} from '../src/tram/ops.js';import {renew,restriction} from '../src/tram/priority.js';import {getTurnExits} from '../src/lane_rules.js';
const dir=process.argv[2];if(!dir)throw Error('provide formal 0202 source');
const Base=(await import(pathToFileURL(path.join(dir,'src/signals.js')))).SignalSystem,baseRenew=(await import(pathToFileURL(path.join(dir,'src/tram/priority.js')))).renew;
const html=fs.readFileSync(new URL('../dist_single/index.html',import.meta.url),'utf8'),at=html.indexOf('{"seed":20261029,"routes":');
const plan=JSON.parse(html.slice(at,html.indexOf("')",at))),it=buildCitySteps(20261029,false,{plan});let q;while(!(q=it.next()).done);
const city=q.value;installCorridor(city);
const old=new Base(city,7331),fresh=new SignalSystem(city,7331);old.tramLocks=new Map();fresh.tramLocks=new Map();
let tspChecks=0,sites=0,railOnly=0,railOnlyMovements=0,railOnlyPed=0,groups=0,checked=0,unchanged=0,strictYellowRed=0,guard=0,ped=0,offsets=0,releaseChecks=0;const differences=[];
for(const gate of limits.filter(g=>g.node!==1299)){
 const node=gate.node,nd=city.nodes[node],oi=old.nodes.get(node),ni=fresh.nodes.get(node);if(!oi){
  railOnly++;assert.equal(ni,undefined);
  const r=Math.max(gate.turn?36:23,nd.surfaceRadius||0);
  for(const d of [-1,1]){
   old.tramLocks.clear();fresh.tramLocks.clear();old.time=fresh.time=0;
   const t=createTrain(d===1?0:18,d,true,1);Object.assign(t,{s:gate.s-d*120,dir:d,phase:'run',door:0});
   const a={since:0},b={since:0};old.tramLocks.set(node,a);fresh.tramLocks.set(node,b);
   for(const [age,progress] of [[0,-120],[3,-80],[25,10],[36,90]]){
    t.s=gate.s+d*progress;baseRenew(a,t,city,gate,r,age);renew(b,t,city,gate,r,age,fresh);old.update(1/60);fresh.update(1/60);
    for(const eid of nd.edges){
     const e=city.edges[eid];for(const turn of new Set(getTurnExits(city,e,e.b===node?1:-1).map(x=>x.turn))){
      const x=old.rawState(node,eid,turn),y=fresh.rawState(node,eid,turn);assert.equal(x?.color,y?.color);assert.equal(x?.allowRedRight,y?.allowRedRight);assert.equal(!!x?.tram,!!y?.tram);
      if(y?.tram)assert.equal(fresh.getState(node,eid,turn).remain,null);railOnlyMovements++;
     }
     const x=old.pedState(node,eid),y=fresh.pedState(node,eid);assert.equal(x?.walk,y?.walk);assert.equal(x?.remain,y?.remain);railOnlyPed++;
    }
   }
  }
  continue;
 }sites++;
 const info=oi,edges=nd.edges;const orig=info.offset;
 const sample=[0,info.gA-.3,info.gA+info.Y-.3,info.gA+info.Y+info.R+.3,info.gA+info.Y+info.R+info.gB-.3,info.cycle-.3];
 for(const dir of [-1,1])for(const phase of sample){
  groups++; old.tramLocks.clear();fresh.tramLocks.clear();old.time=fresh.time=((phase-orig+info.cycle)%info.cycle);ni.offset=orig;fresh._railRoad?.clear();
  const t=createTrain(dir===1?0:18,dir,true,1);Object.assign(t,{s:gate.s-dir*120,dir,phase:'run',door:0,stopped:-1});
  const a={since:0},b={since:0},radius=Math.max(gate.turn?36:23,nd.surfaceRadius||0);old.tramLocks.set(node,a);fresh.tramLocks.set(node,b);
  for(const sec of [0,.5,1.5,2.5,2.7,5,12,26]){
   const now=((phase-orig+info.cycle)%info.cycle)+sec;old.time=fresh.time=now;const delta=1/60;
   t.s=gate.s-dir*(120-sec*4);baseRenew(a,t,city,gate,radius,sec);renew(b,t,city,gate,radius,sec,fresh);
   old.update(delta);fresh.update(delta);assert.equal(ni.offset,oi.offset);assert(!fresh._railRoad?.has(node));
   offsets++;
   for(const eid of edges){
    const e=city.edges[eid],turns=new Set(getTurnExits(city,e,e.b===node?1:-1).map(x=>x.turn));
    for(const turn of turns){
     const o=old.rawState(node,eid,turn),n=fresh.rawState(node,eid,turn),r=restriction(b,eid,turn);checked++;
     assert.equal(o?.color==='green',n?.color==='green');assert.equal(o?.allowRedRight,n?.allowRedRight);assert.equal(!!o?.tram,!!n?.tram);
     if(o?.color===n?.color)unchanged++;else{assert(o?.color==='yellow'&&n?.color==='red');strictYellowRed++;if(differences.length<8)differences.push({node,eid,turn,phase,sec,old:o.color,new:n.color})}
     if(r)assert.notEqual(n.color,'green');if(n?.tram&&n.color==='red'){assert.equal(fresh.getState(node,eid,turn).remain,null);guard++;}
    }
    const po=old.pedState(node,eid),pn=fresh.pedState(node,eid);assert.equal(pn?.walk,po?.walk);assert.equal(pn?.remain,po?.remain);ped++;
   }
  }
  old.tramLocks.clear();fresh.tramLocks.clear();old.update(1/60);fresh.update(1/60);
  for(const eid of edges)for(const turn of ['straight','left','right','uturn']){assert.deepEqual(fresh.rawState(node,eid,turn),old.rawState(node,eid,turn));releaseChecks++;}
 }
 // Preserve the ordinary bus TSP policy on compatible directions at
 // every other signalized T1 junction, including while a real claim exists.
 for(const group of ['A','B']){
  const eid=[...info.groups].find(a=>a[1]===group)?.[0];if(eid===undefined)continue;
  old.tramLocks.clear();fresh.tramLocks.clear();oi.offset=ni.offset=orig;delete oi.tspAt;delete ni.tspAt;
  old.time=fresh.time=((group==='A'?5:info.gA+info.Y+info.R+5)-orig+info.cycle)%info.cycle;
  const t=createTrain(0,1,true,1);Object.assign(t,{s:gate.s-120,dir:1,phase:'run',door:0});const a={since:0},b={since:0};
  old.tramLocks.set(node,a);fresh.tramLocks.set(node,b);const radius=Math.max(gate.turn?36:23,nd.surfaceRadius||0);baseRenew(a,t,city,gate,radius,0);renew(b,t,city,gate,radius,0,fresh);
  assert.equal(fresh.extendGreen(node,eid,2,12),old.extendGreen(node,eid,2,12));assert.equal(ni.offset,oi.offset);tspChecks++;
 }
 oi.offset=ni.offset=orig;delete oi.tspAt;delete ni.tspAt;
}
console.log(JSON.stringify({sites,tspChecks,railOnly,railOnlyMovements,railOnlyPed,groups,checked,unchanged,strictYellowRed,unknownConflictingRed:guard,ped,offsets,releaseChecks,differences},null,2));
