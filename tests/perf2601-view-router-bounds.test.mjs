// Isolate the measured limits() hotspot on the actual city. Test-only export
// from the exact source; no production behavior, cost or route edge changes.
// BUSSIM_BASE=../baseline node tests/perf2601-view-router-bounds.test.mjs --variant ../evidence/view-owned/router-r1-variant --count 420
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {buildCity} from '../src/city.js';
import {buildFlowNetworkData} from '../src/flow_network.js';
const base=process.env.BUSSIM_BASE?pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/'):new URL('../../baseline/',import.meta.url);
const vi=process.argv.indexOf('--variant'),variant=vi<0?new URL('../src/',import.meta.url):pathToFileURL(resolve(process.argv[vi+1])+'/');
const paths=[new URL('src/flow_router.js',base),new URL('flow_router.js',variant)];
async function load(path){
  const source=await readFile(path,'utf8'),mark='return {stops,services,walks,stopById,serviceById,nearest,plan,stats,direct};',importMark="from './metro/fare.js'";
  assert(source.includes(mark)&&source.includes(importMark),'unexpected source');
  const code=source.replace(mark,'return {stops,services,walks,stopById,serviceById,nearest,plan,stats,direct,probeLimits:limits};')
    .replace(importMark,'from '+JSON.stringify(new URL('metro/fare.js',path).href));
  return (await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).hydrateFlowNetwork;
}
const city=buildCity(),data=buildFlowNetworkData(city),nets=[],initMs=[];
for(const path of paths){
  const hydrate=await load(path),copy=structuredClone(data),t=performance.now();nets.push(hydrate(copy));initMs.push(performance.now()-t);
}
let seed=2601;
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
// Stable deterministic shuffle. Keep every metro node represented in the
// first sampled interval, and then randomly cover the surface network.
const rail=[],street=[];
for(const [i,s] of data.stops.entries())(s.mode==='metro'?rail:street).push(i);
for(let i=street.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[street[i],street[j]]=[street[j],street[i]];}
const ci=process.argv.indexOf('--count'),limit=process.argv.includes('--all')?data.stops.length:Math.max(256,Number(process.argv[ci+1])||420);
const selected=[...rail,...street].slice(0,limit),sequence=[...selected,...selected.slice(-40),...selected.slice(0,40)];
const hashes=[createHash('sha256'),createHash('sha256')],times=[[],[]],warmTimes=[[],[]];
const buf=arr=>Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength);
for(let k=0;k<sequence.length;k++){
  const dest=sequence[k],result=[];
  for(const j of k%2?[1,0]:[0,1]){
    const t=performance.now();result[j]=nets[j].probeLimits(dest);(k<selected.length?times:warmTimes)[j].push(performance.now()-t);
    hashes[j].update(buf(result[j].d));hashes[j].update(buf(result[j].hops));
  }
  assert.equal(Buffer.compare(buf(result[0].d),buf(result[1].d)),0,'cost lower-bound tree bits for '+dest);
  assert.equal(Buffer.compare(buf(result[0].hops),buf(result[1].hops)),0,'minimum boardings for '+dest);
  assert.deepEqual(result[0].egress,result[1].egress,'egress map '+dest);
}
assert.deepEqual(nets[0].stats,nets[1].stats);
const sha=hashes.map(h=>h.digest('hex'));assert.equal(sha[0],sha[1]);
const stat=a=>{a=[...a].sort((x,y)=>x-y);return {p50:a[a.length>>1],p95:a[Math.floor(.95*(a.length-1))],mean:a.reduce((x,y)=>x+y,0)/a.length,max:a.at(-1)}};
console.log(JSON.stringify({stops:data.stops.length,services:data.services.length,walks:data.walks.length,
 variant:variant.href,distinctColdDestinations:selected.length,totalProbes:sequence.length,
 initMs,limitsColdMs:times.map(stat),limitsRepeatMs:warmTimes.map(stat),stats:nets[1].stats,sha256:sha[0],exactBoundBits:true}));
