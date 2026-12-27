// node tests/follow15.mjs [project] [trace.json]
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const src=pathToFileURL(resolve(process.argv[2]||'.','src')+'/');
const [{buildCity},{Traffic},{DrivingWatch,settleDriveReceipt}]=await Promise.all(['city','traffic','driving_observer'].map(n=>import(new URL(n+'.js',src))));
const rows=JSON.parse(fs.readFileSync(new URL('leader1397.json',import.meta.url)));
const c=buildCity(),line=c.lines.find(l=>l.name==='社区3'),dt=1/60,data=[];
const initial=rows.find(r=>r[0]===635.4167);
function taxi(t){
 let i=rows.findIndex(a=>a[0]>=t);
 if(i<0)return [rows.at(-1)[3],0];
 i=Math.max(i,1);
 const a=rows[i-1],z=rows[i],acc=(z[3]-a[3])/(z[0]-a[0]);return [a[3]+(t-a[0])*acc,acc];
}
const P={T:1.502,a:1.8846,b:1.8636,jUp:1.8256,jDn:2.2372,s0:(4.6584-2.238*1.502*(.5+.5*2.238/9))/(.86+.14*2.238/3)};
const target=u=>P.s0*(.86+.14*Math.min(1,u/3))+u*P.T*(.5+.5*u/9);
for(const kind of ['csv','steady','emergency','short','berth']){
 const T=new Traffic(null,c,null,{driverSeed:365102,timeScale:4,maxBuses:36,passengerRate:0});
 const b=T.addRideBus(line.id,'extreme','b8',false,{pace:10,lane:6,horn:1});
 Object.assign(b.P,P);
 const g=b.geo,F=g.stopAt[0],s=kind==='berth'?F.s-13:g.lines.find(l=>l.node===1180&&l.edge===13325).s-15;
 const v=kind==='csv'?initial[1]:kind==='emergency'?7:kind==='berth'?3:2.25;
 Object.assign(b,{s,v,acc:kind==='csv'?initial[2]:0,pi:0,stopIdx:g.stopAt.findIndex(a=>a.s>s),_humanInspect:true,skipChance:0,laneOffset:0,laneStep:0});
 T._placeBus(b);const watch=T._driverWatch=new DrivingWatch(b,1440,8);
 let gap=kind==='csv'?initial[4]:kind==='steady'?target(v):kind==='emergency'?12:kind==='short'?3:100;
 const ref={type:'car',mode:'lane',id:1397,e:c.edges[b.roadEdge],kind:'taxi',len:4.6,wid:1.8};
 const trace=[],ctx={weather:'clear',timeOfDay:8,grip:1};
 let lastAcc=b.acc,lastCmd=initial[5],stopDist=null;
 for(let i=0;i<(kind==='csv'?143:kind==='steady'?180:540);i++){
  const t=i*dt,[u,acc]=kind==='csv'?taxi(initial[0]+t):kind==='steady'?[v,0]:kind==='short'?[0,0]:[Math.max(0,v-7*t),t<v/7?-7:0];
  T.time+=dt;T._dt=dt;T._rebuildHash(null);
  if(kind!=='berth'){
   const d=gap+(b.len+ref.len)/2;
   Object.assign(ref,{x:b.x+d*Math.sin(b.h),z:b.z+d*Math.cos(b.h),y:b.y,h:b.h,v:u,acc});
   T.hash.add({...ref,ref,speed:u});
  }
  const old=b.v,oldS=b.s,prev=b.state;
  T._updateBus(b,dt,ctx);settleDriveReceipt(T);
  const a=(b.v-old)/dt,cmd=b._humanDrive?.targetA,jerk=(a-lastAcc)/dt;
  gap+=u*dt+.5*acc*dt*dt-(b.s-oldS);
  trace.push({i,t,old,v:b.v,u,gap,acc,a,jerk,cmd,dc:cmd-lastCmd,applied:b.acc,leader:b._humanDrive?.leadId,stage:b._humanDrive?.effectiveJerk,why:b._humanDrive?.overrideReason,reason:b._humanDrive?.followReason,s:b.s,state:b.state});
  lastAcc=a;lastCmd=cmd;
  if(b.v===0)stopDist??=b.s-s;
  if(kind==='berth'&&b.state==='dwell'&&b.doorT>.5)break;
 }
 const frames=watch.history(),events=frames.flatMap(a=>a.events||[]),peak=frames.reduce((x,y)=>x.peakBrake<y.peakBrake?x:y);
 const min=k=>Math.min(...trace.map(a=>a[k]));
 const stats={kind,jerk:min('jerk'),peak:min('a'),minGap:min('gap'),minCmd:min('cmd'),drop:Math.min(...trace.slice(1).map(a=>a.dc)),maxSpeed:Math.max(...trace.map(a=>a.v)),stopDist,events,peakBrake:peak.peakBrake,source:peak.peakSource,hard:trace.filter(a=>a.stage===7).length,clamp:frames.filter(a=>a.clamped).length,final:b.state,offset:F.s-b.s};
 console.log(JSON.stringify(stats));data.push({stats,trace,frames});
}
fs.writeFileSync(process.argv[3],JSON.stringify(data));
const [csv,steady,hard,short,berth]=data.map(d=>d.stats);
assert(csv.jerk>=-4.51&&csv.minGap>2&&csv.drop>-.9);
assert(steady.maxSpeed<2.26&&steady.minGap>4);
assert(hard.hard&&hard.minGap>0&&hard.stopDist&&hard.events.includes('急刹'));
assert(short.hard&&short.minGap>0);
assert(berth.events.includes('停稳归零')&&!berth.events.includes('急刹')&&berth.final==='dwell');
