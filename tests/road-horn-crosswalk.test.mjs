import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { SignalSystem } from '../src/signals.js';
import { Traffic, isMotorway } from '../src/traffic.js';

const city=buildCity(), signals=new SignalSystem(city,7331);
const ground=e=>!isMotorway(e)&&!e.gradeSep&&!e.ramp&&!e.closed&&Math.abs(e.y0||0)<.1&&Math.abs(e.y1||0)<.1&&e.length>55;
function approach(controlled) {
  for (const n of city.nodes) {
    if (signals.isSignalized(n.id)!==controlled || n.edges.length<3) continue;
    for (const id of n.edges) {
      const e=city.edges[id]; if (!ground(e) || !city.canTraverse(e, e.b===n.id?1:-1)) continue;
      return {n,e};
    }
  }
  throw Error('no crossing fixture');
}
function fixture(controlled=false) {
  const t=new Traffic(null,city,signals,{maxBuses:0,maxCars:0,maxPeds:0,driverSeed:49021});
  const {n,e}=approach(controlled), sign=e.b===n.id?1:-1, A=city.nodes[e.a];
  const u=sign>0?e.length-(city.nodeRadius(n.id)-3):city.nodeRadius(n.id)-3;
  const xc=A.x+u*e.dir.x, zc=A.z+u*e.dir.z;
  const side=t._pedSide(e), key=n.id+':'+e.id;
  const p={id:'test-ped',type:'ped',e,u,sd:1,du:sign,node:n.id,k:key,x:xc-side*.12*e.dir.z,z:zc+side*.12*e.dir.x,
    v:1.68,vw:1.2,y:0,h:0,mode:'cross',cs:side*.88,cw:2*side,off:side*.12,offV:-1.68,pauseT:0,life:100,phase:0,seed:8};
  const fx=e.dir.x*sign,fz=e.dir.z*sign;
  const source={x:xc-fx*12,z:zc-fz*12,y:0,h:Math.atan2(fx,fz),len:4.5,wid:1.82,v:0,kind:'sedan'};
  t.peds.push(p);
  t._cwState(key).peds.push(p);t.cwOcc.set(key,1);
  t._rebuildHash(null);
  return {t,p,source,key,xc,zc,side};
}
const base=fixture();
base.t._updatePed(base.p,.05); assert(Math.abs(base.p.v-1.68)<1e-8);
const horn=fixture();
assert.equal(horn.t._cwHit(horn.key,horn.p.e,0,horn.source,10),true);
horn.t.onPlayerHorn(horn.source);
assert(horn.p._hornHurryUntil>horn.t.time+2);
const expire=horn.p._hornHurryUntil;
horn.t._updatePed(horn.p,.05);
assert(horn.p.v>base.p.v+0.6&&horn.p.v<=3.2);
assert.equal(horn.t.cwOcc.get(horn.key),1,'warning must not clear the crossing');
assert(horn.t._cwHit(horn.key,horn.p.e,0,horn.source,10),'still yield to crossing');
horn.t.time+=1;
assert.equal(horn.t._alertCrossingOnHorn(horn.source),0);
assert.equal(horn.p._hornHurryUntil,expire,'rapid honks do not refresh the reaction');
horn.t.time=expire+.01;
horn.t._updatePed(horn.p,.05); assert.equal(horn.p.v,base.p.v);
const signal=fixture(true);
assert.equal(signal.t._alertCrossingOnHorn(signal.source),0,'do not change a signal-controlled crossing');
const isolation=fixture();
const {t,p,source}=isolation;
assert.equal(t._alertCrossingOnHorn({...source,y:6}),0,'upper deck is not the same crossing');
assert.equal(t._alertCrossingOnHorn({...source,h:source.h+Math.PI}),0,'ignore behind the vehicle');
assert.equal(t._alertCrossingOnHorn({...source,h:source.h+Math.PI/2}),0,'ignore a different carriageway direction');
p.mode='waitCross';
assert.equal(t._alertCrossingOnHorn(source),0,'do not induce someone to step off the curb');
p.mode='cross';
let played=0;
Object.assign(source,{honkCd:0,driver:{horn:1,hornCool:9,hornSound:{}}});
t._honk(source,{audio:{hornAt:()=>played++}},'crosswalk');
assert.equal(played,1);
assert(p._hornHurryUntil>t.time);
const duration=p._hornHurryUntil;
t._honk(source,{audio:{hornAt:()=>played++}},'crosswalk');
assert.equal(played,1);assert.equal(p._hornHurryUntil,duration);
const dwelling={...source,x:source.x+Math.sin(source.h)*7,z:source.z+Math.cos(source.h)*7,
  state:'dwell',dwell:8,doorT:1,v:0,len:12,wid:2.55};
t.buses.push(dwelling);
t.onPlayerHorn(source);
assert.equal(dwelling.state,'dwell','a horn must not trigger station door closure');
console.log(JSON.stringify({ordinaryKmh:+(base.p.v*3.6).toFixed(2),alertedKmh:+(1.2*horn.p._hornHurryScale*3.6).toFixed(2),holdSeconds:+expire.toFixed(2)}));
console.log('PASS real unsignalized crossing, expiring stable alert, retained right of way, rear and deck isolation, stopped bus doors.');
