import assert from 'node:assert/strict';
import {mergeStored,settings,defaults} from '../src/settings.js';
import {MetroRide} from '../src/explore/metro_ride.js';
import {BusPassengerState} from '../src/explore/state_bus.js';
import {TramState} from '../src/tram/state.js';
import {createTrain,advance,stops} from '../src/tram/ops.js';
import {PerspectiveCamera} from 'three';
assert.equal(defaults.showRideSpeed,false);
for(const [obj,want] of [[{rev:11,showRideSpeed:true},false],[{rev:12,showRideSpeed:true},true],[{rev:12,showRideSpeed:'true'},false],[{},false]]){
 assert.equal(mergeStored(obj).showRideSpeed,want);
}
const train={lineId:2,path:{stops:[{stationId:0,d:1800}]},d:0,v:12,stopIdx:0,state:'run',load:40};
const m=Object.assign(Object.create(MetroRide.prototype),{train,space:'train',ta:0,M:{stations:[{name:'世纪大道',lines:[2]}]},LA:{lines:new Map([[2,{color:'red'}]])},_dest:()=>'东城',balance:30});
const b={lineId:0,v:14,passengers:[],efficiency:'brisk',state:'drive',geo:{stopAt:[]},stopIdx:0};
const G={settings,city:{lines:[{name:'102路'}],stops:[]},passengers:{player:{}},rideBus:b,rideConfig:{},audio:{update(s){G.sound=s},playDoorClose(){G.soundCount++},playDoorOpen(){}},ann:{},soundCount:0};
const state=Object.assign(new BusPassengerState(G),{bus:b,phase:'ride',_nextStop:()=>({name:'下一站测试'}),_terminalStop:()=>false,_yawRate:.15,_rideDoorT:1,_prevState:'dwell'});
for(const on of [false,true,false]){
 settings.showRideSpeed=on;
 assert.equal(m.hudStatus(G).hideSpeed,!on);assert.equal(m.rightPanel(G).includes('43 km/h'),on);assert.match(m.topPanel(G),/世纪大道/);
 const d=state.hudStatus();assert.equal(d.hideSpeed,!on);assert.equal(d.mode.includes('利落'),on);assert.match(d.sub,/下一站测试/);
}
b.state='closing';b.v=0;for(const t of [1,.98,.89,.22,.001,0]){b.doorT=t;state.updateAudio(1/60);assert.equal(G.soundCount,1)}
b.doorT=.8;state.updateAudio(1/60);b.doorT=.7;state.updateAudio(1/60);assert.equal(G.soundCount,2);
b.v=14;b.state='drive';state.updateAudio(1/60);assert.equal(G.sound.latAccel,2.1);
console.log('OK settings migration, metro status and card, bus style, close/reopen and corner audio input');
const t=createTrain(7,1,true),dt=1/60,views=[0,2,3].map(view=>Object.assign(new TramState({camera:new PerspectiveCamera()}),{net:{view:{models:new Map()}},t,view,z:-2,yaw:0,pitch:0,zoom:1,eyeSide:0,eyeFore:0,side:0,fore:0}));
for(let k=0;k<11000;k++){
 advance(t,dt,{ledgerOpen(){}});
 const before=[t.s,t.v,t.a,t.dir,t.door,t.hold];
 for(const v of views){
  v.updateCamera(dt);assert(v.G.camera.position.toArray().every(Number.isFinite));
  v.side=Math.max(v.side,Math.abs(v.eyeSide));v.fore=Math.max(v.fore,Math.abs(v.eyeFore));
 }
 assert.deepEqual([t.s,t.v,t.a,t.dir,t.door,t.hold],before);
 if(t.i===8&&t.phase==='open'&&t.hold<20)break;
}
assert.equal(t.s,stops[8].s);
for(const v of views){
 console.log('T1',v.view,'max metres',v.side,v.fore,'rest',v.eyeSide,v.eyeFore);
 assert(v.side>.001&&v.side<=.064&&v.fore>.001&&v.fore<=.055&&Math.abs(v.eyeSide)+Math.abs(v.eyeFore)<1e-5);
 v.view=1;v.updateCamera(dt);assert.equal(v.eyeFore,0);assert.equal(v.eyeSide,0);
}
assert(views[1].side>views[2].side&&views[2].side>views[0].side);
