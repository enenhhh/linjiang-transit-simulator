// node tests/bus-tour.test.mjs — 真实线网，驾驶与乘坐，共用语音通道（不依赖设备语音包）。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Game } from '../src/game.js';
import { BusPassengerState } from '../src/explore/state_bus.js';
import { BUS_TYPES } from '../src/vehicles.js';
import { Announcer } from '../src/announcer.js';
import { busAnnouncement, busApproachDistance } from '../src/bus_announcements.js';
import { tourItinerary, tourProgram, TourNarrator } from '../src/tour_guide.js';

const city=buildCity();
const tours=city.lines.filter(l=>l.type==='tourist');
assert.deepEqual(tours.map(l=>l.name), ['游1','游2']);
const types=['d11','r10'].filter(k=>BUS_TYPES[k]);
const all=new Set();
for (const line of tours) {
  const program=tourProgram(line), places=tourItinerary(city,line);
  const geo=city.routeGeometry(line), at=geo.stopAt;
  assert.equal(places.length,line.name==='游1'?9:7);
  assert.equal(places.length,program.places.length);
  assert.deepEqual(at.map(a=>a.stopId),line.stops);
  // 原线网是单向环线，切换方向不能凭空多出一条逆向路线。若真把站序倒置，旧沿途讲解失效。
  assert.deepEqual(city.routeGeometry(line,true).stopAt.map(a=>a.stopId),line.stops);
  assert.deepEqual(tourItinerary(city,{...line,stops:[...line.stops].reverse()}),[]);
  for (const p of places) {
    assert.equal(city.stops[at[p.index].stopId].name,p.stop);
    assert.equal(city.stops[at[p.index-1].stopId].name,p.from);
    assert(!all.has(p.copy)); all.add(p.copy);
    if (p.drop) assert(busAnnouncement('approach',{line,stopName:p.stop}).includes('前往'+p.drop));
  }
  const welcome=busAnnouncement('welcome',{line,nextStop:places[0].stop});
  assert(welcome.includes(program.short) && welcome.includes(places[0].stop));
  assert(!busAnnouncement('welcome',{line,style:'brief'}).includes(program.short));
  assert(busAnnouncement('exterior',{line}).includes(program.short));
  assert(busAnnouncement('terminal',{line,stopName:city.stops[at[0].stopId].name}).includes(program.farewell));
  assert.match(busAnnouncement('arrive',{line,stopName:places[0].stop,transfers:['地铁1号线']}),/本站可换乘地铁1号线/);

  const ann=new Announcer();
  ann.setVoice(false);
  const note=new TourNarrator(city,line,geo), first=places[0];
  const update=(distance,now,speed=8,lap=0,p=first)=>note.update(ann,p.index,lap,distance,speed,now,busApproachDistance(speed));
  update(61,1); update(330,2,0); update(330,3,-4); update(330,4,21); update(90,5);
  assert(!ann.busy);
  ann.announceDoorClosing(line); update(330,6); assert.equal(ann.current.meta.kind,'closing');
  assert(!ann.queue.length); ann.cancelBus(); ann.setPaused(true); update(330,7); assert(!ann.busy);
  ann.setPaused(false); ann.setBusStyle('brief'); update(330,8); assert(!ann.busy);
  ann.setBusStyle('standard'); update(330,9); assert.equal(ann.current.text,first.copy);
  ann.setBusStyle('brief'); assert(!ann.busy); ann.setBusStyle('standard');
  update(330,12,8,0,places[1]); assert(!ann.busy,'no back-to-back comments');
  update(330,80); assert(!ann.busy,'do not repeat skipped guide for this lap');
  update(330,90,8,1); assert.equal(ann.current.text,first.copy); ann.cancelBus();
  for (const typeKey of types) {
    const bus={id:1, typeKey, line, lineId:line.id, geo, state:'drive', doorT:0, stopIdx:1, v:8, passengers:[],
      doorWorldPos:()=>({x:0,z:0})};
    const G={city,ann,audio:{update(){}},time:0,tod:10,player:{x:0,z:0},traffic:{setPlayerCrosswalk(){}},xcam:{}};
    const rider=new BusPassengerState(G);
    rider.enter(null,{bus}); rider.phase='ride'; rider._welcomePending=false;
    for (const p of places) {
      const a=at[p.index]; G.time+=80;
      Object.assign(bus,{stopIdx:p.index,s:a.s-330}); rider._audioPrevSlot=a.stopId;
      rider.updateAudio(.1);
      assert.equal(ann.current?.text,p.copy,p.title);
      assert(rider.topPanel().includes(p.title));
      bus.s=a.s-72; rider.updateAudio(.1);
      assert.equal(ann.current.meta.kind,'approach'); assert(ann.current.text.includes(p.stop));
      ann.cancelBus(); rider.updateAudio(.1); assert(!ann.busy);
    }
    const driver=Object.assign(Object.create(Game.prototype),{city,line,bus:{},ann,trips:0,simT:0,type:BUS_TYPES[typeKey],
      difficulty:'normal', input:{state:{gear:'D'}},phys:{speed:8}});
    driver.setRoute(false);
    for (const p of places) {
      driver.simT+=80;
      driver.stopIdx=p.index; driver.routeS=at[p.index].s-330;
      const step=()=>driver.operations(.1,{edge:-1,laneIdx:0,dirSign:1,lateral:0},false);
      driver._turnOffset=22; step(); assert(!ann.busy);
      driver._turnOffset=0; step(); assert.equal(ann.current?.text,p.copy,p.title);
      driver.routeS=at[p.index].s-62; step(); assert.equal(ann.current.meta.kind,'approach');
      ann.cancelBus(); step(); assert(!ann.busy);
    }
  }
  ann.dispose();
  console.log(line.name,at.length,'stops',places.length,'guides on',types.join('/'),'rider + driver OK');
}
assert.equal(all.size,16);
for (const line of city.lines.filter(l=>l.type!=='tourist')) {
  assert(!tourProgram(line)); assert.deepEqual(tourItinerary(city,line),[]);
  const msg=busAnnouncement('welcome',{line,nextStop:'文峰塔'});
  assert(!msg.includes('观光巴士'));
}
assert.equal(busAnnouncement('depart',{nextStop:'文峰塔',line:city.lines[0]}),'下一站，文峰塔。车辆起步，请站稳扶好。');

