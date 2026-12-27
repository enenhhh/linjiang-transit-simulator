// node tests/bus-announcements.test.mjs — 不使用网络，也不依赖设备是否安装中文语音。
import assert from 'node:assert/strict';
import { Announcer } from '../src/audio.js';
import { busAnnouncement, busAnnouncementInfo, busApproachDistance, busTransfers, clearedBusStop } from '../src/bus_announcements.js';
import { Game } from '../src/game.js';
import { buildCity } from '../src/city.js';
import { BusPassengerState } from '../src/explore/state_bus.js';
import { OnFootState } from '../src/explore/state_foot.js';
import { lineInService } from '../src/bus_fit.js';
import { inService } from '../src/metro/service.js';

const stages = ['welcome', 'depart', 'approach', 'arrive', 'exterior', 'terminal', 'closing'];
const sample = { lineName:'社区7', line:{ name:'社区7', loop:true }, destination:'不要编造终点', nextStop:'玉兰名苑',
  stopName:'新华路浣花东路口', transfers:['社区7','地铁3号线','B2','B2','快15','Z'] };
for (const kind of stages) {
  const standard = busAnnouncementInfo(kind, sample);
  const brief = busAnnouncementInfo(kind, { ...sample, style:'brief' });
  assert(standard.text && brief.text);
  assert.equal(standard.meta.channel, kind === 'exterior' ? 'exterior' : 'cabin');
  assert.equal(standard.meta.kind, kind); assert.equal(brief.meta.style, 'brief');
  assert.doesNotMatch(standard.text + brief.text,/编造终点|。。|undefined|null/);
  if (['arrive','approach','terminal'].includes(kind)) assert(brief.text.includes(sample.stopName));
  if (kind==='arrive') {
    assert.deepEqual(standard.meta.transfers, ['地铁3号线','B2','快15']);
    assert.deepEqual(brief.meta.transfers, ['地铁3号线','B2']);
    assert(!brief.text.includes('社区7'));
  }
}
assert.equal(busAnnouncement('toString'), '');
assert.equal(busAnnouncement('arrive',{}), '');
assert(clearedBusStop(42,71,false,1000));
assert(!clearedBusStop(42,40,true,1000));
assert(clearedBusStop(990,20,true,1000));
assert(!clearedBusStop(990,20,false,1000));
assert.equal(busApproachDistance(6),85);
assert.equal(busApproachDistance(17),170);
assert.equal(busApproachDistance(80),180);

// 手工时钟模拟 Android 延迟处理 onend、首句永不开始、暂停和退出。
// 即使原生层仍持有已撤销的回调，也不能清空下一条的计时器。
const oldWindow = globalThis.window, oldUtterance = globalThis.SpeechSynthesisUtterance;
const oldTimeout = globalThis.setTimeout, oldClear = globalThis.clearTimeout, oldNow = Date.now;
let now = 50000, seq=0;
const timers = new Map(), speak = [], captions = [], listeners = new Set();
const synth = {
  speak(u) { speak.push(u); }, cancel() {}, getVoices:()=>[{lang:'zh-CN',localService:true}],
  addEventListener(_,fn) { listeners.add(fn); }, removeEventListener(_,fn) { listeners.delete(fn); }
};
function tick(ms) {
  const until = now + ms;
  for (;;) {
    const next = [...timers].sort((a,b)=>a[1].at-b[1].at)[0];
    if (!next || next[1].at>until) break;
    timers.delete(next[0]); now=next[1].at; next[1].fn();
  }
  now=until;
}
try {
  Date.now = ()=>now;
  globalThis.setTimeout=(fn,ms)=>{timers.set(++seq,{at:now+ms,fn});return seq;};
  globalThis.clearTimeout=id=>timers.delete(id);
  globalThis.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
  globalThis.window={speechSynthesis:synth};
  const ann = new Announcer({ctx:{},voiceVolume:()=>1,playChime(){}});
  ann.onSubtitle=(text,meta)=>captions.push([text,meta]);
  assert(ann.announceDriverTurn('前方左转'));
  assert.equal(captions.length,0); assert.equal(speak.at(-1).text,'前方左转');
  const staleEnd = speak.at(-1).onend;
  ann.announceNext('东城公交总站','1路','',true);
  assert(!ann.announceDriverTurn('不可抢占'));
  assert.equal(captions.length,0,'no station subtitles before successful TTS');
  assert.equal(ann.announceNext('东城公交总站','1路','',true),false);
  staleEnd(); tick(200);
  ann.setPaused(true); tick(15000);
  assert.equal(speak.length,1); ann.setPaused(false);
  tick(650); assert.equal(speak.length,2);
  const approach = speak.at(-1); approach.onstart();
  assert(approach.text.includes('终点站'));
  assert.equal(captions.length,0,'no station subtitles when TTS starts');
  const staleError = approach.onerror;
  ann.announceArriveInterior('市一医院地铁站','1路','下一站',['地铁1号线']);
  staleError(); tick(120);
  assert.equal(speak.length,3);
  assert.equal(captions.length,0,'new audible announcement still has no subtitle');
  assert(speak.at(-1).text.includes('地铁1号线'));
  assert(!ann.announceDriverTurn('不可抢占'));
  ann.setVoice(false);
  assert(captions.at(-1)[0].includes('市一医院地铁站'));
  assert(!ann.announceDriverTurn('关闭语音'));
  ann.setBusStyle('brief');
  ann.announceDepartDetailed('下一站','1路');
  assert.equal(captions.at(-1)[1].style,'brief');
  tick(10000); assert(!ann.busy); assert.equal(captions.at(-1)[0],'');
  ann.setVoice(true);
  ann.announceDoorClosing();
  // 引擎没有发出 onstart。超时转字幕，不会阻塞后续广播。
  tick(2550); assert.equal(captions.at(-1)[1].kind,'closing');
  tick(7950); assert(!ann.busy);
  assert(!ann.announceDriverTurn('已经过了',{isValid:()=>false}));
  const before = captions.length;
  assert(ann.announceDriverTurn('前方右转'));
  tick(1700); assert(!ann.busy);
  assert.equal(captions.length,before);
  // 地铁广播与步行导航使用原有 say 队列，没有公交元数据。
  tick(200);
  ann.say('地铁开门',{priority:2});
  const metro = speak.at(-1);
  ann.say('步行导航',{priority:1});
  assert(!ann.announceDriverTurn('不可抢占'));
  assert(!ann.announceArriveExterior('快15','东港'));
  ann.cancelBus(); assert.equal(ann.current.text,'地铁开门'); assert.equal(ann.queue.length,1);
  metro.onstart(); metro.onend(); assert.equal(speak.at(-1).text,'步行导航');
  speak.at(-1).onerror(); assert.equal(captions.at(-1)[1],null);
  tick(7000); assert(!ann.current); assert(!ann.busy);
  ann.announceNext('学府桥地铁站','N3');
  ann.dispose(); tick(20000);
  assert.equal(timers.size,0); assert.equal(listeners.size,0); assert.equal(ann.say('退出后'),false);
} finally {
  globalThis.window=oldWindow; globalThis.SpeechSynthesisUtterance=oldUtterance;
  globalThis.setTimeout=oldTimeout; globalThis.clearTimeout=oldClear; Date.now=oldNow;
}
console.log('Seven PA phases, two styles, stale callbacks, timeout, pause, silent mode, noninterrupting turns and metro/nav compatibility OK');

