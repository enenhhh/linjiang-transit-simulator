// Run with --baseline against the unmodified traffic engine to report the original failure modes.
import assert from 'node:assert/strict';
import { trafficCity, trafficOptions, freshTraffic } from './traffic-fixture.mjs';
import { SignalSystem } from '../src/signals.js';
import { tuneCarDriver } from '../src/road_driver.js';
import { obbOverlap } from '../src/physics.js';

const baseline = process.argv.includes('--baseline');
const city = trafficCity(), dt = 1 / 60;
const east = { node:14344, from:16250, route:[18960] };
const single = { node:14320, from:16212, route:[18503] }; // One ramp, no straight continuation.
const hsr = { node:14620, from:16445, route:Array.from({length:10}, (_,i)=>17196+i) };
const end = leg => leg.dirSign > 0 ? city.edges[leg.edge].b : city.edges[leg.edge].a;
function itinerary(at, previous, ids) {
  return ids.map(id => {
    const e = city.edges[id], dirSign = e.a === at ? 1 : -1;
    assert(e.a === at || e.b === at);
    assert(city.canTraverse(e, dirSign) && city.canTurn(at, previous, e));
    at = dirSign > 0 ? e.b : e.a; previous = e;
    return {edge:id, dirSign};
  });
}
function car(t, id, e, dir, lane, s, v, route, laneStyle=5) {
  const a = {id,e,dir,lane,lanePos:lane,s,v,route,vf:1,len:4.7,wid:1.82,type:'car',kind:'sedan',
    mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:0,roll:0,
    P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};
  t._drivers.take(a,'auto',{pace:5,lane:laneStyle,horn:4});
  tuneCarDriver(a); t._decide(a); t._place(a); t.cars.push(a);
  return a;
}

for (const rain of [false,true]) {
  const Traffic=await freshTraffic(), signals=new SignalSystem(city);
  const t=new Traffic(null,city,signals,{...trafficOptions(201),trafficRadius:800});
  const e=city.edges[hsr.from], ctx={player:{...city.nodes[hsr.node],ped:true,noHash:true},timeOfDay:12,weather:rain?'rain':'clear',grip:rain?.7:1};
  const route=()=>itinerary(hsr.node,e,hsr.route);
  const front=car(t,1,e,-1,2,45,16,route()), back=car(t,2,e,-1,2,10,20,route());
  if(rain) {Object.assign(back,{kind:'truck',len:7.2,wid:2.3});t._place(back);}
  const frames=[];let overlap=0,minDistance=Infinity,brake=0,offRoute=0;
  for(let i=0;i<1800;i++) {
    const v=back.v;
    signals.update(dt);t.update(dt,ctx);
    assert(t.cars.includes(front)&&t.cars.includes(back));
    if(obbOverlap(front,back))overlap++;
    const distance=Math.hypot(front.x-back.x,front.z-back.z);
    minDistance=Math.min(minDistance,distance);brake=Math.min(brake,(back.v-v)/dt);
    if([front,back].some(a=>a.e!==e&&!hsr.route.includes(a.e.id)))offRoute++;
    const point=a=>[a.e.id,a.mode,a.x,a.y,a.z,a.h,a.v,a.lanePos,a.s];
    frames.push([i+1,point(front),point(back)]);
    if(back.e.id===17197)break;
  }
  console.log(JSON.stringify({rain,overlap,minDistance,brake,offRoute,finished:back.e.id===17197,frames}));
}
