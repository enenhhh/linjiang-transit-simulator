// Compare exact V5 formula products against the user's original standalone engine
// (optional path, source code only). No recorded audio or external requests.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
const root=new URL('../',import.meta.url).pathname;
const {outputFiles}=await build({absWorkingDir:root,write:false,bundle:true,format:'iife',globalName:'Sound',stdin:{resolveDir:root,contents:"export * from './src/compact_v5_bank.js';export * from './src/compact_v4_engine.js'"}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage();await p.route('http://localhost:8123/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Formula bank test</title>'}));
 await p.goto('http://localhost:8123/');await p.addScriptTag({content:outputFiles[0].text});
 if(process.env.V5_ENGINE)await p.addScriptTag({content:readFileSync(process.env.V5_ENGINE,'utf8')});
 const rows=await p.evaluate(async()=>{
  const all=[];
  for(const rate of [44100,48000]){
   const c=new OfflineAudioContext(1,rate*2,rate);
   let decoded=0;c.decodeAudioData=()=>{decoded++;throw Error('unexpected decode')};
   const t=performance.now(),pending=Sound.loadCompactV5Bank(c);
   const shared=pending===Sound.loadCompactV5Bank(c),bank=await pending,bankMs=performance.now()-t;
   const expected=globalThis.BusSound?await BusSound.loadBank(c):null;
   let samples=0,unequal=0,peakDiff=0,bytes=0,finite=true,peak=0;
   for(const [k,b] of Object.entries(bank)){
    const data=b.getChannelData(0),ref=expected?.[k]?.getChannelData(0);
    if(expected) {if(!ref||ref.length!==data.length)throw Error('bank structure mismatch '+k)}
    samples+=data.length;bytes+=data.byteLength;
    for(let i=0;i<data.length;i++){const v=data[i];finite&&=Number.isFinite(v);peak=Math.max(peak,Math.abs(v));if(ref){unequal+=v!==ref[i];peakDiff=Math.max(peakDiff,Math.abs(v-ref[i]))}}
   }
   // Also test actual AudioWorklet construction and error fallback. Same already generated bank.
   const prepared=await Sound.prepareV4(c),v=new Sound.CompactV4Voice(c,bank,c.destination,24681357);
   const nativeCount=v.sources.size;
   v.noise?.onprocessorerror?.();
   const fallbackCount=v.sources.size;
   for(let i=0;i<100;i++){const t=i/50;v.update(i<50?34:0,i<50?.7:0,false,t)}
   const d=(await c.startRendering()).getChannelData(0);
   const rms=Math.sqrt(d.reduce((n,x)=>n+x*x,0)/d.length);
   all.push({rate,bank:Object.keys(bank).length,bankMs,shared,generated:Sound.isCompactV5Bank(bank),decoded,samples,bytes,finite,peak,original:!!expected,unequal,peakDiff,prepared,nativeCount,fallbackCount,workletFailed:!v.noise,rms});
  }
  return all;
 });
 for(const r of rows){assert.equal(r.bank,27);assert.equal(r.decoded,0);assert(r.shared&&r.generated&&r.finite&&r.peak<=.911);assert.equal(r.unequal,0);assert.equal(r.peakDiff,0);assert.equal(r.nativeCount,r.prepared?5:15);assert.equal(r.fallbackCount,15);assert(r.workletFailed&&r.rms>.001)}
 console.log(JSON.stringify(rows,null,2));
}finally{await browser.close()}