const city = buildCity();
let audited=0, transfers=0;
for (const stop of city.stops) for (const id of stop.lines) for (const hour of [8,12,17.5,23.25]) {
  const names = busTransfers(city,stop.id,id,hour); audited++;
  assert(!names.includes(city.lines[id].name));
  assert.equal(names.length,new Set(names).size);
  for (const n of names) {
    transfers++;
    if (n.startsWith('地铁')) {
      assert(inService(hour));
      const station = city.metro.stations[stop.metro];
      assert(station?.lines.some(i => n==='地铁'+city.metro.lines.find(l=>l.id===i).name));
    } else {
      const l = city.lines.find(l=>l.name===n);
      assert(l && stop.lines.includes(l.id) && lineInService(l,hour));
      assert(l.loop || l.stops.slice(0,-1).includes(stop.id) || l.stopsBack?.slice(0,-1).includes(stop.id));
    }
  }
}
const zero = city.stops.find(s=>s.metro===0);
assert(busTransfers(city,zero.id,zero.lines[0],8).includes('地铁1号线'));
const xuefu = city.stops.find(s=>s.name==='学府桥地铁站');
assert(busTransfers(city,xuefu.id,-1,8).includes('地铁3号线'));
assert(!busTransfers(city,xuefu.id,-1,23.25).includes('地铁3号线'));
console.log({audited,transfers});

const line=city.lines[0], geo=city.routeGeometry(line,false), [a,b,c]=geo.stopAt;
const events=[], ann = new Proxy({}, { get:(_,key)=>(...args)=>events.push({key,args}) });
const bus={ id:4, lineId:line.id, line, geo, state:'dwell', v:0, s:a.s, stopIdx:0, doorT:1, curStop:a.stopId };
const audio={update(){},playDoorOpen(){},playDoorClose(){}};
const G={city, ann, audio, tod:8, traffic:{buses:[bus]}, passengers:{setPlayerHold(){}}, player:city.stops[a.stopId],
  busWait:{stopId:a.stopId,lines:null}};
bus.doorWorldPos=()=>G.player;
const foot = new OnFootState(G);
foot._busWaitLogic(.05);foot._busWaitLogic(.05);
assert.equal(events.filter(e=>e.key==='announceArriveExterior').length,1);
events.length=0;
const rider = new BusPassengerState(G);
Object.assign(rider,{bus,phase:'ride',_prevState:'dwell',_rideDoorT:1,_welcomePending:true,_loopLap:0});
const step=(state,progress={})=>{Object.assign(bus,progress,{state});rider.updateAudio(.05);};
step('closing'); step('drive',{stopIdx:1,curStop:null,doorT:0}); step('drive',{s:a.s+1}); step('drive',{s:a.s+32});
step('drive',{s:b.s-71,v:8}); step('drive',{s:b.s-35}); step('dwell',{s:b.s,v:0,curStop:b.stopId});
step('dwell'); step('closing'); step('drive',{stopIdx:2,curStop:null}); step('drive',{s:b.s+30});
assert.deepEqual(events.map(e=>e.key), ['announceDoorClosing','announceFirstDepart','announceNext','announceArriveInterior','announceDoorClosing','announceDepartDetailed']);
assert.equal(events.at(-1).args[0],city.stops[c.stopId].name);
events.length=0;
const g=Object.assign(Object.create(Game.prototype),{city,line,geo,ann,tod:8,phys:{speed:0},trips:0,stopIdx:0,
  _firstDeparture:true,routeS:a.s-30});
g.preAnnounce();assert.equal(events.length,0);
Object.assign(g,{_firstDeparture:false,stopIdx:1,routeS:b.s-135}); g.phys.speed=14;
g.preAnnounce();g.preAnnounce();assert.deepEqual(events.map(e=>e.key),['announceNext']);
console.log('Drive origin, speed threshold, real rider trip, exterior/cabin separation and once-only approach OK');
