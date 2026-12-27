// Network soak for the real dispatch/moving-block simulation. Drop the focus option
// to give every train the same integration interval; --far also exercises 0.5s updates.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const base=process.env.BUSSIM_BASE ? pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/') : new URL('../',import.meta.url);
const {buildCity}=await import(new URL('src/city.js',base));
const {MetroOps}=await import(new URL('src/metro/ops.js',base));
const {CBTC}=await import(new URL('src/metro/signal.js',base));
const city=buildCity();
let seed=112233;
Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
const hour=+(process.env.METRO_HOUR||8), steps=+(process.env.METRO_SECONDS||3600)*4;
const atoSeed=+(process.env.METRO_SEED||12345),preset=+(process.env.METRO_TIER||0);
const op=new MetroOps(city,{timeOfDay:hour,atoSeed,atoEfficiency:preset});
const state=()=>({arrivals:0,terminal:0,departure:0,turns:0,skips:0,eb:0,sbi:0,overlaps:0,warn:0,worstErr:0,maxSpeed:0,brakeFull:0,powerBrakeSwaps:0,rollingBack:0,holdSeconds:0});
const trips=new Map(),times={},roles={};
const details=[], data={trains:op.trains.length,profiles:new Set(op.trains.map(t=>t.atoStyle?.code)).size,seconds:steps/4,hour,lines:{},issues:details};
if(!process.env.BUSSIM_BASE){
  data.atoSeed=atoSeed;data.preset=preset;
  data.efficiencyCounts=Array.from({length:5},(_,i)=>op.trains.filter(t=>t.atoEfficiency===i+1).length);
  assert.equal(data.efficiencyCounts.reduce((a,b)=>a+b,0),op.trains.length);
  if(!preset)assert(Math.max(...data.efficiencyCounts)-Math.min(...data.efficiencyCounts)<=1);
  else assert.equal(data.efficiencyCounts[preset-1],op.trains.length);
}
for(const k of op.lines.keys()) data.lines[k]=state(); data.lines['10E']=state();
const key=t=>t.express?'10E':t.lineId;
function log(t,tag,more={}) {
  if (details.length<50) details.push({time:op.time,id:t.id,line:key(t),dir:t.dir,d:t.d,v:t.v,ma:t.ma-t.d,why:t.maReason,stop:t.nextStop?.d-t.d,phase:t.ato.phase,style:t.atoStyle,level:t.atoEfficiency,tag,...more});
}
op.onEvent=(type,e)=>{
 const t=op.trainById(e.train);if(!t)return;
 const stats=data.lines[key(t)];
 if(type==='arrive'){stats.arrivals++;stats.worstErr=Math.max(Math.abs(e.err),stats.worstErr);}
 const direction=key(t)+':'+t.dir;
 if(type==='depart'&&e.station===t.path.stops[0].stationId) trips.set(t,op.time);
 if(type==='depart'&&e.station===t.path.stops[Math.floor(t.path.stops.length/2)].stationId&&op.time>=1200)(times[direction]??=[]).push(op.time);
 if(type==='terminal') {
   stats.terminal++;
   if(trips.has(t)){(roles[direction]??=[]).push(op.time-trips.get(t));trips.delete(t);}
 }
 if(type==='depart')stats.departure++;
 if(type==='turnback')stats.turns++;
 if(type==='skip'){stats.skips++;log(t,'skip');}
 if(type==='atpEB'){stats.eb++;log(t,'eb-'+e.reason);}
};
const flags={timeOfDay:hour}; if(process.argv.includes('--far')){flags.focus={x:0,z:0};flags.wet=true;}
console.time('network');
const cur=new WeakMap();
let output=process.argv.slice(2).find(x=>!x.startsWith('--'));
for(let i=0;i<steps;i++) {
 op.update(.25,flags);
 for(const t of op.trains) {
  const s=data.lines[key(t)];
  let row=cur.get(t);
  if(!row){row={style:t.atoStyle,level:t.atoEfficiency};cur.set(t,row);}
  if(t.atoStyle){assert.equal(row.style,t.atoStyle,'profile changed during duty');assert.equal(row.level,t.atoEfficiency,'level changed during duty');}
  if(t.sbi&&!row.sbi){s.sbi++;log(t,'sbi');} row.sbi=t.sbi;
  if(t.atp?.warn&&!row.warn)s.warn++;row.warn=t.atp?.warn;
  if(t.a<=-1&&!row.hard)s.brakeFull++;row.hard=t.a<=-1;
  const force=t.dyn.Ftr-t.dyn.Fe-t.dyn.Fair;
  if(t.state!=='run'||t.v<1)row.strong=0;
  else if(Math.abs(force)>100000) {
    if(row.strong===-Math.sign(force)&&op.time-row.lastStrong<=3)s.powerBrakeSwaps++;
    row.strong=Math.sign(force);row.lastStrong=op.time;
  }
  if(t.v<-.05&&!row.back){s.rollingBack++;log(t,'roll-back');}row.back=t.v<-.05;
  if(t.state==='run'&&t.v<.05&&t.tState>4&&t.nextStop?.d-t.d>1)s.holdSeconds+=.25;
  if(!process.env.BUSSIM_BASE&&t.state==='run'&&t.nextStop&&t.v===0){
    assert(t.d<=t.nextStop.d+CBTC.window,'stopped beyond platform and unable to open '+t.id);
  }
  s.maxSpeed=Math.max(s.maxSpeed,Math.round(t.v*36)/10);
 }
 if(i%4===0){
  if(!process.env.BUSSIM_BASE)assert.equal(new Set(op.trains.map(t=>t.atoStyle.code)).size,op.trains.length);
  for(const ln of op.lines.values())for(let a=0;a<ln.trains.length;a++)for(let b=a+1;b<ln.trains.length;b++){
    const t=ln.trains[a],o=ln.trains[b];
    for(const p of t.occ)for(const q of o.occ)if(p.elem===q.elem&&Math.min(p.sMax,q.sMax)-Math.max(p.sMin,q.sMin)>.1){
      data.lines[key(t)].overlaps++;log(t,'overlap',{other:o.id});
    }
  }
 }
 if(i%2400===2399)console.log('elapsed:',op.time);
}
console.timeEnd('network');
data.service={};
for(const [name,x] of Object.entries(times)){
 const target=op.headway(parseInt(name,10)),mean=(x.at(-1)-x[0])/(x.length-1), runs=roles[name]||[];
 data.service[name]={target,mean:+mean.toFixed(1),deviate:+(100*(mean/target-1)).toFixed(1),departures:x.length,completed:runs.length,meanTrip:runs.length?+(runs.reduce((a,b)=>a+b,0)/runs.length).toFixed(1):null};
}
console.table(data.lines);console.table(data.service);
console.log('trains:',data.trains,'active profiles:',data.profiles,'first issues:',details.slice(0,3));
if(output)await writeFile(output,JSON.stringify(data,null,2));
if(!process.env.BUSSIM_BASE)for(const [id,s] of Object.entries(data.lines)){
  assert.equal(s.overlaps,0,'overlap '+id);assert.equal(s.skips,0,'skip '+id);
  assert.equal(s.eb,0,'EB '+id);assert.equal(s.rollingBack,0,'rollback '+id);assert(s.worstErr<=CBTC.window);
  if(steps>=14400&&hour===8){
    assert(s.terminal>=2,'stalled '+id);assert(s.arrivals>=25,'no service '+id);
    assert(s.worstErr<.15,'lost stopping precision '+id);
  }
}
