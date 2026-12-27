// Controlled moving-block scenario. Leader trajectory is prescribed, the follower uses
// the game's real ATO + ATP + train dynamics. Flat synthetic rail, 620 passengers, no stop.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const baseline=!!process.env.BUSSIM_BASE;
const base=baseline?pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/'):new URL('../',import.meta.url);
const {TrainDynamics,trainSpec}=await import(new URL('src/metro/train.js',base));
const {ATO,atpSupervise,CBTC}=await import(new URL('src/metro/signal.js',base));
const {ServiceATO,metroStyle,metroEfficiency}=baseline?{}:await import(new URL('src/metro/service_ato.js',base));
const prof={v:new Float32Array([80/3.6]),step:2.5,targets:[]};
const env={tunnel:true,grade:0},dt=.1;
const f=(n,p=3)=>+n.toFixed(p);
const tests=[];
const levels=process.argv.includes('--levels')&&!baseline?[1,2,3,4,5]:[3];
function run(slot,leaderKmh,record,level) {
  const dyn=new TrainDynamics(trainSpec()),style=baseline?null:metroStyle(slot);
  const ato=baseline?new ATO():new ServiceATO(style,level);
  dyn.setPax(620);dyn.v=leaderKmh/3.6;
  let d=0,leaderV=dyn.v,ma=leaderV**2/1.4+leaderV*6+50;
  const points=[];
  let lastDrive=0,lastTime=-Infinity,toggles=0,pull=0,brake=0,fastHigh=-Infinity,fastLow=Infinity,peakA=0,minMA=Infinity;
  for(let i=0;i<2400;i++){
    const t=i*dt;
    const atp=atpSupervise({d,v:dyn.v,grade:0,mode:'ATO',ma,doorsLocked:true,prof});
    assert(!atp.ebTrip,'unexpected emergency brake');
    const cmd=ato.control({d,v:dyn.v,prof,atp,stopD:null,maD:ma,maV:leaderV,dyn,grade:0,env});
    if(atp.sbi){cmd.traction=0;cmd.brake=1;}
    d+=dyn.step(dt,cmd,env);ma+=leaderV*dt;
    const drive=dyn.Ftr>40000?1:dyn.Fe+dyn.Fair>40000?-1:0;
    if(t>=120){
      if(drive===1&&lastDrive!==1)pull++;
      if(drive===-1&&lastDrive!==-1)brake++;
      if(drive&&lastDrive===-drive&&t-lastTime<=3)toggles++;
      peakA=Math.max(peakA,Math.abs(dyn.a));
      fastHigh=Math.max(fastHigh,dyn.v*3.6);fastLow=Math.min(fastLow,dyn.v*3.6);
    }
    if(drive){lastDrive=drive;lastTime=t;}
    minMA=Math.min(minMA,ma-d);
    if(record)points.push({t:f(t,1),v:f(dyn.v*3.6),a:f(dyn.a,4),authority:f(ma-d),traction:f(dyn.Ftr/1000),brake:f((dyn.Fe+dyn.Fair)/1000),phase:ato.phase||ato.binding});
  }
  return {leaderKmh,level,style:style?.code||'default',minMA:f(minMA),vMin:f(fastLow),vMax:f(fastHigh),spread:f(fastHigh-fastLow),peakA:f(peakA),pull,brake,toggles,points};
}
for(const level of levels)for(const v of [18,36,54])for(let i=0;i<(baseline?1:10);i++)tests.push(run(i,v,i===0,level));
console.table(tests.map(({points,...r})=>r));
const output=process.argv.slice(2).find(a=>!a.startsWith('--'));
if(output)await writeFile(output,JSON.stringify({dt,trials:tests}));
if(!baseline){
  const profiles=Array.from({length:1000},(_,i)=>metroStyle(i));
  assert.equal(new Set(profiles.map(p=>p.code)).size,1000);
  for(const p of profiles)for(const k of ['power','brake','coast'])assert(Number.isInteger(p[k])&&p[k]>=1&&p[k]<=10);
  for(const r of tests) {
    assert(r.minMA>0 && !r.toggles && r.peakA<.08 && r.spread<1.0,JSON.stringify({...r,points:undefined}));
    assert(Math.abs(r.vMax-r.leaderKmh)<.55&&Math.abs(r.vMin-r.leaderKmh)<.55);
  }
}

// A fixed, unavailable route is not a station: never inch past the authority while
// waiting for the next signal, and restart promptly when the route becomes free.
if(!baseline) for(const level of levels) for(const interval of [.1,.25,.5]) for(let i=0;i<10;i++) {
  const dyn=new TrainDynamics(trainSpec()), ato=new ServiceATO(metroStyle(i),level);
  dyn.setPax(620);dyn.v=15;
  let d=0,stationary=null,release=0;
  const n=Math.ceil(interval/.1);
  for(let k=0;k<185/interval;k++) {
    const t=k*interval,ma=t<180?318:1800;
    const atp=atpSupervise({d,v:dyn.v,grade:0,mode:'ATO',ma,doorsLocked:true,prof});
    assert(!atp.sbi&&!atp.ebTrip,'unexpected intervention before red signal');
    const cmd=ato.control({d,v:dyn.v,prof,atp,stopD:null,maD:ma,dyn,grade:0,env});
    for(let j=0;j<n;j++)d+=dyn.step(interval/n,cmd,env);
    if(t<180)assert(d<=ma-3,'lost allowance at red signal');
    if(t>80&&t<180) {
      stationary??=d;
      assert(d>300 && d===stationary && dyn.v===0 && !cmd.traction && cmd.hold,'creep while route unavailable');
    }
    if(t>=180)release=dyn.v;
  }
  assert(release>1,'stuck after signal released');
}

// Mixed-operation efficiencies must be stable and well distributed across consist slots.
if(!baseline) {
  for(const seed of [0,1,246813579,4294967295])for(let k=0;k<1000;k+=5){
    const a=Array.from({length:5},(_,i)=>metroEfficiency(k+i,seed));
    assert.deepEqual(a.slice().sort(),[1,2,3,4,5]);
    assert(a.every((v,i)=>metroEfficiency(k+i,seed)===v));
  }
}
