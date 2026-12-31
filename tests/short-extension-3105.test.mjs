import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCitySteps } from '../src/city.js';
import { BusDepotOperations } from '../src/bus_depot_ops.js';
import { buildFlowNetworkData } from '../src/flow_network.js';
import * as V from '../src/vehicles.js';
import { SHORT_BUS_EXTENSIONS } from '../src/baked/short_bus_extensions.js';
import { busHeadway } from '../src/bus_service.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { zoneBerth } from '../src/stop_zones.js';
import { applyBusDrivingProfile } from '../src/bus_driving.js';
const r=(fs.existsSync('dist_single/index.html')?fs.readFileSync('dist_single/index.html','utf8'):''),at=r.indexOf('{"seed":20261029,"routes":'),plan=process.env.PLAN?JSON.parse(fs.readFileSync(process.env.PLAN,'utf8')):at<0?null:JSON.parse(r.slice(at,r.indexOf("')",at)));
const it=buildCitySteps(20261029,false,{plan});let q;do{q=it.next()}while(!q.done);const c=q.value;
assert.equal(c.lines.length,206);assert.equal(c.stops.length,2821);
console.log('extensions',c.shortBusExtensions);
const o=new BusDepotOperations(c,c.busDepots,V,4);
const terminalCollisions=[];
const net=buildFlowNetworkData(c);
for(const row of SHORT_BUS_EXTENSIONS){
 const l=c.lines[row.id];assert.deepEqual(l.stops,row.stops[0]);assert.deepEqual(l.stopsBack,row.stops[1]);assert.equal(busHeadway(l,12,1),row.base);
 const roster=o.roster.filter(v=>v.lineId===l.id);
 const p=o.plans.filter(p=>p.line===l);assert.equal(p.length,2);console.log('allocation detail',l.name,p.map(q=>({n:q.assignment.length,table:q.table.length,assigned:q.assignment.filter(Boolean).length,turn:q.turnLength,end:q.end.name})));assert.ok(p.every(q=>q.table.every((_,i)=>{const a=o.trip(q,0,i);return a.vehicle&&a.plan===q&&Number.isFinite(a.departure)})&&Number.isFinite(q.turnLength)));assert.ok(p.find(q=>q.end.id===row.target)?.turnLength<1450);
 for(const q of p){const peers=o.plans.filter(x=>x.line!==l&&x.start.id===q.start.id);for(const y of peers){const other=new Set(y.table);const conflict=q.table.filter(t=>other.has(t));if(conflict.length&&Math.abs(zoneBerth(c,q.start,l.id)-zoneBerth(c,q.start,y.line.id))<13)terminalCollisions.push({line:l.name,stop:q.start.name,other:y.line.name,simultaneous:conflict.length})}}
 const s=net.services.filter(s=>s.mode==='bus'&&s.line===l.id);assert.equal(s.length,2);assert.ok(s.every(s=>s.stops.length===(s.dir===1?l.stops.length:l.stopsBack.length)));
 console.log(l.name,{types:[...new Set(roster.map(v=>v.typeKey))],trips:p.map(q=>q.table.length),directions:p.map(q=>({start:q.start.name,end:q.end.name,turn:q.turnLength})),peak:busHeadway(l,8,1),base:busHeadway(l,12,1),roster:roster.length,parking:[...new Set(roster.map(v=>v.depot.name))]});
}
const slots=new Map();
for(const v of o.roster){const x=o.outdoor.get(v.depot.id).get(v.fleetId);assert.ok(x);const key=v.depot.id+':'+x.bayIndex;assert.ok(!slots.has(key),key);slots.set(key,v)}
for(const d of c.busDepots){assert.ok((o.outdoor.get(d.id)?.size||0)<=d.bays.filter(b=>b.index!==d.guestBayIndex&&b.row+1<5+(d.extraRows||0)).length);}
assert.deepEqual(terminalCollisions,[]);
console.log('same-second overlapping terminal departures',terminalCollisions);
console.log('all actual roster',o.roster.length,'unique parked bays',slots.size);
// Formal merge: widened routes must not reuse pre-extension peaks or the old
// compact identity; the two new community vehicles and legitimate existing
// 8m reserves must still be accounted for in the same physical roster.
assert(o.compactSlots.every(s=>!s.p.line.shortExtension&&!s.last.line.shortExtension&&s.p.line.type!=='brt'));
const mix=o.roster.filter(v=>v.compactPilot);
assert.deepEqual(mix.map(v=>c.lines[v.lineId].name).sort(),['社区24','社区31']);
assert.equal(mix.length,2);assert(mix.every(v=>v.typeKey==='city_electric_6m'));
const sixSlots=o.compactSlots.filter(s=>s.v),eightSlots=o.compactSlots.filter(s=>s.v8);
assert.equal(sixSlots.length,11);assert.equal(eightSlots.length,16);
assert(eightSlots.every(s=>s.v8.typeKey==='b8'&&s.v8.depot.id===s.normal.depot.id));
for(const row of SHORT_BUS_EXTENSIONS)for(const q of o.plans.filter(p=>p.line.id===row.id))for(let i=0;i<q.table.length;i++)assert.ok(['e12','b12','h12'].includes(o.trip(q,0,i).vehicle.typeKey)||['138路','40路'].includes(row.name)&&['e10','b10'].includes(o.trip(q,0,i).vehicle.typeKey));
console.log('3104 compact roster preserved',JSON.stringify({registered:o.roster.length,parking:slots.size,small:mix.map(v=>v.fleetId),six:sixSlots.length,eight:eightSlots.length,loanLines:[...new Set(eightSlots.map(s=>s.p.line.name))],extended:o.compactSlots.filter(s=>s.p.line.shortExtension).length}));


if(process.argv.includes('--drive')){
 const bare=Object.assign(Object.create(c),{busDepots:[],depots:[]});
 const t=new Traffic(null,bare,new SignalSystem(bare),{maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,passengerRate:0});
 const dt=t._dt=.08, runs=[];
 for(const row of SHORT_BUS_EXTENSIONS)for(const rev of [false,true]){
  const l=c.lines[row.id],b=t._addBus(l,rev,1);applyBusDrivingProfile(b,{high:1});
  runs.push({b,ids:rev?l.stopsBack:l.stops,seen:[],ctx:{timeOfDay:8,weather:'clear',grip:1}});t.buses.length=0;
 }
 for(let k=0;k<60000&&!runs.every(q=>q.done);k++){
  t.time+=dt;t.signals.update(dt);
  for(const q of runs){if(q.done)continue;const b=q.b;t.buses[0]=b;t._updateBus(b,dt,q.ctx);
   if(b.state==='dwell'&&b.curStop!==q.seen.at(-1))q.seen.push(b.curStop);
   q.done=b.state==='layover';
  }
 }
 const failures=[];for(const q of runs){if(!q.done||q.seen.join()!==q.ids.join())failures.push({name:q.b.line.name,rev:q.b.rev,seen:q.seen,ids:q.ids,at:q.b.s,state:q.b.state})}
 console.log('isolated actual signal driving',runs.map(q=>({name:q.b.line.name,rev:q.b.rev,visited:q.seen.length,total:q.ids.length,done:q.done})));
 assert.deepEqual(failures,[]);
}