// 语音正常时不叠字幕；无效转弯不能打断讲解，真实转弯可以抢占；导览不能反过来打断转弯。
const saved=globalThis.SpeechSynthesisUtterance;
const ann=new Announcer(), calls=[], sub=[];
try {
  globalThis.SpeechSynthesisUtterance=class { constructor(text) { this.text=text; } };
  ann.synth={speak(u){calls.push(u);u.onstart();this.speaking=true;},cancel(){this.speaking=false;},getVoices:()=>[{lang:'zh-CN'}]};
  ann.onSubtitle=(...a)=>sub.push(a);
  const place=tourItinerary(city,tours[0])[1];
  assert(ann.announceTour(tours[0],place));
  assert.equal(calls.at(-1).text,place.copy); assert(!sub.length);
  assert(!ann.announceDriverTurn('过期',{isValid:()=>false}));
  assert.equal(ann.current.meta.kind,'guide');
  assert(ann.announceDriverTurn('前方右转',{isValid:()=>true})); assert(ann.current.driver);
  assert(!ann.announceTour(tours[0],place)); assert(!sub.length);
  ann.announceDoorClosing(tours[0]); assert.equal(ann.current.meta.kind,'closing');
} finally { ann.dispose(); globalThis.SpeechSynthesisUtterance=saved; }
console.log('Ordinary routes, no repeated guides, brief/mute/voice and operational priority OK');
