// Exact old/new road routes and timings on an unchanged complete real city.
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {RoadBook} from '../src/taxi/roads.js';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
const old=await import(pathToFileURL(resolve(process.argv[2],'src/taxi/roads.js')));
const city=buildCity(20261029,process.env.PLAN?{plan:JSON.parse(readFileSync(process.env.PLAN,'utf8'))}:undefined);
const a=new old.RoadBook(city),b=new RoadBook(city);let seed=7239;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const sites=[];
for(const e of city.edges){for(const dir of [-1,1]){
 const s=city.usableLength(e)*.5;
 if(a.legal(e,dir,s))sites.push(a.pos(e,dir,s));
}}
assert(sites.length>200);
const pairs=[];
for(let i=0;i<440;i++){
 const p=sites[Math.floor(rand()*sites.length)];
 let q=sites[Math.floor(rand()*sites.length)];
 if(i%3===0){const near=sites.filter(v=>Math.hypot(v.x-p.x,v.z-p.z)<1600);q=near[Math.floor(rand()*near.length)]||q;}
 pairs.push([p,q,i+1]);
}
function profile(road){const t=performance.now(),out=pairs.map(([a,b,n])=>road.path(a,b,n));return {time:performance.now()-t,out,solved:road.solved,hits:road.hits}}
const before=profile(a),after=profile(b);
assert.deepEqual(after.out,before.out);
console.log(JSON.stringify({routes:pairs.length,sites:sites.length,routable:before.out.filter(Boolean).length,beforeMs:before.time,afterMs:after.time,solved:after.solved,cacheHits:after.hits},null,2));
