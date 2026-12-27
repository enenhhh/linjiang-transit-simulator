// node tests/metro-ato-curves.test.mjs [--levels] [output.json]
// BUSSIM_BASE points at a second checkout for the same controlled run on the original ATO.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = process.env.BUSSIM_BASE ? pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/') : new URL('../',import.meta.url);
const {buildCity} = await import(new URL('src/city.js',base));
const {MetroOps} = await import(new URL('src/metro/ops.js',base));
const {CBTC} = await import(new URL('src/metro/signal.js',base));
const city=buildCity();
function runLevel(level) {
  const op=new MetroOps(city,{timeOfDay:8,trains:false,maxTrains:1,atoEfficiency:level,atoSeed:12345});
  const line=1, ln=op.lines.get(line), P=ln.ref[1].path, [origin,next]=P.stops;
  const dt=.1, passengerCount=620, count=10;
  const names=[origin,next].map(p=>city.metro.stations[p.stationId].name);
  const data={line,from:names[0],to:names[1],metres:next.d-origin.d,dt,passengerCount,runs:[]};
  const f=(v,n=4)=>+v.toFixed(n);
  let emergencies=0, skips=0;
  op.onEvent = type=>{if(type==='atpEB')emergencies++;if(type==='skip')skips++;};
  for(let i=0;i<count;i++){
    // Same 6-car type, track, station pair, passenger load, weather and scheduled departure.
    // A single train on the network isolates the ATO from traffic and dispatch delays.
    const t=op._spawnAtTerminal(ln,'A','+',op.time+20);
    assert(t);
    if(!process.env.BUSSIM_BASE)assert.equal(t.atoEfficiency,level);
    for(let j=0;j<300 && t.state!=='run';j++) op.update(dt,{timeOfDay:8});
    assert.equal(t.state,'run');
    t.dyn.setPax(passengerCount);
    const style=t.atoStyle || null, samples=[];
    const start=op.time, d0=t.d, energy0=t.dyn.kWh.net;
    const sample=()=>samples.push({
      t:f(op.time-start,2),v:f(t.v*3.6),a:f(t.a),d:f(t.d-d0,3),
      traction:f(t.dyn.Ftr/1000,3),brake:f((t.dyn.Fe+t.dyn.Fair)/1000,3),
      limit:f(t.atp.vPerm*3.6,2),phase:t.ato.phase || t.ato.binding || 'hold'
    });
    sample();
    for(let j=0;j<1550&&t.state==='run';j++) {op.update(dt,{timeOfDay:8});sample();}
    assert.equal(t.stationId,next.stationId,'failed to stop');
    assert(Math.abs(t.stopErr)<CBTC.window);
    assert(t.v===0 && t.inWindow && t.doors.state(t.doorSide)==='opening');
    const run={id:t.id,style,
      seconds:f(op.time-start,2),peakKmh:f(Math.max(...samples.map(s=>s.v)),2),
      accelAt6s:samples[60].a,minAccel:Math.min(...samples.map(s=>s.a)),
      brakeAt20: samples.find(s=>s.d>=data.metres-20).a,
      brakeAt1: samples.find(s=>s.d>=data.metres-1).a,
      coastSeconds:f(dt*samples.filter(s=>s.v>5&&!s.traction&&!s.brake).length,2),
      stopError:f(t.stopErr,4),rePowerFinal400:samples.filter(s=>s.d>=data.metres-400 && s.traction>10).length*dt,
      netKWh:f(t.dyn.kWh.net-energy0,3),samples
    };
    data.runs.push(run);
    op._removeTrain(t,'probe');
  }
  assert.equal(emergencies,0);assert.equal(skips,0);
  console.table(data.runs.map(({samples,style,...r})=>({...r,style:style ? style.code : 'default'})));

  if(!process.env.BUSSIM_BASE){
    const runs=data.runs;
    assert.equal(new Set(runs.map(r=>r.style.code)).size,count);
    assert(new Set(runs.map(r=>Math.round(r.accelAt6s*100))).size>=4);
    assert(new Set(runs.map(r=>Math.round(r.brakeAt20*100))).size>=4);
    for(const r of runs) {
      assert(r.coastSeconds>10,'no meaningful coasting');
      assert(r.seconds<114 && r.seconds>89,'outside running time window');
      assert(r.minAccel>-.99,'unnecessary full-service brake');
      assert(Math.abs(r.brakeAt1)<Math.abs(r.brakeAt20)*.8,'brake did not taper');
      assert(Math.abs(r.stopError)<.12);
      assert(r.samples.every(s=>s.v<=s.limit+1));
    }
  }
  return data;
}
const output=process.argv.slice(2).find(s=>!s.startsWith('--'));
const multi=process.argv.includes('--levels')&&!process.env.BUSSIM_BASE;
const result=multi?{levels:[1,2,3,4,5].map(level=>({...runLevel(level),level}))}:runLevel(3);
if(output)await writeFile(output,JSON.stringify(result));
if(multi)for(let j=1;j<5;j++) {
  const low=result.levels[j-1].runs, high=result.levels[j].runs;
  for(let i=0;i<low.length;i++){
    assert.equal(low[i].style.code,high[i].style.code);
    assert(high[i].seconds<low[i].seconds,'higher level failed to improve running time');
  }
}
