// 可复核的实际游戏控制器 A/B：固定东湖路 15 路直线，解除渲染与随机车流。
// node tests/road-driver-replay.mjs --src=../before/src --json=/tmp/road-before.json
// node tests/road-driver-replay.mjs --check --json=/tmp/road-after.json
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const arg=k=>process.argv.find(v=>v.startsWith('--'+k+'='))?.slice(k.length+3);
const src=arg('src')?pathToFileURL(resolve(arg('src'))+'/'):new URL('../src/',import.meta.url);
const imp=k=>import(new URL(k+'.js',src));
const [{buildCity},{Traffic},{SignalSystem}]=await Promise.all(['city','traffic','signals'].map(imp));
const city=buildCity(20261029), signals=new SignalSystem(city,7331);
const line=city.lines.find(l=>l.name==='15路'), result={line:line.name,road:'东湖路',step:.05,units:{t:'s',v:'m/s',a:'m/s²',offset:'m from curb lane center',gap:'m net clearance',d:'m to signal'},runs:{}};
const make=(driverSeed=7331)=>new Traffic(null,city,signals,{driverSeed,passengerRate:0,maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,busPriority:false});
const rnd=n=>Number(n.toFixed(4));
function experiment(label,{v=0,d=330,red=null,seconds=15,leader,barrier=false,lane=10,pace=10,horn=5,id=1,mode='extreme',dt=.05,scale=1}={}){
  const T=make();T._nid=id;
  const b=T.addRideBus(line.id,mode,null,false,{pace,lane,horn});
  const L=b.geo.lines.find(l=>l.node===1118), e=city.edges[L.edge];
  assert.equal(e.name,result.road);
  const s0=L.s-d-b.len/2-.3;
  Object.assign(b,{v,s:s0,pi:0,acc:0,stopIdx:b.geo.stopAt.findIndex(a=>a.s>s0),laneCooldown:leader?.pass?0:1e6,_skip:false,skipChance:0});
  T._placeBus(b);assert.equal(b.roadEdge,e.id);
  signals.setTimeScale(scale);
  const info=signals.nodes.get(L.node),g=info.groups.get(L.edge);
  signals.time=2*info.cycle-info.offset+(g==='A'?0:info.gA+info.Y+info.R)-(red??0)*scale;
  const c={x:b.x,z:b.z,h:b.h,fx:Math.sin(b.h),fz:Math.cos(b.h)};
  const ahead=(dist,lateral,speed)=>({kind:'sedan',len:4.7,wid:1.82,h:c.h,y:0,speed,x:c.x+c.fx*dist-c.fz*lateral,z:c.z+c.fz*dist+c.fx*lateral});
  const events=[],ctx={timeOfDay:12,weather:'clear',grip:1,player:{x:b.x+10,z:b.z+10,h:0,ped:true,noHash:true},onEvent:e=>events.push({at:rnd(T.time),reason:e.reason})};
  const series=[];
  for(let i=0;i<=Math.round(seconds/dt);i++){
    const t=i*dt, st=signals.rawState(L.node,L.edge);
    const ds=b.s-s0, gap=leader?leader.gap+leader.v*t-ds:null;
    T.extraObstacles.length=0;
    if(leader)T.extraObstacles.push(ahead(leader.gap+(b.len+4.7)/2+leader.v*t,0,leader.v));
    if(barrier)T.extraObstacles.push(ahead(ds,-e.laneWidth,b.v));
    series.push({t:rnd(t),v:rnd(b.v),a:rnd(b.acc),offset:rnd(b.laneOffset),gap:gap===null?null:rnd(gap),d:rnd(d-ds),light:st.color,blink:b.blinkL?'L':b.blinkR?'R':''});
    if(i===Math.round(seconds/dt))break;
    signals.update(dt);T.update(dt,ctx);
    assert(Number.isFinite(b.v+b.x+b.z+b.acc+b.laneOffset));
  }
  const brake=series.find(p=>p.a<-.2);
  const summary={type:b.typeKey,style:b.driverStyle??b.efficiency,accel:b.P.a,brake:b.P.b,peak:rnd(Math.max(...series.map(r=>r.a))),min:rnd(Math.min(...series.map(r=>r.a))),firstBrake:brake?.t??null,brakeGap:brake?.gap??null,
    minOffset:Math.min(...series.map(p=>p.offset)),passed:!!leader&&series.some(p=>p.gap<-(b.len+4.7)&&p.offset<-2.4),
    finalV:series.at(-1).v,finalGap:series.at(-1).gap,finalOffset:series.at(-1).offset,redOverrun:series.some(p=>p.light==='red'&&p.d<-.3),events};
  result.runs[label]={summary,series};
  console.log(label,JSON.stringify(summary));return summary;
}
const launch=experiment('launch');
const approach=experiment('follow',{v:13,seconds:18,leader:{gap:95,v:0}});
const roll=experiment('rolling',{v:10,d:68,red:6,seconds:9});
const hold=experiment('longRed',{v:13,d:100,red:25,seconds:27});
const pass=experiment('pass',{v:11.5,seconds:20,leader:{gap:52,v:4,pass:true}});
const block=experiment('blocked',{v:11.5,seconds:20,leader:{gap:52,v:4,pass:true},barrier:true});
const crawl=experiment('crawl',{v:2.1,d:330,seconds:45,leader:{gap:8,v:2.1},lane:1});
const tail=result.runs.crawl.series.filter(r=>r.t>=30);
let flips=0,last=0;
for(const {a} of tail)if(Math.abs(a)>.1){if(last&&last!==Math.sign(a))flips++;last=Math.sign(a)}
crawl.settled={vMin:Math.min(...tail.map(r=>r.v)),vMax:Math.max(...tail.map(r=>r.v)),aMin:Math.min(...tail.map(r=>r.a)),aMax:Math.max(...tail.map(r=>r.a)),gapMin:Math.min(...tail.map(r=>r.gap)),gapMax:Math.max(...tail.map(r=>r.gap)),flips};
console.log('crawl / last 15s:',crawl.settled);
const styles=[];
for(let i=0;i<36;i++){
  const T=make(7331+i);T._nid=1+i*3;
  const b=T.addRideBus(line.id,'extreme');
  const s={type:b.typeKey,style:b.driverStyle??b.efficiency,a:b.P.a,b:b.P.b,speed:b.speedFactor};styles.push(s);
}
result.extreme=styles;
console.log('36 simulated ride drivers, different accel limits',new Set(styles.map(v=>v.a)).size);
if(arg('json'))writeFileSync(arg('json'),JSON.stringify(result));
if(process.argv.includes('--check')){
  assert(crawl.settled.flips===0&&crawl.settled.vMax-crawl.settled.vMin<.05&&crawl.settled.gapMin>2.4);
  assert(approach.brakeGap>60&&approach.finalGap>=1.2&&approach.finalGap<6&&!approach.finalV);
  assert(!roll.redOverrun&&!hold.redOverrun&&result.runs.longRed.series.some(r=>r.light==='red'&&r.v===0&&r.d<4));
  assert(pass.minOffset<=-3.4&&pass.passed&&Math.abs(pass.finalOffset)<.1&&block.minOffset===0);
  assert(new Set(styles.map(s=>s.a)).size>10);
  assert(result.runs.rolling.series.filter(p=>p.t>0&&p.t<4.5).every(p=>p.a<=.1));
}
