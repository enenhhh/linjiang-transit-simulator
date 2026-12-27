import assert from 'node:assert/strict';
import { BusPassengerState } from '../src/explore/state_bus.js';
const stops=[{id:0,name:'首站'},{id:1,name:'学府桥'},{id:2,name:'终点'}];
for (const kind of ['standard','heritage']) {
  const log=[], line={id:0,name:'社区7'}, b={lineId:0,state:'drive',v:2,passengers:[],doorCount:2,
    stopIdx:1,doorT:0,geo:{stopAt:[{stopId:0},{stopId:1},{stopId:2}]}};
  const P={player:{bellFor:null},playerBell(){return this.player.bellFor=1;}};
  const G={player:{},city:{lines:[line],stops},passengers:P,staticMode:false,
    audio:{playBell(v){log.push(['sound',v]);}},hud:{toast(text){log.push(['toast',text]);}}};
  const s=new BusPassengerState(G);
  Object.assign(s,{bus:b,phase:'ride',T:{heritage:kind==='heritage'},_nearBell:()=>kind==='heritage',_nearFront:()=>false,_nearRear:()=>true});
  assert.match(s.prompts().map(p=>p.text).join(' '),/按.*铃/);
  assert(s._requestStop());assert(s._requestStop());
  assert.deepEqual(log,[['sound',kind==='heritage']]);
  assert.match(s.hudStatus().sub,/学府桥.*已按铃/);
  assert.doesNotMatch(s.prompts().map(p=>p.text).join(' '),/按铃/);
  assert(!s.prompts().some(p=>p.text.includes('下车（后门）')));
  Object.assign(b,{state:'dwell',v:0,doorT:1,curStop:1});
  assert.deepEqual(s.prompts().map(x=>x.text),['下车（后门）']);
  P.player.bellFor=null;assert.doesNotMatch(s.hudStatus().sub,/已按铃/);
}
console.log('PASS real ride state owns one persistent status, one ring, no toast/prompt echo, and preserves the rear exit action.');
