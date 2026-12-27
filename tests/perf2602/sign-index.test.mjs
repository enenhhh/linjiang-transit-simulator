import assert from 'node:assert/strict';
import {createRoadSignIndex, invalidateRoadSigns, roadSignPlacements} from '../../src/road_signs.js';
import {World} from '../../src/world.js';
const city={nodes:[{x:0,z:0,id:0,edges:[0,1]},{x:200,z:0,id:1,edges:[0,1]}],stops:[],crosswalks:[],buildingLots:[],parks:[],
  edges:[0,1].map(id=>({id,a:0,b:1,dir:{x:1,z:0},length:200,closed:true,motorway:2})),
  roadSigns:[0,1].map(id=>({id,edge:id,t:.5,kind:'exit',destinations:[{name:'destination'+id,extra:[{x:2}]}],movementId:id,arrow:'left'})),
  roundaboutSigns:[{id:3,edge:1,t:.85,kind:'roundabout',name:'东'}]};
const lookup=createRoadSignIndex(city);
const check=fn=>{for(const ids of [[0],[1],[0,1,1],[1,0],[],city.edges,[1,undefined,0]])assert.deepEqual(fn(ids),roadSignPlacements(city,ids))};
check(lookup);
const result=lookup([0]);assert.equal(result[0].destinations.length,2);
result[0].destinations[0].extra[0].x=-4;result[0].movementIds.shift();result[0].position.x=97;
check(lookup);
city.roadSigns[0].destinations[0].name='new';invalidateRoadSigns(city);check(lookup);
city.roadSigns=city.roadSigns.slice(1);check(lookup);city.roundaboutSigns.pop();check(lookup);
const world={city};World.prototype._index.call(world);const old=world.signPlacements;
city.roadSigns[0].t=.3;city.nodes[0].x+=9;
World.prototype._index.call(world);assert.notEqual(old,world.signPlacements);check(world.signPlacements);
city.edges[1].removed=true;invalidateRoadSigns(city);check(world.signPlacements);
console.log('PASS cross-tile coalescing, order, ownership, detached metadata, in-place edit invalidation and same-city reload.');
