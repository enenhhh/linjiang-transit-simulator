import {build} from 'esbuild';
import {chromium} from 'playwright';
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(new URL('../',import.meta.url).pathname),dir=resolve(process.env.BANK_DIR||process.argv[2]);
const files=readdirSync(dir).filter(x=>x.endsWith('.wav')).map(name=>({name,data:readFileSync(resolve(dir,name)).toString('base64')}));
assert.equal(files.length,27);
const {outputFiles}=await build({absWorkingDir:root,bundle:true,write:false,format:'iife',globalName:'Sound',stdin:{resolveDir:root,contents:"export {BusAudio} from './src/audio.js';export {StreetSound} from './src/street_sound.js';export {V4_SYNTH_PROFILE} from './src/compact_v4_engine.js';export {loadCompactV5Bank,isCompactV5Bank} from './src/compact_v5_bank.js';"}});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
try{
 const p=await b.newPage({offline:true});await p.addScriptTag({content:outputFiles[0].text});
 const info=await p.evaluate(async(files)=>{
  let s=1032;Math.random=()=>(s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296;
  const a=new Sound.BusAudio();a.unlock();await a.ctx.resume();
  const p0=Sound.loadCompactV5Bank(a.ctx),p1=Sound.loadCompactV5Bank(a.ctx),bank=await a.ensureCompactV4Bank();const generated=await p0;
  const state={bus:true,ready:true,drive:'evM',soundProfile:'compact_ev_6m',speed:8,motorRpm:2000,motorLoad:.65,doorProgress:0,doorDt:1/60,inside:true};
  a.selectVehicleSound({drive:'evM',soundProfile:'compact_ev_6m'},0);a.update(state);
  const v5=a._v4Voice,arr=Object.values(bank).map(b=>b.getChannelData(0)),samples=arr.reduce((n,d)=>n+d.length,0);
  const defaultInfo={generated:Sound.isCompactV5Bank(bank),samePromise:p0===p1,sameBank:bank===generated&&generated===a._v4Bank,bankSize:Object.keys(bank).length,samples,finite:arr.every(d=>d.every(Number.isFinite)),nonzero:arr.every(d=>d.some(x=>Math.abs(x)>.001)),v5:!!v5?.v5,loops:Object.keys(v5?.loops||{}),sources:v5?.sources.size,status:a.compactV4Status(),hasDoor:!!a._v4Door};
  const pool=new Sound.StreetSound(a);pool.heading=0;const buses=Array.from({length:40},(_,i)=>({id:i,typeKey:'city_electric_6m',x:i+1,z:0,v:5,acc:.8,len:5.98,doorT:0}));
  let max=0;const near=new Set();for(let i=0;i<180;i++){for(const bus of buses)bus.x=1+(i+bus.id)%40;max=Math.max(max,pool._nearby({listener:{x:0,z:0},buses,occupied:null,cabin:false,wet:false},.1,a.ctx.currentTime));for(const v of pool.voices)if(v.compact?.v4)near.add(v.compact.v4)}
  const nearInfo={max,graphs:near.size,allV5:[...near].every(v=>v.v5&&v.bank===bank)};pool.reset();const reset=pool.voices.every(v=>v.bus===null);
  const local=files.map(x=>new File([Uint8Array.from(atob(x.data),c=>c.charCodeAt(0))],x.name,{type:'audio/wav'}));
  await a.installCompactV4Bank(local);a.update(state);const imported={active:!!a._v4Voice&&!a._v4Voice.synthetic&&!a._v4Voice.v5,bank:Object.keys(a._v4Bank).length,oldVoiceReleased:a._v4Voice!==v5,status:a.compactV4Status()};
  const previous=a._v4Bank,broken=local.map(x=>x.name==='horn.wav'?new File([new Uint8Array([0,0,0])],x.name):x);let failed=false;try{await a.installCompactV4Bank(broken)}catch{failed=true}
  const preserved=failed&&a._v4Bank===previous;
  a.update({bus:true,drive:'evM',speed:0,motorLoad:0,motorRpm:0,inside:true});
  const switched=a._v4Voice===null;
  pool.resetV4Bank(a.ctx.currentTime);await new Promise(r=>setTimeout(r,180));
  const released=v5.sources.size===0;await a.ctx.close();
  // Early import concurrent with default bank synthesis must not be overwritten.
  const c=new Sound.BusAudio();c.unlock();await c.ctx.resume();
  const pending=c.ensureCompactV4Bank();await c.installCompactV4Bank(local);const importedBank=c._v4Bank;await pending;
  const racePreserved=c._v4Bank===importedBank&&!Sound.isCompactV5Bank(c._v4Bank);await c.ctx.close();
  return {defaultInfo,nearInfo,reset,imported,preserved,switched,released,racePreserved};
 },files);
 console.log(JSON.stringify(info,null,2));assert(info.defaultInfo.generated&&info.defaultInfo.samePromise&&info.defaultInfo.sameBank&&info.defaultInfo.bankSize===27&&info.defaultInfo.finite&&info.defaultInfo.nonzero&&info.defaultInfo.v5&&info.defaultInfo.loops.length===10&&info.defaultInfo.hasDoor);
 assert.equal(info.nearInfo.max,3);assert.equal(info.nearInfo.graphs,3);assert(info.nearInfo.allV5&&info.reset);
 assert(info.imported.active&&info.imported.bank===27&&info.imported.oldVoiceReleased);assert(info.preserved&&info.switched&&info.released&&info.racePreserved);
 console.log('PASS default V5 27-buffer bank, per-context one promise, nearest 3-voice pool, user-provided generated WAV override, corrupt-bank preservation, concurrent import wins, and release.');
}finally{await b.close()}
