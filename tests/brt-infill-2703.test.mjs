import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {SignalSystem} from '../src/signals.js';
import {defaults} from '../src/settings.js';
import {platformAccess} from '../src/platform_access.js';
import {buildFlowNetworkData} from '../src/flow_network.js';
import {busFleetForLine} from '../src/vehicles.js';
import {zonePitch} from '../src/stop_zones.js';
const c=buildCity(), get=n=>c.lines.find(l=>l.name===n), sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
assert.deepEqual(c.brtServiceChanges,['B1','B3']);
assert.equal(c.lines.length,206);assert.equal(c.stops.length,2821);
for(const [name,a,b] of [['B1',20,20],['B2',17,17],['B3',15,15],['B4',11,11],['B5',3,3]]){
 const l=get(name);assert.equal(l.stops.length,a);assert.equal(l.stopsBack.length,b);
 for(const rev of [false,true]){
  const ids=rev?l.stopsBack:l.stops,legs=rev?l.legsBack:l.legs,g=c.routeGeometry(l,rev);
  assert.deepEqual(g.stopAt.map(x=>x.stopId),ids);assert.equal(new Set(ids).size,ids.length);
  for(const id of ids)assert(c.stops[id].lines.includes(l.id));
  for(let i=0;i<legs.length;i++){let q=legs[i],e=c.edges[q.edge],n=q.dirSign>0?e.a:e.b;assert(c.canTraverse(e,q.dirSign));if(i){let p=legs[i-1],f=c.edges[p.edge];assert.equal(p.dirSign>0?f.b:f.a,n);assert(c.canTurn(n,f,e));}}
 }
}
for(const i of [1147,178,200]){assert(c.stops[i].compactQueueZones);assert.equal(zonePitch(c.stops[i]),7.8);}
assert.deepEqual(busFleetForLine(get('B1')),['b18']);assert.deepEqual(busFleetForLine(get('B2')),['b18']);assert.deepEqual(busFleetForLine(get('B3')),['b18']);assert.deepEqual(busFleetForLine(get('B5')),['e12','c12']);
assert.equal(get('B5').headway,480);assert.equal(get('B5').retainedDutyStopCount,undefined);
assert.deepEqual(get('B1').retainedDutyStopCount,[17,17]);assert.deepEqual(get('B3').retainedDutyStopCount,[12,12]);
assert(c.stops[1698].airportTransferPlatform&&c.stops[1699].airportTransferPlatform);
const a=platformAccess(c).crossing(1698),b=platformAccess(c).crossing(1699);
assert(a&&b&&a.cw.node===1572&&a.cw.edge===13465);assert(Math.abs(a.dist-95.707876945)<.03);
const net=buildFlowNetworkData(c),air=c.airport.brtMetroTransfer;assert.equal(net.walks.length,2848);assert.equal(air.entrance,'C口');assert.equal(air.routes.length,2);
const t=new Traffic(null,c,new SignalSystem(c,7331),{...defaults,maxBuses:0,maxPeds:0,maxCars:0,maxBikes:0,timeScale:4}),o=t._ops;
const plans=o.plans.map(q=>[q.line.name,q.rev,q.table,q.table.map((_,i)=>q.blocks[i]?.plan?.assignment[q.blocks[i]?.index]?.fleetId),q.table.map((_,i)=>q.blocks[i]?.plan?.assignment[q.blocks[i]?.index]?.typeKey),q.depot?.id,q.length,q.run,q.turnLength,q.sites?.map(s=>s.id)]);
const vehicles=o.roster.map(v=>[v.fleetId,v.lineId,v.typeKey,v.reserve,v.depot.id,o.outdoor.get(v.depot.id)?.get(v.fleetId)?.bayIndex,(v.blocks||[]).map(b=>[b.plan.key,b.index,b.start,b.end])]);
const expected=JSON.parse(fs.readFileSync(new URL('./fixtures/brt-2702-schedule-identity.json',import.meta.url),'utf8'));
assert.equal(plans.length,expected.plansCount);assert.equal(vehicles.length,expected.vehiclesCount);
assert.equal(sha(plans),expected.plans,'Original 2702 complete timetable, allocated vehicles, type, duty supply order and depot');
assert.equal(sha(vehicles),expected.vehicles,'Original 2702 fleet ID/type/depot/parking bay/block assignments');
console.log(JSON.stringify({plans:sha(plans),vehicles:sha(vehicles),fleet:vehicles.length,slots:o.plans.reduce((n,p)=>n+p.table.length,0),staff:o.employees?.length,walks:net.walks.length,oldB5:true},null,2));
