// Unthrottled 24 game hours on the shipped map, using the same engine and timetables as the remote-city layer.
// Not real-device FPS and not a full day of 3D traffic physics. Reproduce: node --expose-gc tests/flow-city-day.mjs
import {createHash} from 'node:crypto';import fs from 'node:fs';import assert from 'node:assert/strict';
import {CityFlow} from '../src/flow_system.js';import {buildCity} from '../src/city.js';import {BusDepotOperations} from '../src/bus_depot_ops.js';import {BUS_TYPES,busTypeForLine,busFleetForLine} from '../src/vehicles.js';
const sourceVersion=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
const numDays=Math.max(1,Number(process.env.FLOW_DAYS)||1);const start=performance.now(),c=buildCity();const f=new CityFlow(c,{sync:true,seed:102,startDate:'2026-12-17'});
f.bindBusOps(new BusDepotOperations(c,c.busDepots||c.depots||[],{BUS_TYPES,busTypeForLine,busFleetForLine},4));f.advanceTo(0);const byHour=[];const startSim=performance.now();let peakWait=0;const dayReports=[];const m=x=>Math.round(x*100)/100;
for(let h=1;h<=24*numDays;h++){const t=h%24===0?h*3600-.001:h*3600;
 f.advanceTo(t);const s=f.snapshot(),l=s.live;assert.equal(l.generated,l.planning+l.walking+l.waiting+l.bus+l.metro+l.completed+l.abandoned);
 assert.equal(s.waiting,s.stops.reduce((v,p)=>v+p.waiting,0));assert.equal(s.onboardBus+s.onboardMetro,s.vehicles.reduce((v,p)=>v+p.onboard,0));assert.equal(s.boardings,s.hours.reduce((n,p)=>n+p.boardings,0));
 // Exact hourly aggregate state for every station, line, direction, vehicle,
 // transfer group and hour of operation, not only totals or ranked samples.
 // This is deliberately not represented as each logical passenger's itinerary.
 const publicDigest=createHash('sha256').update(JSON.stringify([s.stops,s.vehicles,s.lines,s.directions,s.hours,s.transfers,s.completedTransfers,s.abandonReasons,s.live])).digest('hex');
 global.gc?.();peakWait=Math.max(peakWait,l.waiting);
 byHour.push({h,publicDigest,generated:l.generated,boardings:s.boardings,waiting:l.waiting,onBus:l.bus,onMetro:l.metro,completed:l.completed,abandoned:l.abandoned,runs:f.runs.size,queueKeys:f.q.size,heap:f.heap.a.length,heapMiB:m(process.memoryUsage().heapUsed/(1024**2)),elapsedSec:m((performance.now()-startSim)/1000)});
 if(h%24===0){const groups=s.completedTransfers,transferBoardings=Object.values(groups).reduce((a,b)=>a+b,0);dayReports.push({day:h/24,counts:{...s.live},boardings:s.boardings,uniqueFirstBoardings:s.boardings-transferBoardings,completedTransfers:groups,abandonReasons:s.abandonReasons,denied:s.denied,meanWait:s.meanWait,short:s.lines.find(p=>p.name==='102路'),long:s.lines.find(p=>p.name==='3路'),peakDirection:[...s.directions].sort((a,b)=>b.boardings-a.boardings).slice(0,8)});}
 console.log(JSON.stringify(byHour.at(-1)));}
const s=f.snapshot();const line102=c.lines.find(p=>p.name==='102路'),byLength=c.lines.filter(l=>!l.loop&&l.type!=='night').map(l=>[l,l.legs?.reduce((n,q)=>n+(c.edges[q.edge]?.length??0),0)||0]).sort((a,b)=>b[1]-a[1]);
const short=s.lines.find(l=>l.id==='bus:'+line102.id),long=s.lines.find(l=>l.id==='bus:'+byLength[0][0].id);
const out={scenario:'2026-12-17, seed=102, active checkout city/timetables, far-field aggregate operation; not handset FPS',sourceVersion,hours:byHour,dayReports,peakWait,day:{...s.live,boardings:s.boardings,denied:s.denied,deniedEvents:s.deniedEvents,meanWait:s.meanWait,transfers:s.transfers,abandonReasons:s.abandonReasons},planner:f.net.stats,short:{...short,stops:line102.stops.length},long:{...long,stops:byLength[0][0].stops.length,lengthM:byLength[0][1]},totalWallSec:m((performance.now()-start)/1000)};
fs.mkdirSync('tests/artifacts',{recursive:true});fs.writeFileSync('tests/artifacts/flow-city-day.json',JSON.stringify(out,null,2));console.log('FULL DAY PASS',JSON.stringify(out.day));
