import assert from 'node:assert/strict';
import {DriverPower} from '../src/driver_power.js';
import {EnergyPack,energyKind} from '../src/energy.js';
import {BUS_TYPES} from '../src/vehicles.js';
import {BusPhysics} from '../src/physics.js';
import {Game} from '../src/game.js';
import {instrumentState} from '../src/bus_instruments.js';
const base={speed:0,park:true,source:true,gear:'N',throttle:0}, labels={};
let blocks=0;
for(const type of Object.values(BUS_TYPES)) for(const diff of ['easy','normal','hard']){
 const m=new DriverPower(energyKind(type),diff),f=new BusPhysics(type),E=new EnergyPack(type,8);
 assert.equal(m.ready,diff==='easy');assert.equal(instrumentState(type,{cabPhase:m.phase}).cabPhase,m.phase);
 if(!m.ready){
   assert.match(m.action('start',base),/低压/); assert.notEqual(Game.prototype.canShift.call({driverPower:m,phys:f},'N','D'),true);
   E.step(2,0,{auxOn:m.lv});assert.equal(E.auxKW,0);assert.equal(E.soc,E.soc0);
   assert.equal(m.action('lv',base),'');
   for(const cond of [{speed:.2},{park:false},{source:false},{gear:'R'},{gear:'D'},{throttle:.3}]){
     assert(m.action('start',{...base,...cond})); blocks++;
     assert.equal(m.phase,'aux');
   }
   assert.equal(m.action('start',base),'');m.step(.4,{...base,park:false});assert.equal(m.phase,'aux');
   m.action('start',base);m.step(m.seconds-.04,base);assert(!m.ready);m.step(.04,base);assert(m.ready);
 }else assert(m.lv);
 assert.equal(Game.prototype.canShift.call({driverPower:m,phys:f},'N','D'),true);
 assert(m.action('start',{...base,gear:'D'})); assert(m.action('lv',base));assert.equal(m.action('start',base),'');assert.equal(m.phase,'aux');
 assert.equal(m.action('lv',base),'');assert(!m.lv);
 assert.equal(!!m.guidance({gear:'N',handbrake:true},diff),diff==='normal');
 labels[energyKind(type)]={label:m.checkLabel,seconds:m.seconds};
}
console.log(JSON.stringify({cases:33,interlockRejections:blocks,profiles:labels}));
// Check the terminal transition with the production controller and pole mechanism.
// Route planning is a stubbed three-point connector here; actual city berth/direction is in player-bus-duty-browser.
const {ManualTrolley}=await import('../src/trolley_boards.js');
for(const difficulty of ['easy','normal','hard']){
 const t=new ManualTrolley(),d=new DriverPower('trolley','easy'),f={x:1,y:0,z:1,h:0,speed:0},g=Object.assign(Object.create(Game.prototype),{
  trolley:t,driverPower:d,phys:f,input:{state:{gear:'N',handbrake:true}},difficulty,
  traffic:{},bus:{},ui:{toast(){},updateHUD(){}},line:{trolley:true,name:'试验'},trackRoute(){},updateDisplay(){},dirName(){return '试验'},
  trolleyContact(){return {connected:true,poles:[{pitch:.35,yaw:0},{pitch:.35,yaw:0}]};},_trolleyBoards:[],routeS:0
 });
 t.command({stopped:true,here:true,aligned:true});t.step(2,{stopped:true,here:true,contact:g.trolleyContact()});assert(t.powered);
 const path={geo:{},target:{name:'试验站'}};g.startTransfer('turn',path);
 assert(!g.transfer && g._poleDeparture);
 if(difficulty!=='easy'){
   for(let i=0;i<50;i++)g.updateTrolley(.05,{setPolePoses(){}});
   assert(t.powered&&!g.transfer);g.toggleTrolleyPoles();
 }
 for(let i=0;i<27;i++)g.updateTrolley(.05,{setPolePoses(){}});
 assert.equal(g.transfer.kind,'turn');assert.equal(t.mode,'down');assert(d===g.driverPower&&g.driverPower.ready);
 assert.deepEqual(g.input.state,{gear:'N',handbrake:true});
}
console.log('Same cab, READY, N and parking preserved on all three terminal connector transitions. Both manual modes waited for actual pole retraction.');
// Easy-board assistance must never move the poles on a merely projected route marker.
{
 const t=new ManualTrolley(),p={x:0,y:0,z:0,h:0,speed:0},b={...p,s:20};
 const g=Object.assign(Object.create(Game.prototype),{trolley:t,driverPower:new DriverPower('trolley','easy'),phys:p,
  input:{state:{gear:'D',handbrake:false,throttle:0}},difficulty:'easy',line:{trolley:true},routeS:20,_trolleyBoards:[b],
  _valid:true,trolleyContact(){return {connected:this._valid,poles:[{pitch:.35,yaw:0},{pitch:.35,yaw:0}]};},ui:{toast(){}}});
 const ticks=n=>{for(let i=0;i<n;i++)g.updateTrolley(.05,{setPolePoses(){}});};
 p.x=1.1;ticks(80);assert.equal(t.mode,'down');p.x=0;p.h=Math.PI;ticks(80);assert.equal(t.mode,'down');
 p.h=0;p.speed=.21;ticks(80);assert.equal(t.mode,'down');p.speed=0;g._valid=false;ticks(80);assert.equal(t.mode,'down');
 p.x=.01;g._valid=true;g.input.state.throttle=.2;ticks(80);assert.equal(t.mode,'down');g.input.state.throttle=0;
 ticks(17);assert.equal(t.mode,'down');ticks(7);assert.equal(t.mode,'raising');ticks(40);assert(t.powered);
 g.toggleTrolleyPoles();ticks(100);assert.equal(t.mode,'down');p.x=2;ticks(4);p.x=0;ticks(66);assert(t.powered);
}
console.log('Easy helper: rejected four physically unavailable states and held accelerator; waited under correctly aligned board; manual lowering held on this visit; next visit rearmed.');
