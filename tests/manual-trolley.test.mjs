import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {BUS_TYPES} from '../src/vehicles.js';
import {BusPhysics} from '../src/physics.js';
import {buildTrolleyWires} from '../src/trolley.js';
import {trolleyBoards,trolleyBoardStatus,ManualTrolley} from '../src/trolley_boards.js';
import {solveTrolleyRouteContact} from '../src/trolley_contact.js';

const city=buildCity();
let count=0;
for (const line of city.lines.filter(l=>l.trolley)) for (const rev of [false,true]){
  const geo=city.routeGeometry(line,rev), boards=trolleyBoards(geo);
  assert(boards.length > 4);
  assert(boards[0].s - Math.max(0,geo.stopAt[0].s-45) < 35);
  for(const p of boards){
    const status=trolleyBoardStatus(boards,p,p.s);
    const wire=solveTrolleyRouteContact(p,geo,p.s,{attachTolerance:.45});
    assert.equal(status.here,p);
    assert(wire.connected, `${line.name} ${rev} @ ${p.s}`);
    assert.equal(trolleyBoardStatus(boards,{...p,h:p.h+Math.PI},p.s).here,null);
    assert.equal(trolleyBoardStatus(boards,{...p,y:p.y+5.75},p.s).here,null);
    assert.equal(trolleyBoardStatus(boards,{...p,x:p.x+Math.cos(p.h)*1.4,z:p.z-Math.sin(p.h)*1.4},p.s).here,null);
    count++;
  }
}
const root=buildTrolleyWires(city);
assert(root.userData.stats.boards >= 80 && root.userData.stats.boards <= count);
const rail=new ManualTrolley(), contact={connected:true}, waiting={stopped:true,here:true,contact};
assert.match(rail.command({stopped:false,here:true,aligned:true}),/停车/);
assert.match(rail.command({stopped:true,here:false,aligned:true}),/集电板/);
for(let k=0;k<60;k++) rail.step(.05,waiting);
assert.equal(rail.mode,'down');
assert.equal(rail.command({stopped:true,here:true,aligned:true}),'');
for(let k=0;k<40;k++) rail.step(.05,waiting);
assert(rail.powered);
for(let k=0;k<8;k++) rail.step(.05,{stopped:false});
assert(rail.powered);
for(let k=0;k<25;k++) rail.step(.05,{stopped:false});
assert(!rail.powered);
for(let k=0;k<75;k++) rail.step(.05,waiting);
assert.equal(rail.mode,'down','no automatic reconnection');
rail.command({stopped:true,here:true,aligned:true});
assert.equal(rail.step(.05,{...waiting,stopped:false}),'aborted');

function run(key,n, ctrl, start=0, loadMass=0){
  const p=new BusPhysics(BUS_TYPES[key]);
  p.speed=start;
  for(let i=0;i<n;i++) p.step(.01,ctrl,{loadMass});
  return p;
}
const full={gear:'D',throttle:1}, coast={gear:'D'};
assert(run('e12',100,full).speed > run('b10',100,full).speed*1.42);
assert(run('b18',300,full).speed < run('b8',300,full).speed);
assert(run('e12',300,full,0,5000).speed < run('e12',300,full).speed*.8);
assert(run('e12',250,coast,10).speed < run('b10',250,coast,10).speed-1);
assert(run('e12',300,{gear:'D',brake:.55},7).speed < .02);
assert(run('b10',1300,full)._gearIdx > 0);
assert(run('b8',100,{gear:'D',handbrake:true,throttle:1}).speed === 0);
assert(run('e12',1200,{gear:'R',throttle:1}).speed > -3.52);
console.log(`Manual trolley: ${count} aligned board fixtures, ${root.userData.stats.boards} placed, all 6 directions, interlocks and loss/rearm; ride profiles/load/braking validated.`);
