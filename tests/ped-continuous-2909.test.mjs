// Seeded real-map regression. Optional argument: path to read-only 2908 source.
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const root=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../',import.meta.url));
const {buildCity}=await import(pathToFileURL(resolve(root,'src/city.js')));
const {Traffic}=await import(pathToFileURL(resolve(root,'src/traffic.js')));
const {readFileSync,writeFileSync}=await import('node:fs');
const from=process.env.PED_MAP_FIXTURE;
const city=from?(()=>{const a=JSON.parse(readFileSync(from));return {...a,edgeHalfWidth:e=>e._hw,nodeRadius:n=>a.nodes[typeof n==='object'?n.id:n]._r};})():buildCity(20261029);
if(!from&&process.env.PED_SAVE_FIXTURE){const {nodes,edges,sidewalk}=city;
  const keys=(o,ks)=>Object.fromEntries(ks.filter(k=>o[k]!=null).map(k=>[k,o[k]]));
  writeFileSync(process.env.PED_SAVE_FIXTURE,JSON.stringify({sidewalk,
  nodes:nodes.map(n=>({...keys(n,['id','x','z','edges','outer','signal','roundaboutId','y']),_r:city.nodeRadius(n)})),
  edges:edges.map(e=>({...keys(e,['id','a','b','length','dir','removed','closed','outer','bridge','elevated','gradeSep','ramp','tunnel','roundaboutRole','noPed','y0','y1','cls','sw']),_hw:city.edgeHalfWidth(e)}))}));}
