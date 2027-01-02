// Same baked city; original navigation module only. OLD_NAV can point to the previous official build.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
import {trafficCity} from './traffic-fixture.mjs';
import {planRoad} from '../src/road_nav.js';
const before=await import(pathToFileURL(resolve(process.env.OLD_NAV)));
const city=trafficCity({depots:true}),at=(id,d=1)=>city.laneCenter(id,d,0,city.usableLength(id)/2);
const dest=at(17205);
for(const id of [17196,17197]){
 const start={...at(id),edgeHint:{edge:id,dirSign:1}}, a=before.planRoad(city,start,dest),b=planRoad(city,start,dest);
 console.log(JSON.stringify({from:id,to:17205,previous:{len:a?.length,eta:a?.time,first:a?.legs[0]},current:{len:b.length,eta:b.time,first:b.legs[0]},limit:city.edges[id].speedLimit}));
 assert.equal(b.legs[0].edge,id);assert.equal(b.legs.at(-1).edge,17205);assert(b.time>=b.length/(city.edges[id].speedLimit/3.6));assert.equal(b.legs.length,17206-id);
}
