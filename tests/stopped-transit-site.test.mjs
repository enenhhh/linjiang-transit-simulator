// The measured stopped 8 m return sits across the true opposite straight path
// (node 1241). Do not fake right of way or remove the body during approach.
import assert from 'node:assert/strict';import {pathToFileURL,fileURLToPath}from'node:url';import{resolve}from'node:path';
const base=process.argv[2]||fileURLToPath(new URL('..',import.meta.url)),load=k=>import(pathToFileURL(resolve(base,'src',k+'.js')));
const [{Traffic},{buildCity},{carTurnCurve}]=await Promise.all(['traffic','city','junction_paths'].map(load));
const c=buildCity(20261029), e=c.edges[13345],o=c.edges[13344],n=1241;
const p=c.turnCurve(n,e,1,1,o,1,1);assert(p?.length>1);const cum=[0];for(let i=1;i<p.length;i++)cum.push(cum.at(-1)+Math.hypot(p[i].x-p[i-1].x,p[i].z-p[i-1].z));
const a={id:903,e,dir:1,lane:1,lanePos:1,mode:'turn',decision:{node:n,edge:o,dir:1,tt:'straight'},pi:0,pts:p,cum,len:4.75,wid:1.9,v:2.51,y:0};
const k={id:'bus250071',roadNode:n,roadEdge:13344,v:0,h:1.1631249105954578,x:-2498.2967133504517,y:0,z:1368.4689017864278,len:8,wid:2.3};
const T=Object.create(Traffic.prototype);T.city=c;
assert(T._crossLaneStoppedBody(k),'real diagonal bus spans more than one lane width');
const h=Math.atan2(-o.dir.x,-o.dir.z);
assert(!T._crossLaneStoppedBody({...k,h}),'aligned straight bus uses established protection');
assert(!T._crossLaneStoppedBody({...k,roadEdge:null}));

const ss=(a,b)=>{const rr=[a.h,b.h,a.h+Math.PI/2,b.h+Math.PI/2];return Math.max(...rr.map(q=>Math.abs((a.x-b.x)*Math.sin(q)+(a.z-b.z)*Math.cos(q))-[a,b].reduce((v,o)=>v+(Math.abs(Math.cos(o.h-q))*o.len+Math.abs(Math.sin(o.h-q))*o.wid)*.5,0)))}
let longitudinal=-1,score=Infinity;
for(let s=0;s<cum.at(-1);s+=.03){
 T._turnPos(a,s,a);
 const cur=Math.hypot(a.x+2494.6515098,a.z-1376.0426366);
 if(cur<score){score=cur;longitudinal=s;}
}
assert(score<.4,{score,longitudinal});
for(const dt of [.05,.1,.2]){
 const reports=[];
 for(const [name,ob]of [['stopped',k],['empty',null],['upper',{...k,y:10}],['outside',{...k,x:k.x-15}],['wrongJunction',{...k,roadNode:2}]]){
   a.ts=longitudinal;T._turnPos(a,a.ts,a);T._stoppedTransit=new Map([[n,ob?[ob]:[]]]);
   let mn=Infinity,count=0;
   for(let j=0;j<Math.floor(8/dt);j++){
    const lim=T._stoppedTransitLimit(a,0,dt), travel=Math.max(0,Math.min(a.v*dt,lim));if(lim<Infinity)count++;
    a.ts+=travel;T._turnPos(a,a.ts,a);if(ob)mn=Math.min(mn,ss(a,ob));
    if(a.ts>cum.at(-1)+8)break;
   }
   const r={name,dt,count,along:a.ts-longitudinal,minimum:mn<Infinity?mn:null};reports.push(r);
   if(name==='stopped'){assert(mn>.039&&count>5&&a.ts-longitudinal<6,JSON.stringify(r))}
   else assert.equal(count,0,JSON.stringify(r));
 }
 console.log(JSON.stringify(reports));
}
