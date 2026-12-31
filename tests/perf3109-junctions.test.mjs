import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {Traffic:A}=await import(pathToFileURL(resolve(process.argv[2],'src/traffic.js')));
import {Traffic as B} from '../src/traffic.js';
function path(pts){
  const cum=[0];for(let i=1;i<pts.length;i++)cum.push(cum.at(-1)+Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z));
  return {pts,cum,pi:0,ts:0};
}
function traffic(T){
  const t=Object.assign(Object.create(T.prototype),{_tmp2:[],_q:{},time:2,city:{edges:[],nodes:[],
    laneCenter:(e,dir,l,s)=>({x:e.x+e.dir.x*s,z:e.z+e.dir.z*s,h:e.h})},
    _playerLane:()=>({inJunction:1})});
  t.hash={query(x,z,r,out){out.length=0;for(const o of t.peers)out.push(o);return out;}};return t;
}
const P=[];for(let i=0;i<=36;i++)P.push(0,i*2,i*2,0,1);
function fixture(T,k,spy){
  const t=traffic(T),calls=[];let reads=0;
  const a={id:'me',kind:'bus',v:9,h:0,x:0,z:-6,wid:2.5,len:12,roadNode:1};
  t.peers=[];
  for(let j=0;j<8;j++){
    const off=[3.05,3.5,3.5+1e-10,3.5-1e-10,1,-2.8,-4,0][(j+k)%8];
    const n=(k+j)%5===4?11:40;
    const pts=Array.from({length:n},(_,i)=>({x:off+((k+j)%3===1?Math.sin(i*.27)*5:0),z:69-2*i}));
    const ref={...path(pts),mode:'turn',id:`b${j}`,v:7,roadNode:1};
    t.peers.push({ref,x:pts[0].x,z:pts[0].z,h:Math.PI,speed:7,kind:'bus',len:12,wid:2.5});
  }
  for(let j=0;j<4;j++){
    const z=(k*3+j*11)%65;
    const ref={...path([{x:-30,z},{x:0,z},{x:36,z}]),mode:'turn',id:`c${j}`,v:8};
    t.peers.push({ref,x:-30,z,h:Math.PI/2,speed:j===2?0:8,kind:'car',len:4.5,wid:1.9});
  }
  if(k%2)t.peers.reverse();
  if(spy){
    t._parallelSample=function(...args){const answer=T.prototype._parallelSample.apply(t,args);
      calls.push([args[1].ref.id,args[3],args[5],args[6],args[7],answer]);return answer;};
    t._claim=function(o){const c=T.prototype._claim.call(t,o);return new Proxy(c,{get(arr,key){
      if(typeof key==='string'&&/^\d+$/.test(key))reads++;return arr[key];}});};
  }
  function run(){return t._pathYieldP(a,P,72,null,!!(k%2));}
  function snapshot(){return [run(),a._pyObj?.ref.id,a._plV,a._plGap,a._squeeze,a._meetUntil,a._yTo,a._yToT];}
  function verify(){
    const entries=[snapshot(),snapshot()];
    // Refresh all predictions at the same length; stale bounds would miss the new hits.
    ++t.time;for(const o of t.peers){o.x+=4;for(const p of o.ref.pts)p.x+=4;}
    entries.push(snapshot());return {entries,calls};
  }
  return {t,run,verify,get reads(){return reads;}};
}
let oldReads=0,newReads=0,parallel=0,meet=0,finite=0;
for(let k=0;k<48;k++){
  const before=fixture(A,k,true),after=fixture(B,k,true);
  const expected=before.verify(),observed=after.verify();
  assert.deepEqual(observed,expected);oldReads+=before.reads;newReads+=after.reads;
  parallel+=observed.calls.length;meet+=observed.entries.filter(a=>a[5]!=null).length;
  finite+=observed.entries.filter(a=>Number.isFinite(a[0])).length;
}
assert(parallel && meet && finite && newReads<oldReads);
console.log({cases:144,parallel,meet,finite,oldReads,newReads,less:(1-newReads/oldReads)*100});

const timing=[];for(const T of [A,B,B,A]){const f=Array.from({length:12},(_,i)=>fixture(T,i*3,false));for(let i=0;i<120;i++)f[i%12].run();const start=performance.now();for(let i=0;i<1800;i++)f[i%12].run();timing.push({version:T===A?'3108':'3109',ms:performance.now()-start});}console.log(timing);
