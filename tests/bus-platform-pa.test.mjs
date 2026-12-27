import assert from 'node:assert/strict';
import { PlatformBusPA } from '../src/explore/platform_bus_pa.js';
import { Announcer } from '../src/announcer.js';
import { busAnnouncement } from '../src/bus_announcements.js';

const lines=[{id:0,name:'12路'},{id:1,name:'社区7'},{id:2,name:'游1',loop:true}];
const stops=[{id:0,name:'学府桥'},{id:1,name:'西站广场'},{id:2,name:'高铁站'}];
const pos={x:0,z:0,y:0};
const mk=(id,line,x,last=1)=>({id,line,rev:false,x,z:0,y:0,v:0,state:'dwell',curStop:0,stopIdx:0,
  dwell:0,_paVisit:1,passengers:[],capacity:75,geo:{stopAt:[{stopId:0},{stopId:last}]},doorWorldPos:()=>({x,z:0})});
const a=mk('a',lines[0],6), b=mk('b',lines[1],18,2), c=mk('c',lines[0],2);
c.stopIdx=1;c.curStop=1;
const d=mk('d',lines[0],1);d.y=7;
const f=mk('f',lines[1],3);f.capacity=0;
const r=mk('r',lines[2],4);r._reopened=true;
const stale=mk('s',lines[2],5);stale.dwell=19;
const queued=mk('q',lines[2],24);
const received=[], sentences=[];
const G={player:pos,city:{lines,stops},traffic:{buses:[b,r,stale,c,a,d,f,queued]}};
const fakeWindow=globalThis.window, fakeUtterance=globalThis.SpeechSynthesisUtterance;
let cancelled=0;
globalThis.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
globalThis.window={speechSynthesis:{
  speak(u){sentences.push(u);}, cancel(){cancelled++;}, getVoices:()=>[{lang:'zh-CN',localService:true}],
}};
const ann=G.ann=new Announcer({voiceVolume:()=>.8});
const orig=ann.announceArriveExterior.bind(ann);
ann.announceArriveExterior=(...args)=>{const ok=orig(...args);if(ok)received.push(args);return ok;};
const pa=new PlatformBusPA(G);
try {
  // No wait-selection requirement; navigation owns the voice until it finishes.
  ann.say('步行导航',{priority:1}); pa.update(.16);
  assert.equal(received.length,0);
  sentences[0].onstart();sentences[0].onend();pa.update(.16);
  assert.equal(received.length,1);
  assert.match(sentences[1].text,/车辆进站，请注意安全。12路开往西站广场方向。请您有序上车/);
  assert(sentences[1].volume<.8 && sentences[1].volume>.5);
  sentences[1].onstart();pa.update(.50);queued.state='closing';
  assert.equal(received.length,1);
  sentences[1].onend();pa.update(.16);pa.update(.6);
  assert.match(sentences[2].text,/社区7路开往高铁站/);
  assert(sentences[2].volume<sentences[1].volume);
  sentences[2].onstart();sentences[2].onend();pa.update(.16);pa.update(.6);
  assert.equal(received.length,2,'terminal, upper deck, full, stale, closing and reseated vehicles excluded');
  a._paVisit++; a.state='dwell';b.state='closing';pa.update(.16);
  assert.equal(received.length,3,'same bus can speak in a real subsequent visit');
  sentences.at(-1).onstart();
  pos.x=75;pa.update(.16);assert.equal(cancelled,1);assert(!ann.current);
  ann.say('地铁换乘',{priority:2});pa.leave();assert.equal(ann.current.text,'地铁换乘');
  assert.doesNotMatch(busAnnouncement('exterior',{line:lines[2],destination:'虚构终点'}),/虚构终点/);
  const seam=mk('loop',lines[2],3);
  seam.geo.loop=true;seam.geo.length=500;seam.stopIdx=seam.geo.stopAt.length;
  G.traffic.buses=[seam]; pos.x=0;
  const recorded=[];
  G.ann={announceArriveExterior(...args){recorded.push(args);return true;}};
  const platform=new PlatformBusPA(G);platform.update(.25);
  assert.equal(recorded[0][0],'游1','loop seam keeps the genuine first-stop call');
  const loop={name:'39路',loop:true,loopClockwise:true,stopsBack:[0,2,1]};
  assert.match(busAnnouncement('exterior',{line:loop}),/39路，内环方向。/);
  assert.match(busAnnouncement('exterior',{line:loop,rev:true}),/39路，外环方向。/);
} finally {ann.dispose();globalThis.window=fakeWindow;globalThis.SpeechSynthesisUtterance=fakeUtterance;}
console.log('PASS nearest live exterior call, distance gain, separation, fade-by-cutoff, visit dedupe, terminal/multilevel and navigation.');
