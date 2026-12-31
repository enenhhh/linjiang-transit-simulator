import fs from 'node:fs';import assert from 'node:assert/strict';import{createHash}from'node:crypto';import{buildCitySteps}from '../src/city.js';import{installCorridor}from '../src/tram/ops.js';import{resolve}from 'node:path';import{pathToFileURL}from 'node:url';
import{CityFlow as BF}from '../src/flow_system.js';
import{attachMarket as BM}from '../src/taxi/flow.js';import{hydrateFlowNetwork}from '../src/flow_network.js';import{BusDepotOperations}from '../src/bus_depot_ops.js';import * as V from '../src/vehicles.js';
if(!process.argv[2])throw Error('usage: node tests/perf3115-hire-ledger.mjs <3114 source root>');
const base=resolve(process.argv[2]),{CityFlow:AF}=await import(pathToFileURL(resolve(base,'src/flow_system.js'))),{attachMarket:AM}=await import(pathToFileURL(resolve(base,'src/taxi/flow.js')));
const html=fs.readFileSync(resolve(base,'dist_single/index.html'),'utf8'),at=html.indexOf('{"seed":20261029,"routes":'),plan=JSON.parse(html.slice(at,html.indexOf("')",at)));
const reset=()=>{let rng=7331;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32)};reset();const it=buildCitySteps(20261029,false,{plan});let o;while(!(o=it.next()).done);const c=o.value;installCorridor(c);
const options={sync:true,timeScale:4,eventDay:'workday',startDate:'2026-12-31',tram:true,scale:1,weather:'clear'};
const template=new AF(c,options);await template.prepare(()=>Promise.resolve());console.log('network ready',template.net.services.length,template.demand.zones.length);
const copy=()=>hydrateFlowNetwork(structuredClone({stops:template.net.stops,services:template.net.services,walks:template.net.walks}));
const cpu=process.threadCpuUsage,elapsed=t=>{const r=process.threadCpuUsage(t);return (r.user+r.system)/1000};
function stat(a){const v=[...a].sort((x,y)=>x-y),n=v.length;return{n,mean:v.reduce((s,x)=>s+x,0)/n,p50:v[Math.ceil(n*.5)-1],p95:v[Math.ceil(n*.95)-1],p99:v[Math.ceil(n*.99)-1],max:v.at(-1),gt20:v.filter(x=>x>20).length,gt50:v.filter(x=>x>50).length,sum:v.reduce((s,x)=>s+x,0)}}
const seconds=+(process.env.SECONDS_TO_TEST||90),results=[];
async function run(F,M,label){
 reset();const f=new F(c,{...options,net:copy(),catchments:template.demand.catchments});await f.prepare(()=>Promise.resolve());
 f.bindBusOps(new BusDepotOperations(c,c.busDepots||c.depots||[],V,4),false);
 const market=M(f,{scale:4,weather:'clear'}),road=market.roads;
 const offers=[],paths=[],active=[];let context;
 const of=market.offer;market.offer=function(g,...args){const t=cpu(),prev=context,record=context={id:g.id,demandId:g.demandId,paths:0,cold:0,pathMs:0,maxPathMs:0};try{return of.call(this,g,...args)}finally{record.ms=elapsed(t);offers.push(record);context=prev}};
 const fn=road.path;road.path=function(a,b,...args){const t=cpu(),solved=road.solved;try{return fn.call(this,a,b,...args)}finally{const ms=elapsed(t),cold=road.solved!==solved;paths.push({ms,cold});if(context){context.paths++;context.cold+=+cold;context.pathMs+=ms;context.maxPathMs=Math.max(context.maxPathMs,ms)}}};
 f._warmActive=true;
 const t=cpu(),start=8*3600-seconds;f._start(start);f.advanceTo(8*3600);f._warmActive=false;const work=elapsed(t);
 const s=f.snapshot(),l=s.live;
 assert.equal(l.generated,['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((a,k)=>a+(l[k]||0),0));market.check();
 function signature(){const active=[...market.active.values()].map(o=>[o.id,o.rider,o.n,o.state,o.kind,o.driver?.id,o.a.edge,o.a.dir,o.a.s,o.b.edge,o.b.dir,o.b.s,o.route,o.pickup,o.eta,o.remaining,o.charge,o.created,o.readyAt,o.deadline]);
  return{s:[s.live,s.stops,s.vehicles,s.lines,s.directions,s.hours,s.transfers,s.completedTransfers,s.abandonReasons],market:market.summary(),active,drivers:[...market.drivers.values()].map(d=>[d.id,d.kind,d.online,d.pos.edge,d.pos.dir,d.pos.s,d.current?.id,d.next?.id,d.offer?.id]),offerKeys:offers.map(({id,demandId,paths,cold})=>[id,demandId,paths,cold])};
 }
 const signatureData=signature(),digest=createHash('sha256').update(JSON.stringify(signatureData)).digest('hex');
 const result={label,seconds,work,live:l,market:market.summary(),offers:stat(offers.map(o=>o.ms)),offerPaths:stat(offers.map(o=>o.pathMs)),calls:stat(paths.map(o=>o.ms)),cold:stat(paths.filter(o=>o.cold).map(o=>o.ms)),worstOffers:[...offers].sort((a,b)=>b.ms-a.ms).slice(0,8),digest};
 console.log(JSON.stringify(result));return{result,signatureData};
}
const first=await run(AF,AM,'old'),second=await run(BF,BM,'new');
assert.deepEqual(first.signatureData,second.signatureData);console.log('PASS identical full passenger/driver/order ledger and assignment/routes');
if(process.env.OUT)fs.writeFileSync(process.env.OUT,JSON.stringify([first.result,second.result],null,2));
