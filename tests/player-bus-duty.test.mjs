import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { busDirections, hasBusReverse } from '../src/bus_directions.js';
import { continuation, driveAnchor, firstBusPlatform, playerYardRoute, reachedDriveTarget } from '../src/player_bus_duty.js';

const city=buildCity(), t=new Traffic(null,city,null,{timeScale:4});
const d=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const check=(plan,first,last)=>{
  assert(plan?.geo.points.length>=2);
  assert(d(plan.geo.points[0],first)<.01 && d(plan.geo.points.at(-1),last)<.01,JSON.stringify({startErr:d(plan.geo.points[0],first),endErr:d(plan.geo.points.at(-1),last)}));
  assert(plan.geo.points.slice(1).every((x,i)=>x.s>plan.geo.points[i].s));
};
let directions=0,out=0,back=0,change=0,noChange=[];
for(const line of (process.argv.includes('--all') ? city.lines : city.lines.filter(l=>['1路','2路','102路','N1路','游1路','B1路','社区7路'].includes(l.name)))) for(const rev of busDirections(line)) {
  const first=firstBusPlatform(city,line,rev), end=city.stops[(rev?line.stopsBack:line.stops).at(-1)];
  const last=line.loop?first:driveAnchor(city,end);
  const len=line.name.startsWith('B')?18:12; directions++;
  const a=playerYardRoute(city,t,first,len,true);
  const b=playerYardRoute(city,t,last,len);
  const c=continuation(city,line,rev,last,1);
  if(a) {check(a,a.bay,first);out++;}
  if(b) {check(b,last,b.bay);back++;
    assert(reachedDriveTarget({...b.bay,speed:0},b.bay,.88,3.2));
    assert(!reachedDriveTarget({...b.bay,speed:1},b.bay,.88,3.2));
    assert(!reachedDriveTarget({...b.bay,speed:0,h:b.bay.h+Math.PI},b.bay,.88,3.2));
    assert(!reachedDriveTarget({...b.depot.gate,speed:0},b.bay,.88,3.2));
  }
  if(c) {
    assert(hasBusReverse(line) && c.rev===!rev);
    // A shared origin/terminal can be adjacent on the same carriageway.
    if (d(last,c.target)>.01) check(c,last,c.target);
    change++;
  } else if(hasBusReverse(line)) noChange.push([line.name,rev]);
  assert.equal(continuation(city,line,rev,last,2),null);
}
assert.equal(out,directions); assert.equal(back,directions);
console.log(JSON.stringify({directions,out,back,change,noChange}));
