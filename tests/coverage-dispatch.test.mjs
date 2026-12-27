import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { defaults } from '../src/settings.js';
import { predictStopArrivals } from '../src/arrival_board.js';
import { lineInService,serviceText } from '../src/bus_fit.js';
import {baseCount,serviceCount,additions,fixedPhaseFixture} from './coverage-fixture.mjs';
// 逐站校验叫车、到站牌和车头终点，另对每个新方向分别抽取 16 个发车相位。
const c=buildCity(), {stops}=c, signals=new SignalSystem(c);
const actual = new Traffic(null,c,signals,{...defaults});
// 有场站版叫车先排班，不能把回执当作已经在途中行驶的公交车。
const t=new Traffic(null,fixedPhaseFixture(c),signals,{...defaults});
for(const p of t._busPlan) if(!p.line.pilotExpress)p.phase=((2*p.line.id+Number(p.rev))*.61803398875)%1;
const plans=t._busPlan.filter(p=>p.line.id>=baseCount && p.line.id<serviceCount);
assert.equal(plans.length,2*additions.length);
let offered=0, denied=0;
for(const p of plans){
 const {line,rev}=p,ids=rev?line.stopsBack:line.stops;
 assert.equal(serviceText(line),'05:30-23:30');
 for(const h of [8,23]){
   for(const id of ids.slice(0,-1)){
     const ticket=actual.callBus(line.id,id,420,h);
     assert(ticket?.queued && ticket.rev===rev && ticket.fleetId,line.name+' '+id);
     const [extra]=actual._opsExtras.values();
     assert.equal(extra.calledStopId,id);
     assert.equal(extra.plan.end.id,ids.at(-1));
     assert.equal(extra.vehicle.fleetId,ticket.fleetId);
     actual._opsExtras.clear();
     t.buses.length=0; const b=t.callBus(line.id,id,420,h);
     assert(b,line.name+' '+id);assert.equal(b.rev,rev);assert.equal(b.calledStopId,id);
     const dest=stops[ids.at(-1)].name;
     assert.equal(t._busDisplay(b).destination,dest);
     const row=predictStopArrivals(c,[b]).get(id)?.[0];
     assert(row && row.lineId===line.id && row.destination===dest && Number.isFinite(row.eta),line.name+' '+id);
     offered++;
   }
   assert.equal(actual.callBus(line.id,ids.at(-1),420,h),null);
   assert.equal(t.callBus(line.id,ids.at(-1),420,h),null);denied++;
 }
 for(const h of [5.499,23.5]){
  assert.equal(actual.callBus(line.id,ids[1],420,h),null);
  assert.equal(t.callBus(line.id,ids[1],420,h),null);denied++;
 }
}
console.log('Tested boarding & destination displays',offered,'Denied off-hours/terminal requests',denied);
for(const h of [8,23]){
 const stats={hour:h, observed:0, coldRuns:0, warmRuns:0, peak:0, capped:0, vehicles:0, newBuses:0};
 for(const p of plans){
  const {line,rev}=p,ids=rev?line.stopsBack:line.stops;
  const m=stops[ids[Math.floor(ids.length/2)]], hw=t.busHeadway(line,h,rev);
  let found=false;
  const pl={x:m.x,z:m.z,h:0};
  for(let i=0;i<16;i++){
    t.buses.length=0;t._tripSeen.clear();t._dispInit=false;t._dispT=0;t._busClock=1100+line.id*9+hw*i/16;
    t._dispatchBuses(0,pl,h); stats.coldRuns++;
    for(let k=0;k<4;k++){
      t._dispatchBuses(1.25,pl,h);stats.warmRuns++;
      const n=t.buses.length;
      assert(n<=defaults.maxBuses);
      assert.equal(new Set(t.buses.map(b=>b.tripKey)).size,n);
      assert(t.buses.every(b=>lineInService(b.line,h)&&Number.isFinite(b.x+b.z)));
      found ||= t.buses.some(b=>b.lineId===line.id && b.rev===rev);
      stats.peak=Math.max(stats.peak,n);
      stats.capped+=Number(n===defaults.maxBuses);
      stats.vehicles+=n;stats.newBuses+=t.buses.filter(b=>b.lineId>=baseCount&&b.lineId<serviceCount).length;
    }
  }
  if(found)stats.observed++;else console.log('Could not see',line.name,rev,hw);
 }
 console.log(stats);
 assert.equal(stats.observed,plans.length);
}
