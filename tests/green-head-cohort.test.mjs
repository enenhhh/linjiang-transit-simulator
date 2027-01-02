// 1,000 previously stationary head drivers using the production driver deck and signalStart timing.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const url=process.env.DRIVER?pathToFileURL(resolve(process.env.DRIVER)):new URL('../src/road_driver.js',import.meta.url);
const {DriverDeck,signalStart,holdForStart}=await import(url);
const rows=[];
for(let seed=1000;seed<2000;seed++){
 const car={id:'ai1',kind:'sedan',type:'car',v:0,h:0};
 new DriverDeck(seed).take(car);
 const lead={obj:null,gap:Infinity,v:0};
 signalStart(car,-1,247,228,.75,'red',2,lead);
 const sampled=car._lightWait.delay; let greenFrame;
 for(let i=0;i<=300;i++){
  signalStart(car,i/60,247,228,.75,'green',40-i/60,lead);
  const acc=holdForStart(car,i/60,1,true);
  if(acc>0){greenFrame=i;break}
 }
 assert.notEqual(greenFrame, undefined);rows.push({seed,sampled,greenFrame});
}
const sec=rows.map(r=>r.greenFrame/60).sort((a,b)=>a-b);
const out={n:sec.length,immediate:sec.filter(s=>s===0).length,median:sec[499],p95:sec[949],p99:sec[989],max:sec.at(-1),over2:sec.filter(s=>s>2).length,rare:sec.filter(s=>s>=1.2).length};
if(!process.env.BASELINE){assert(out.max<=1.8+1/60);assert(out.p95<1.55);assert(out.rare>15&&out.rare<110);assert(sec.filter(s=>s>=.3&&s<=1.1).length>650)}
console.log(JSON.stringify(out));if(process.env.ROWS) (await import('node:fs')).writeFileSync(process.env.ROWS,JSON.stringify(rows));
