import assert from 'node:assert/strict';
import { BusAudio } from '../src/audio.js';
import { Announcer } from '../src/announcer.js';
import { BusSafetyWarnings, BUS_SAFETY_PROFILES, busIndicator, reversingBus } from '../src/bus_safety_warnings.js';
import { decodeBusSafetyRecordings } from '../src/bus_safety_recordings.js';
import { BUS_TYPES } from '../src/vehicles.js';
import { BusPassengerState } from '../src/explore/state_bus.js';

function harness(key, duration = 1) {
  const log = [];
  const audio = {
    ctx: {}, enabled:{}, vol:{}, update(s){this.last=s;},
    playBusSafetyWarning(k, opts) { log.push(['start', k, opts.inside, opts.gain, opts.pan]); return duration; },
    stopBusSafetyWarning() { log.push(['stop']); },
    playChime() { log.push(['station chime']); },
  };
  const pa = new Announcer(audio);
  const safety = new BusSafetyWarnings(audio, pa, key);
  const step = (speed, indicator, total = .1, reversing = false) => {
    for (let i=0; i<Math.round(total/.1); i++) safety.update(.1, {speed:speed/3.6,indicator,reversing,inside:false});
  };
  return { log, pa, audio, safety, step, starts: () => log.filter(e => e[0] === 'start').map(e=>e[1]) };
}

