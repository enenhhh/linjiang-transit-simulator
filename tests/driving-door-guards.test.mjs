// Dispatch to the production door controller at the existing 0.5 m/s stop threshold.
import assert from 'node:assert/strict';
import {Game} from '../src/game.js';
import {Scoring} from '../src/scoring.js';
const rig=(speed)=>{
  const sounds=[],notes=[],visits=[],service=[];
  const g=Object.assign(Object.create(Game.prototype),{
    phys:{speed},doorOpen:[false,false,false],doorT:[0,0,0],doorCount:3,
    audio:{playDoorOpen:()=>sounds.push('open'),playDoorClose:()=>sounds.push('close')},
    ui:{toast:(s)=>notes.push(s)},scoring:new Scoring(), geo:{stopAt:[{stopId:41}]},
    stopIdx:0, trips:1,dockOk:false,docked:null,stopDelta:()=>9,
    bus:{passengers:[{id:12}]},passengers:{busDoors:(...v)=>visits.push(v),busTerminalAlight:()=>service.push('alight')},
    ann:{announceDoorClosing(){}}
  });
  return {g,sounds,notes,visits,service};
};
for(const speed of [-8,-.501,.501,8])for(const door of [0,1]){
 const {g,notes,sounds,visits,service}=rig(speed);let original=g.bus.passengers[0];
 g.toggleDoor(door);assert.deepEqual(g.doorOpen,[false,false,false]);assert.equal(g.phys.speed,speed);
 assert.deepEqual(sounds,[]);assert.deepEqual(visits,[]);assert.deepEqual(service,[]);assert.equal(g.scoring.score,100);
 assert.equal(g.bus.passengers[0],original);assert.equal(g.docked,null);assert.match(notes[0],/停稳/);
 g.phys.speed=0;assert.deepEqual(g.doorOpen,[false,false,false]);
}
for(const speed of [-.5,-.1,0,.1,.5]){
 const {g,sounds}=rig(speed);g.toggleDoor(1);assert.deepEqual(g.doorOpen,[false,true,true]);assert.equal(g.scoring.score,98);
 g.toggleDoor(0);assert.equal(g.scoring.score,98);assert.deepEqual(sounds,['open','open']);
 // Closing is allowed if a vehicle initially open has drifted.
 g.phys.speed=1;g.toggleDoor(1);g.toggleDoor(0);assert.deepEqual(g.doorOpen,[false,false,false]);assert.equal(g.scoring.score,98);
}
console.log('PASS: opposing motion, articulated doors and threshold; rejected requests do not touch occupants, scoring, motion, service or sound. Valid misdock scores once; closing allowed.');
