// No reference media. Run the original V4 mathematical noise processor and
// analytical filters/oscillators in Chromium's real WebAudio renderer.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {build} from 'esbuild';
const root=new URL('../',import.meta.url).pathname;
const {outputFiles}=await build({absWorkingDir:root,write:false,bundle:true,format:'iife',globalName:'Sound',stdin:{resolveDir:root,contents:"export * from './src/compact_v4_engine.js'"}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage();await p.route('http://localhost:8123/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Original sound test</title>'}));
 await p.goto('http://localhost:8123/');await p.addScriptTag({content:outputFiles[0].text});
 const rows=await p.evaluate(async()=>{
  const result=[];
  for(const worklet of [true,false]){
   const c=new OfflineAudioContext(1,12*48000,48000);
   let convolver=0,decode=0;
   const create=c.createConvolver.bind(c);c.createConvolver=()=>{convolver++;return create()};
   const dc=c.decodeAudioData.bind(c);c.decodeAudioData=(...args)=>{decode++;return dc(...args)};
   if(worklet)await Sound.prepareV4(c);
   const v=new Sound.CompactV4Voice(c,Sound.V4_SYNTH_PROFILE,c.destination,24681357);
   // Fixed-speed traction, same speed coast and regen, then stationary.
   for(let i=0;i<600;i++){const t=i/50,s=t<3?40:t<6?40:t<9?40:0,a=t<3?.9:t<6?0:t<9?-.9:0;v.update(s,a,false,t)}
   const source=v.sources.size,osc=[...v.sources].filter(s=>s instanceof OscillatorNode).length;
   const d=(await c.startRendering()).getChannelData(0),stats=[];
   for(let window=0;window<4;window++){
    let ss=0,peak=0,clip=0;const start=48000*(window*3+1),end=48000*(window*3+3);
    for(let i=start;i<end;i++){const x=d[i];ss+=x*x;peak=Math.max(peak,Math.abs(x));clip+=Math.abs(x)>=1}
    stats.push({rms:Math.sqrt(ss/(end-start)),peak,clip})
   }
   result.push({requestedWorklet:worklet,worklet:!!v.noise,convolver,decode,source,osc,stats,loops:Object.keys(v.loops).length})
  }
  return result;
 });
 for(const r of rows){
  assert.equal(r.requestedWorklet,r.worklet);assert.equal(r.convolver,0);assert.equal(r.decode,0);assert.equal(r.osc,5);assert.equal(r.source,r.worklet?5:15);assert.equal(r.loops,10);
  assert(r.stats[0].rms>r.stats[1].rms);assert(r.stats[2].rms>r.stats[1].rms);assert(r.stats[3].rms<r.stats[1].rms);assert(r.stats.every(s=>s.clip===0&&s.rms>0))
 }
 console.log(JSON.stringify(rows,null,2));
}finally{await browser.close()}
