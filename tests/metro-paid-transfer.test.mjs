// A four-minute preference may change the choice, never the displayed arrival time.
import assert from 'node:assert/strict';
import {metroRouteLite,metroLegs} from '../src/transit_plan.js';
import {MetroOps} from '../src/metro/ops.js';

function fixture(metres) {
  const stations=[{id:0,name:'出发',lines:[1]},{id:1,name:'站内换乘',lines:[1,2]},{id:2,name:'到达',lines:[2]}];
  const lines=[{id:1,stations:[{station:0,s:0},{station:1,s:metres}]},{id:2,stations:[{station:1,s:0},{station:2,s:metres}]}];
  const street={from:{line:1,sid:0,label:'B口',point:{x:0,z:0}},to:{line:2,sid:2,label:'B口',point:{x:13,z:0}},metres:13};
  const metro={stations,lines,airportTransfer:street};
  const ops={M:metro,hour:8,headway:()=>360,lines:new Map(lines.map(l=>{
    const ref={};
    for(const sign of [1,-1]){
      const ids=l.stations.map(p=>({stationId:p.station}));
      ref[sign]={path:{stops:sign>0?ids:ids.reverse()},stopArr:[0,30+metres/12]};
    }
    return [l.id,{id:l.id,ref,LL:{first:l.stations[0].station,last:l.stations.at(-1).station}}];
  }))};
  return [metroRouteLite({metro},0,2),MetroOps.prototype.metroRoute.call(ops,0,2)];
}
for(const route of fixture(720)){
  assert.deepEqual(route.segments.map(x=>x.type),['ride','transfer','ride']);
  assert.equal(route.time,720);
  assert.equal(route.segments[1].station,1);
}
for(const route of fixture(2400)){
  assert.deepEqual(route.segments.map(x=>x.type),['outer']);
  assert.equal(route.time,730);
  assert.deepEqual(metroLegs(route).map(x=>x.type),['metroOut','walk','metroIn']);
}
console.log('paid-area preference preserves actual elapsed time and retains viable airport crossing fallback');
