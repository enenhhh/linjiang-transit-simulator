import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {PassengerSystem} from '../src/passengers.js';
import {SignalSystem} from '../src/signals.js';
import {localService} from '../src/bus_infill.js';
import {BUS_METRO_GUIDES} from '../src/generated_bus_metro_guides.js';
import {MAP_STATIONS,RAILS} from '../src/metro/diagram.js';
import {lineInService} from '../src/bus_fit.js';
import assert from 'node:assert/strict';

const c=buildCity(),changes=c.localStopChanges;
assert.equal(c.metro.stations.length,134);
assert.equal(MAP_STATIONS.length,134);
assert(RAILS.every(l=>l.d));
for(const s of c.metro.stations){
  assert.deepEqual(MAP_STATIONS.find(q=>q.name===s.name)?.lines,s.lines);
  if(s.id<116)continue;
  const linked=c.stops.filter(p=>p.metro===s.id);
  assert(linked.some(p=>BUS_METRO_GUIDES[p.id]?.[0]===s.id),s.name);
  for(const h of [8,20.5,21.5,22,22.5,23])assert(linked.some(p=>p.lines.some(k=>lineInService(c.lines[k],h))),s.name);
}
assert.equal(changes.length,128);
assert.equal(new Set(changes.map(q=>q.line)).size,49);
const opts={driverSeed:2419,maxBuses:0,maxCars:0,maxPeds:0,maxBikes:0,passengerRate:0,weather:'clear',timeOfDay:8};
const city=Object.assign(Object.create(c),{busDepots:[],depots:[]});
const sg=new SignalSystem(city),t=new Traffic(null,city,sg,opts),pax=new PassengerSystem(null,city,opts);
const misses=[];
for(const q of changes){
  const l=c.lines[q.line],st=c.stops[q.stop],ids=q.back?l.stopsBack:l.stops;
  assert(localService(l)&&st.lines.includes(l.id));
  if(!l.loop)assert(changes.some(x=>x.line===l.id&&x.back!==q.back&&x.stop===st.pair));
  const geo=c.routeGeometry(l,q.back),i=ids.indexOf(st.id);
  assert.deepEqual(geo.stopAt.map(a=>a.stopId),ids,l.name);
  const at=geo.stopAt[i].s;
  assert(at-geo.stopAt[i-1].s>=q.gap&&geo.stopAt[i+1].s-at>=q.gap);
  const b=t._addBus(l,q.back,0,0,undefined,'auto',{pace:7,lane:9,horn:5});
  Object.assign(b,{ride:true,s:at-100,stopIdx:i,pi:0,v:6,acc:0,_skip:false,_skipChecked:null});
  t._placeBus(b);pax.waiting[st.id].length=0;
  pax.waiting[st.id].push({id:'infill-'+st.id,state:'wait',lines:new Set([l.id]),dest:ids[i+1]});
  let served=false;
  for(let k=0;k<1800;k++){
    t.time+=.1;t._dt=.1;sg.update(.1);t._rebuildHash(null);
    t._updateBus(b,.1,{timeOfDay:l.type==='night'?0:8,passengers:pax,weather:'clear',grip:1});
    if(b.state==='dwell'&&b.curStop===st.id&&b.doorT>=1){served=true;break}
    if(b.stopIdx!==i)break;
  }
  if(!served)misses.push([l.name,q.back,st.name,b.state,Math.round(at-b.s)]);
  t.buses.length=0;
}
console.log(changes.length,'stop approaches tested',misses.length,'missed');
assert.deepEqual(misses,[]);