const baseline=typeof Traffic.prototype._pedCorner!=='function';
let green=false; const t=Object.assign(Object.create(Traffic.prototype),{city,time:1,signals:{pedState:()=>({walk:green,remain:30}),timeScale:1},hash:{query:()=>[]},cwSt:new Map(),cwOcc:new Map(),_tmp:[]});
const dt=1/60,ids=[426,437,440],results={baseline,audit:[],curbs:null,signals:[],twoArm:null};
const pos=(p)=>({x:p.x,z:p.z}),dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const walker=(id,e,sd,offset,approach,vw=1.4)=>{
  const du=e.b===id?1:-1,rad=city.nodeRadius(id),edgeEnd=du>0?e.length-rad:rad;
  const p={id:'test',life:Infinity,e,du,sd,u:edgeEnd+du*approach,latOff:offset,phase:0,vw,v:vw,mode:'walk',h:Math.atan2(du*e.dir.x,du*e.dir.z)};
  return Object.assign(p,t._pedPos(p));
};
for(const id of ids){
  const e=city.edges[city.nodes[id].edges[0]],starts=[];let changed=0,big=0,max=0;
  for(let i=0;i<80;i++){const p=walker(id,e,i%2?1:-1,0,3-.015),a=pos(p);
    t._updatePed(p,dt);const move=dist(a,p);max=Math.max(max,move);if(move>1)big++;if(e!==p.e){changed++;starts.push(move);}
  }
  results.audit.push({id,attempts:80,edgeChangedImmediately:changed,overOneMeter:big,maxStep:max,minSwitch:starts.length?Math.min(...starts):null});
  if(!baseline)assert(max<=1.4*dt+1e-7);
}
console.log('AUDIT '+JSON.stringify(results.audit));
// Controlled shape check uses actual rendered curb of both arms, independent of the production connector.
if(!baseline){
  const avoided=[],classes={onPavement:{traversals:0,avoided:0},outerTrack:{traversals:0,avoided:0}};let traversals=0,cornerSteps=0,maxRatio=0,minClear=Infinity,invalidClear=0,maxHeadingRate=0;
  function curb(n,e,sd){
    const k=e.a===n.id?1:-1,x=e.dir.x*k,z=e.dir.z*k,sw=city.edgeHalfWidth(e)*sd*k,r=city.nodeRadius(n);
    return {x:n.x+x*r-z*sw,z:n.z+z*r+x*sw};
  }
  for(const id of ids){const n=city.nodes[id];for(const en of n.edges)for(const sd of [-1,1])for(const step of [1/30,1/60,1/120])for(const lateral of [0,.75]){
    const kclass=lateral===0?'onPavement':'outerTrack'; const e=city.edges[en],r=city.nodeRadius(id);
    let p;for(let attempt=0;attempt<100;attempt++){p=walker(id,e,sd,sd*lateral,-.005);t._updatePed(p,step);if(p.mode==='corner')break;}
    if(p.mode!=='corner'){
      const q=walker(id,e,sd,sd*lateral,-.005),c0=t._pedCorner(q,n,r);
      if(c0){assert.equal(p.e,c0.e,'unexpected empty/instant connector');}else{
        let safe=false;for(let k=0;k<100;k++){const alt=walker(id,e,sd,sd*lateral,-.005),old=pos(alt),du=alt.du;t._updatePed(alt,step);
          if(alt.e.id===e.id&&alt.du===-du){assert(dist(old,alt)<=alt.vw*step+1e-7);safe=true;break;}}
        assert(safe,'nontraversable corner must turn back on the same sidewalk');}
      classes[kclass].avoided++;avoided.push({id,en,sd,step,lateral,instant:!!c0}); continue;
    } const target=p._corner.e,ts=p._corner.sd;
    const a=curb(n,e,sd),b=curb(n,target,ts),sideOf=q=>(b.x-a.x)*(q.z-a.z)-(b.z-a.z)*(q.x-a.x),inner=Math.sign(sideOf(n));
    assert(inner);let steps=0;
    while(p.mode==='corner'&&steps++<5000){const before=pos(p),h=p.h;t._updatePed(p,step);
      maxRatio=Math.max(maxRatio,dist(p,before)/(p.vw*step));maxHeadingRate=Math.max(maxHeadingRate,Math.abs(Math.atan2(Math.sin(p.h-h),Math.cos(p.h-h)))/step);
      const clearance=-inner*sideOf(p)/dist(a,b);minClear=Math.min(minClear,clearance);if(clearance < -1e-6)invalidClear++;cornerSteps++;
    }assert.equal(p.e,target);assert.notEqual(e.id,target.id);assert.equal(p.sd,ts);
    for(let j=0;j<20;j++){const h=p.h,before=pos(p);t._updatePed(p,step);maxRatio=Math.max(maxRatio,dist(p,before)/(p.vw*step));maxHeadingRate=Math.max(maxHeadingRate,Math.abs(Math.atan2(Math.sin(p.h-h),Math.cos(p.h-h)))/step);}
    traversals++;classes[kclass].traversals++;
  }}
  results.curbs={traversals,classes,avoided,cornerSteps,maxRatio,minClear,invalidClear,maxHeadingRate};
  console.log('CURBS '+JSON.stringify(results.curbs)); assert.equal(classes.onPavement.traversals,72,'all 24 on-pavement corners must physically traverse at all three timesteps');assert.equal(invalidClear,0);assert(maxRatio<1.000001);assert(maxHeadingRate<=5.000001);
  // Real two-arm cases: numerical smoke for both sweep and miter/fallback, no crossing of distant arms.
  const two={connections:0,polylineConnections:0,segments:0,observedNodes:[],maxStepRatio:0};
  for(const n of city.nodes){if(!n||n.edges.length!==2||n.signal||n.outer)continue;
    const e=city.edges[n.edges[0]];for(const sd of [1,-1]){const p=walker(n.id,e,sd,0,-.002);t._updatePed(p,dt);if(p.mode!=='corner')continue;
      if(p._corner.pts.length>2)two.polylineConnections++;two.segments+=p._corner.pts.length-1;two.observedNodes.push(n.id);two.connections++;
      for(let k=0;k<20000&&p.mode==='corner';k++){const a=pos(p);t._updatePed(p,dt);two.maxStepRatio=Math.max(two.maxStepRatio,dist(a,p)/(p.vw*dt));}
      assert.notEqual(p.e.id,e.id);
    }if(two.connections>=12&&two.polylineConnections>0)break;
  }assert(two.connections>=12);assert(two.polylineConnections>0);assert(two.maxStepRatio<1.000001);results.twoArm=two;
}
// Real zebra wait/reserve/clear behavior in both directions for ambient and directed agents.
for(const id of ids)for(const sd of [-1,1])for(const directed of [false,true]){
  const e=city.edges[city.nodes[id].edges[0]],ambient=walker(id,e,sd,directed?0:sd*.86,3);
  const p=directed?t.passengerAtCrosswalk({...ambient,id:'pass'}, {cw:{node:id,edge:e.id},sd,u:ambient.u},1.4):ambient;
  p.mode='waitCross';p.node=id;p.wait=0;const start=pos(p),key=id+':'+e.id;
  const step=()=>{t.time+=dt;directed?t.stepPassengerCrosswalk(p,dt):t._updatePed(p,dt);};
  green=false;for(let i=0;i<20;i++)step();
  assert.equal(p.mode,'waitCross');assert(dist(start,p)<1e-6);assert.equal(t.cwOcc.get(key)||0,0);
  green=true;step();assert.equal(p.mode,'cross');assert.equal(t.cwOcc.get(key),1);
  let max=0,steps=0;while(p.mode==='cross'&&steps++<5000){const a=pos(p);step();max=Math.max(max,dist(a,p));}
  assert.equal(p.mode,'walk');assert.equal(p.sd,-sd);assert.equal(t.cwOcc.get(key),0);assert.equal(t._cwState(key).peds.length,0);
  results.signals.push({id,sd,directed,steps,maxStep:max,redStationary:true,postOccupancy:0});
  if(!baseline)assert(max<3.2*dt+1e-7);
}
console.log('RESULT '+JSON.stringify(results));