assert.deepEqual(Object.keys(BUS_SAFETY_PROFILES).sort(), Object.keys(BUS_TYPES).sort());
for (const [type, profile] of Object.entries(BUS_SAFETY_PROFILES)) {
  const suffix = profile.turn === 'full' ? '' : '-' + profile.turn;
  for (const kmh of [0, 12, 35]) {
    const r = harness(type, 2);
    r.step(kmh, 'right', 12);
    assert.deepEqual(r.starts(), Array(5).fill('right'+suffix), type+' at '+kmh);
    r.step(kmh, 'left');
    assert.equal(r.starts().at(-1), 'left'+suffix);
    r.step(0,'hazard',6); r.step(0,'off',6);
    assert.equal(r.safety.kind,null);
    assert.equal(r.starts().length,6, 'no stale turns or hazard speech');
    r.step(0, 'right', 10, true);
    assert.deepEqual(r.starts().slice(-5), Array(5).fill('reverse'), 'R replaces the turn and loops');
    r.step(0, 'off');
    assert.equal(r.safety.kind, null, 'leaving R stops immediately');
    r.pa.dispose();
  }
}
{
  const r = harness('car');
  r.step(2, 'right', 6); r.step(0,'off',4,true);
  assert.deepEqual(r.log,[]);
}
{
  const r=harness('b8');
  r.step(0,'hazard',1); r.step(-4,'off',1); r.step(20,'off',1);
  assert.deepEqual(r.starts(),[]);
  r.step(14,'off'); assert.deepEqual(r.starts(),['moving']);
  r.step(20,'off'); assert.equal(r.safety.kind,'moving');
  r.step(19.9,'off',3); assert.deepEqual(r.starts(),['moving']);
  r.step(17,'off',10); assert.deepEqual(r.starts(),['moving','moving','moving','moving']);
  r.pa.dispose();
}
{
  const r=harness('e12', 1.5);
  r.step(14,'off');
  r.step(0,'off');
  assert.equal(r.safety.kind,'moving','zero speed does not truncate the sentence');
  r.step(0,'right');
  assert.equal(r.log.at(-2)[0],'stop'); assert.deepEqual(r.log.at(-1).slice(0,3), ['start','right-safe',false]);
  r.step(0,'off');
  assert.equal(r.safety.kind,'right','merely cancelling the switch does not interrupt speech');
  r.pa.announceNext('车站','1路','终点');
  assert.deepEqual(r.log.at(-1),['station chime']);
  assert.equal(r.safety.kind,'right','PA does not cut an active safety recording');
  r.pa.synth={speaking:true,pending:true};
  r.step(0,'left',5); r.step(0,'off',1);
  r.pa.cancelBus(); r.step(0,'off',1);
  assert.deepEqual(r.starts(),['moving','right-safe','left-safe','left-safe','left-safe'], 'new turns loop during PA and do not queue');
  r.pa.announceNext('车站','1路','终点');
  r.step(0,'right',8);
  r.pa.cancelBus(); r.step(0,'right',.1);
  assert.equal(r.starts().filter(v=>v==='right-safe').length,5,'turn continues during 8 s PA');
  r.audio.vol.ambient=0; r.step(0,'right',5); assert.equal(r.safety.kind,null);
  r.audio.vol.ambient=.4; r.step(0,'right',.1); assert.equal(r.safety.kind,'right');
  r.audio.enabled.master=false; r.step(0,'right',5); assert.equal(r.safety.kind,null);
  r.pa.dispose();
}
{
  const r=harness('h12',1);
  r.audio.ctx.currentTime=5;
  r.step(9,'off'); r.step(0,'off',3); assert.equal(r.safety.kind,'moving');
  r.audio.ctx.currentTime=6.01;
  r.step(0,'off'); assert.equal(r.safety.kind,null);
  r.step(15,'left'); r.step(15,'left',4);
  assert.deepEqual(r.starts(),['moving','left-safe'],'faster physics cannot cut short a real clip');
  r.audio.ctx.currentTime=7.30;
  r.step(15,'left'); assert.equal(r.safety.kind,null,'wait between sentences');
  r.audio.ctx.currentTime=7.80;
  r.step(15,'left'); assert.equal(r.safety.kind,'left');
  r.safety.stop();
  assert.equal(r.safety.kind,null);
}
// 真正的 BusPassengerState.updateAudio，区分上/下行、驻车、倒车及下车。
{
  const r=harness(null);
  const bus={typeKey:'b12',id:'ride',lineId:0,rev:true,geo:{stopAt:[]},stopIdx:0,
    doorT:0,state:'drive',blinkR:true,blinkL:false,v:7,s:10};
  const G={city:{lines:[{}]},ann:r.pa,audio:r.audio,safetyWarnings:r.safety};
  const rider = Object.assign(new BusPassengerState(G), {bus,phase:'ride',safetyWarnings:r.safety,
    _rideDoorT:0,_prevState:'drive',_audioStopIdx:0});
  const tick=(n=1)=>{for(let i=0;i<n;i++)rider.updateAudio(.1);};
  tick(45);
  assert.deepEqual(r.starts(),Array(3).fill('right-short')); assert.equal(r.audio.last.indicator,'right');
  assert(r.log[0][2], 'inside gain profile');
  bus.blinkL=true; tick(40); assert.equal(busIndicator(bus),'hazard'); assert.equal(r.starts().length,3);
  bus.blinkL=bus.blinkR=false;
  bus.opsPhase='yard-in'; bus._yard={steering:{shifted:false}}; bus.v=.45;
  tick(40); assert.equal(reversingBus(bus),false); assert.equal(r.starts().length,3);
  bus._yard.steering.shifted=true;
  tick(40); assert.equal(reversingBus(bus),true); assert.deepEqual(r.starts().slice(3),['reverse','reverse','reverse']);
  bus._yard=null; bus.opsPhase='yard-dropoff'; bus.v=0; tick();
  assert.equal(r.safety.kind,null);
  rider.phase='alight'; tick(1); assert.equal(r.safety.bus,null);
  r.pa.dispose();
}
// 同楼层、有距离和左右声像、一次最多一辆；旁车倒车优先，离开后没有尾音。
{
  const r=harness(null);
  const b={typeKey:'e12', x:6, y:0, z:0, state:'drive', blinkL:true, v:1};
  const buses=[b,{...b,x:-16},{...b,x:1,y:4}];
  const viewer={x:0,z:0},camera={matrixWorld:{elements:[-1,0,0]}};
  const tick=(n=1)=>{for(let i=0;i<n;i++)r.safety.nearby(.1,buses,viewer,camera);};
  tick(4);
  assert.equal(r.safety.bus,b); assert.equal(r.log[0][2],false); assert(r.log[0][4]<0);
  Object.assign(buses[1],{opsPhase:'yard-in',_yard:{steering:{shifted:true}}});
  tick(3);
  assert.deepEqual(r.starts(),['left-safe','reverse']);
  assert(r.log.at(-1)[4]>0); assert(r.log.at(-1)[3]<r.log[0][3]);
  viewer.z=40; tick(3); assert.equal(r.safety.bus,null); assert.equal(r.safety.kind,null);
  r.pa.dispose();
}
{
  let dis=0, starts=0, stops=0;
  const node=()=>({gain:{},pan:{},connect(){},disconnect(){dis++;},start(){starts++;},stop(){stops++;}});
  const a = new BusAudio();
  a.ctx={state:'running',currentTime:0,createGain:node,createStereoPanner:node,createBufferSource:node};
  a.gMaster=node();
  assert.equal(a.playBusSafetyWarning('left'),0); assert.equal(dis,0);
  a.busSafetyClips={right:{duration:1.7}};
  assert.equal(a.playBusSafetyWarning('right'),1.7); assert.equal(starts,1);
  a.stopBusSafetyWarning();assert.equal(stops,1);
  a.enabled.ambient=false; assert.equal(a.playBusSafetyWarning('right'),0);
}
const decoded=await decodeBusSafetyRecordings({async decodeAudioData(buf) {
  assert.deepEqual([...new Uint8Array(buf)], [1,2,3]); return {duration:1.5};
}}, {'./bus_safety_recordings/left.mp3':'data:audio/mpeg;base64,AQID',
  './bus_safety_recordings/right.mp3':'https://invalid.test/ignored.mp3',
  './bus_safety_recordings/moving.mp3':'data:audio/mpeg;base64,inva!id'});
assert.deepEqual(decoded,{left:{duration:1.5}});
console.log('Bus warnings: 11 profiles × 3 speeds, turn/reverse loops, simultaneous PA, mute, actual audio clock, AI cabin and single spatial source.');
