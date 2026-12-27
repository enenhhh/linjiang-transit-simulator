import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { depotLocal, depotDrivewayAt, depotReservesAt, getBusDepots } from '../src/bus_depot_layout.js';
import { WorldQuery } from '../src/explore/world_query.js';

const city=buildCity(), depots=getBusDepots(city), close=(a,b)=>Math.abs(a-b)<1e-6;
assert.equal(depots,city.busDepots);
assert.equal(depots.filter(d=>!d.parentId).length,10);
assert.ok(depots.filter(d=>d.parentId).length>=14);
assert.ok(depots.reduce((n,d)=>n+d.bays.length,0)>=3610);
const query=new WorldQuery(city); 
for(const depot of depots){
  assert.ok(depot.bays.length>=70);
  if(depot.parentId)assert.ok(depots.some(main=>main.id===depot.parentId&&!main.parentId));
  const {edge,dirSign,s}=depot.gate,e=city.edges[edge];
  assert.ok(city.canTraverse(e,dirSign) && !e.closed && !e.gradeSep && !e.bridge);
  assert.ok(s>=15 && s<city.usableLength(e)-15);
  assert.ok(depotDrivewayAt(depots,depot.gate.x,depot.gate.z,3));
  assert.ok(depotReservesAt(depots,depot.x,depot.z));
  const collision=query._gget(query.lots,depot.solids[0].x,depot.solids[0].z);
  assert.ok(collision.includes(depot.solids[0]),'crew room wall is a solid');
  assert.equal(depot.storage.index,-1);
  assert.equal(depot.storage.exit.at(-1),depot.gate);
  assert.equal(depot.storage.ingress[0],depot.gate);
  assert.ok(close(depot.storage.x,depot.storage.ingress.at(-1).x));
  const numbers=new Set(depot.bays.map(b=>b.index));
  assert.equal(numbers.size,depot.bays.length);
  for(const bay of depot.bays){
    const p=depotLocal(depot,bay);
    assert.ok(close(p.x,bay.localX) && close(p.z,bay.localZ));
    assert.ok(!city.water.inWater(bay.x,bay.z,1));
    assert.ok(!query._gget(query.lots,bay.x,bay.z).some(o=>Math.abs(o.x-bay.x)<5 && Math.abs(o.z-bay.z)<5), 'parked vehicle not inside a building lot');
    assert.equal(bay.exit.at(-1),depot.gate);
    assert.equal(bay.ingress[0],depot.gate);
    const end=bay.ingress.at(-1); assert.ok(end.reverse && close(bay.x,end.x) && close(bay.z,end.z) && close(bay.h,end.h));
  }
}
console.log(JSON.stringify({baseGroups:10,yards:depots.length,markedBays:depots.reduce((n,d)=>n+d.bays.length,0),sites:depots.map(d=>[d.id,d.parentId??null,d.bays.length])}));
