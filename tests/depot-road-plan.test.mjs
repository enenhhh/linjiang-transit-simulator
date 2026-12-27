// Whole-city legal-road audit. No simulator rendering or vehicle physics:
// counts are one complete service day, including overnight departures.
// node tests/depot-road-plan.test.mjs [path-to-previous-source]
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FLEET_REGISTRY } from '../src/baked/fleet_registry.js';
import { DEPOT_ROADS } from '../src/baked/depot_roads.js';
import { dutyEnds, siteStamp } from '../src/bus_depot_roads.js';
const src=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):new URL('../src/',import.meta.url);
const {buildCity}=await import(new URL('city.js',src)), {Traffic}=await import(new URL('traffic.js',src));
const before=!!process.argv[2], city=buildCity();
const t=new Traffic(null,city,null,{maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0,timeScale:4}), ops=t._ops;
const registered=new Map(), memo=new Map(), inward=[], outward=[], drops=[], route2=[];
const slots=new Set(), buses=ops.roster, depots=city.busDepots;
let parked=0, visitor=0, pairs=0, publicTrips=0;
const road=(a,b)=>{
  const key=[a.edge,a.dirSign,a.s,b.edge,b.dirSign,b.s].join('/');
  if (!memo.has(key)) {
    const g=t._opsRoad(a,b);
    assert(g && Number.isFinite(g.length) && g.length>=0,'missing legal road: '+key);
    memo.set(key,{m:g.length,s:Math.max(20,g.length/7.1+Math.min(60,g.lines.length*3.2))});
  }
  return memo.get(key);
};
for (const [id,ns] of Object.entries(FLEET_REGISTRY)) for (const n of ns) {
  const v=ops.fleetIndex.get(String(Math.abs(n)));
  assert(v && +id===v.lineId,'original fleet missing '+n);
  assert.equal(v.typeKey,ops.factory.busTypeForLine(city.lines[+id],Math.max(0,n)));
  assert(!registered.has(v.fleetId)); registered.set(v.fleetId,v);
}
for (const d of depots) {
  const used=ops.outdoor.get(d.id);
  const usable=d.bays.filter(b=>before || b.row<4+(d.extraRows||0));
  parked+=usable.length;
  if (!before) {
    assert(usable.some(b=>b.index===d.guestBayIndex));
    assert(used.size<usable.length,'must retain one visitor bay');
    visitor++;
  }
  if (!before) assert.equal(ops.fleetByDepot.get(d.id).pool.length,used.size);
  for (const [no,{vehicle:v,bayIndex:index}] of used) {
    const key=d.id+':'+index;
    assert(!slots.has(key),'shared bay '+key); slots.add(key);
    assert.equal(no,v.fleetId); assert.equal(v.depot,d);
    assert(usable.includes(d.bays[index]));
    if (!before) {
      assert.notEqual(index,d.guestBayIndex);
      if (v.typeKey==='b18') assert(d.bays[index].col+(d.extraCols||0)>=3,'articulated bus near side wall');
    }
  }
}
assert.equal(slots.size,buses.length);
if (!before) assert.deepEqual(depots.map(siteStamp),DEPOT_ROADS.sites,'regenerate the depot road costs after changing entrances');
for (const p of ops.plans) {
  const end=p.line.loop?p.start:p.end, start=t._opsStart(p), own=[];
  publicTrips+=p.table.length;
  for(let i=0;i<p.table.length;i++) {
    const tr=ops.trip(p,0,i),d=tr.depot;
    assert.equal(tr.departure,p.table[i]);
    if (!tr.hasPrior) {
      const go=road(d.gate,start);
      outward.push(go.m);
      if (!before) {
        const {key}=dutyEnds(city,p,tr.next?.plan??p);
        const match=DEPOT_ROADS.courses[key]?.find(row=>depots[row[0]]===d);
        assert(match,'precomputed duty missing '+tr.key+' / '+key+' / '+d.id);
        assert.equal(p.outBySite.get(d.id),match[1]);
        assert(match[1]>=go.s-.001,'insufficient pull-out allowance '+tr.key);
        assert(tr.ready-tr.rollout>=4*(tr.yardTime+match[1])-.001,'rollout too late '+tr.key);
        assert.equal((tr.next??tr).back,match[2]);
      }
    }
    if (tr.next) {
      pairs++;
      assert.equal(tr.vehicle,tr.next.vehicle); assert.equal(tr.driverId,tr.next.driverId);
      assert.equal(tr.depot,tr.next.depot);
    } else {
      const back=road(end,d.gate);
      inward.push(back.m);own.push(back.m);
      if(!before) {
        assert(tr.back>=back.s-.001,'return time too short '+tr.key);
        assert(Math.abs(tr.parked-tr.serviceEnd-1.25*(tr.back+tr.returnYardTime))<1e-5);
      }
    }
  }
  if (own.length) drops.push({line:p.line.name,to:end.name,m:own.reduce((a,b)=>a+b,0)/own.length});
  if (p.line.name==='2路') {
    assert(own.length);
    if (!before) assert(Math.max(...own)<1000);
    route2.push({end:end.name,returns:own.length,min:Math.round(Math.min(...own)),max:Math.round(Math.max(...own))});
  }
}
assert.equal(inward.length,outward.length);assert.equal(inward.length+pairs,publicTrips);
const stats=list=>{
  const a=list.slice().sort((x,y)=>x-y), at=f=>Math.round(a[Math.floor(a.length*f)]);
  return {n:a.length,median:at(.5),p95:at(.95),mean:Math.round(a.reduce((x,y)=>x+y,0)/a.length),
    max:Math.round(a.at(-1)),within2km:a.filter(n=>n<=2000).length,over5km:a.filter(n=>n>5000).length,
    over10km:a.filter(n=>n>10000).length};
};
const returns=stats(inward), pullouts=stats(outward);
console.log(JSON.stringify({lines:city.lines.length,directions:ops.plans.length,publicTrips,pairs,depots:depots.length,
  spaces:parked,visitor,fleet:buses.length,reserve:buses.filter(v=>v.reserve).length,
  registered:registered.size,route2,returns,pullouts,directionsWithReturns:drops.length,
  directionsMeanWithin2km:drops.filter(k=>k.m<=2000).length},null,2));
if (!before) {
  assert.equal(publicTrips,50082); assert.equal(city.lines.length,206); assert.equal(ops.plans.length,410);
  assert.equal(depots.filter(d=>!d.parentId).length,10); assert.equal(depots.length,61);
  assert(returns.median<1300 && returns.p95<4000 && returns.over10km===0);
  assert(pullouts.median<1500 && pullouts.p95<4400 && pullouts.over10km<50);
  assert(returns.within2km>.7*returns.n);
}
