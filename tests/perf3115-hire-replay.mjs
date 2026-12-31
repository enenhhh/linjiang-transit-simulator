import fs from 'node:fs';import assert from 'node:assert/strict';import{createHash}from'node:crypto';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import{buildCitySteps}from '../src/city.js';import{installCorridor}from '../src/tram/ops.js';import{RoadBook as New}from '../src/taxi/roads.js';
if(process.argv.length<4)throw Error('usage: node tests/perf3115-hire-replay.mjs <3114 source root> <actual offer-entry.json>');
const base=resolve(process.argv[2]),{RoadBook:Old}=await import(pathToFileURL(resolve(base,'src/taxi/roads.js')));
const html=fs.readFileSync(resolve(base,'dist_single/index.html'),'utf8'),at=html.indexOf('{"seed":20261029,"routes":'),plan=JSON.parse(html.slice(at,html.indexOf("')",at)));
let rng=7331;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);const it=buildCitySteps(20261029,false,{plan});let o;while(!(o=it.next()).done);const c=o.value;installCorridor(c);
const source=resolve(process.argv[3]),raw=JSON.parse(fs.readFileSync(source));assert.equal(raw.offers.reduce((n,o)=>n+o.paths,0),raw.pathSamples.length);
const point=p=>p&&({edge:p[0],dir:p[1],s:p[2]});
let i=0;const requests=raw.offers.map(o=>({id:o.id,demandId:o.demandId,now:o.now,paths:Array.from({length:o.paths},()=>{const p=raw.pathSamples[i++];return[point(p.a),point(p.b),o.now]})}));assert.equal(i,raw.pathSamples.length);
function stat(a){const v=[...a].sort((x,y)=>x-y),n=v.length;return{n,mean:v.reduce((s,x)=>s+x,0)/n,p50:v[Math.ceil(n*.5)-1],p95:v[Math.ceil(n*.95)-1],p99:v[Math.ceil(n*.99)-1],max:v.at(-1),gt20:v.filter(x=>x>20).length,gt50:v.filter(x=>x>50).length,sum:v.reduce((s,x)=>s+x,0)}}
function run(R){const road=new R(c),results=[],times=[],pathTimes=[];for(const req of requests){const t=process.threadCpuUsage(),out=[];for(const p of req.paths){const s=process.threadCpuUsage();out.push(road.path(...p));const d=process.threadCpuUsage(s);pathTimes.push((d.user+d.system)/1000)}const d=process.threadCpuUsage(t);results.push(out);times.push((d.user+d.system)/1000)}return{results,offers:stat(times),paths:stat(pathTimes),solved:road.solved,hits:road.hits}}
const results=[];let digest;
for(let j=0;j<3;j++){
 const v=j%2?[run(New),run(Old)].reverse():[run(Old),run(New)];assert.deepEqual(v[0].results,v[1].results);
 digest=createHash('sha256').update(JSON.stringify(v[0].results)).digest('hex');
 results.push(v.map(({results,...r})=>r));console.log(JSON.stringify({trial:j,route:raw.route,offers:requests.length,paths:i,digest,pair:results.at(-1)}));
}
const result={source,route:raw.route,requests:requests.length,paths:i,digest,results};
if(process.env.OUT)fs.writeFileSync(process.env.OUT,JSON.stringify(result,null,2));
