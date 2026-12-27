// Build verified pedestrian transfers on the actual city geometry, off the render thread.
// --check regenerates and compares the graph; default writes the navigation index.
import fs from 'node:fs';import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';import {WorldQuery} from '../src/explore/world_query.js';
import {getMetroLayout} from '../src/metro/layout.js';import {towerHeading,TOWER} from '../src/metro/walk.js';
import {BUS_METRO_GUIDES} from '../src/generated_bus_metro_guides.js';
const c=buildCity(),q=new WorldQuery(c),lay=getMetroLayout(c),D=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const eligible=e=>e&&!e.removed&&!e.closed&&!e.ramp&&!e.elevated&&!e.outer&&!e.bridge&&!e.gradeSep&&!e.roundaboutRole&&!e.tunnel&&!e.noPed&&!e.barrier
  &&['arterial','secondary','branch'].includes(e.cls)&&q.swOf(e)>=2&&Math.max(Math.abs(e.y0||0),Math.abs(e.y1||0))<.45;
const grid=new Map(),r=260,buses=c.stops.filter(s=>s.lines?.length&&eligible(c.edges[s.edge]));
const foot=s=>({x:s.x-Math.cos(s.h)*.65,z:s.z+Math.sin(s.h)*.65}),key=(i,j)=>i+':'+j;
const insert=o=>{const k=key(Math.floor(o.p.x/r),Math.floor(o.p.z/r));let v=grid.get(k);if(!v)grid.set(k,v=[]);v.push(o)};
for(const s of buses)insert({mode:'bus',raw:s.id,p:foot(s),edge:c.edges[s.edge],dir:s.dirSign,s});
for(const S of c.metro.stations){const layout=lay.stationLayout(S.id);for(const [i,en] of S.entrances.entries()){
  const e=c.edges[en.edge];if(!eligible(e)||en.closed||layout.entrances[i]?.closed)continue;
  const h=en.stair?towerHeading(en,S)+Math.PI:en.h,offset=en.stair?-TOWER.a0+1.35:6.7;
  insert({mode:'metro',raw:S.id,p:{x:en.x+Math.sin(h)*offset,z:en.z+Math.cos(h)*offset},edge:e,h,s:en,label:en.label});
}}
const bus=[],metro=[],deg=new Map(),endpoints=new Map(),evidence=[];
let checked=0,landSamples=0;
function validate(pts,apron=null){
  const meters=pts.slice(1).reduce((a,p,k)=>a+D(p,pts[k]),0);if(meters>r+.01||meters<2)return null;
  const zs=new Set();
  for(let k=1;k<pts.length;k++){
    const a=pts[k-1],b=pts[k],n=Math.max(1,Math.ceil(D(a,b)/1.35));
    for(let i=0;i<=n;i++){
      landSamples++;const x=a.x+(b.x-a.x)*i/n,z=a.z+(b.z-a.z)*i/n,s=q.surface(x,z);
      if(Math.abs(s.y)>.65||q.pushOutLots(x,z,.42,s.y).hit||q.inWater(x,z,.45)||q.inLandmark(x,z,.42)||q.pushOutMetro(x,z,.42).hit)return null;
      if(s.kind==='walk'||(apron&&s.kind==='ground'&&Math.hypot(x-apron.x,z-apron.z)<7))continue;
      const cw=s.kind==='road'&&q.crosswalkAt(x,z,.16,s.y);
      if(!cw||cw.closed||cw.blocked)return null;zs.add(cw);
    }
  }return {m:+meters.toFixed(1),delay:[...zs].reduce((n,cw)=>n+(c.nodes[cw.node]?.signal?40:12),0)};
}
function corner(a,b){
 const e=a.edge,f=b.edge;
 if(e.id===f.id){if(b.mode==='bus'&&a.dir!==b.dir)return [];return [[a.p,b.p]]}
 let node=[e.a,e.b].find(id=>id===f.a||id===f.b);
 if(node==null){
   // Short adjoining blocks can have an intervening public passage or pavement.
   // Candidate geometry is NEVER enough: every point must pass the same walk/zebra test.
   const dx=b.p.x-a.p.x,dz=b.p.z-a.p.z,along=dx*e.dir.x+dz*e.dir.z,back=dx*f.dir.x+dz*f.dir.z;
   return [[a.p,b.p],[a.p,{x:a.p.x+along*e.dir.x,z:a.p.z+along*e.dir.z},b.p],
     [a.p,{x:b.p.x-back*f.dir.x,z:b.p.z-back*f.dir.z},b.p]];
 }
 const n=c.nodes[node];if(n.roundaboutId!=null||n.outer||Math.abs(n.y||0)>.45||n.edges.some(id=>c.edges[id].barrier))return [];
 const ds=e.dir,dt=f.dir,dx=b.p.x-a.p.x,dz=b.p.z-a.p.z,det=ds.x*dt.z-ds.z*dt.x;
 const opts=[[a.p,b.p]];
 if(Math.abs(det)>.03){const u=(dx*dt.z-dz*dt.x)/det,mid={x:a.p.x+ds.x*u,z:a.p.z+ds.z*u};
    if(D(mid,n)<=c.nodeRadius(n)+16)opts.push([a.p,mid,b.p]);}
 else{const u=(n.x-a.p.x)*ds.x+(n.z-a.p.z)*ds.z,v=(n.x-b.p.x)*dt.x+(n.z-b.p.z)*dt.z;
    opts.push([a.p,{x:a.p.x+ds.x*u,z:a.p.z+ds.z*u},{x:b.p.x+dt.x*v,z:b.p.z+dt.z*v},b.p]);}
 return opts;
}
for(const s of buses){
 const a={raw:s.id,p:foot(s),edge:c.edges[s.edge],dir:s.dirSign};
 const ix=Math.floor(a.p.x/r),iz=Math.floor(a.p.z/r);
 for(let x=ix-1;x<=ix+1;x++)for(let z=iz-1;z<=iz+1;z++)for(const b of grid.get(key(x,z))||[]){
   if(b.mode==='bus'&&(a.raw>=b.raw||s.pair===b.raw))continue;
   if(b.mode==='metro'&&BUS_METRO_GUIDES[s.id]?.[0]===b.raw)continue;
   if(D(a.p,b.p)>r)continue;
   const options=corner(a,b);if(!options.length)continue;checked++;
   let best=null;for(const pts of options){const v=validate(pts,b.mode==='metro'?b.p:null);if(v&&(!best||v.m+v.delay*1.3<best.m+best.delay*1.3))best={...v,pts}}
   if(!best)continue;
   const record=[a.raw,b.raw,best.m,best.delay];if(b.mode==='metro'){record.push(b.label);
     const k=s.id+':'+b.raw,p=endpoints.get(k);if(!p||best.m+best.delay*1.3<p[2]+p[3]*1.3)endpoints.set(k,record);
   }else bus.push(record);
 }
}
bus.sort((a,b)=>(a[2]+a[3]*1.3)-(b[2]+b[3]*1.3)||a[0]-b[0]||a[1]-b[1]);
const limited=bus.filter(([a,b])=>{if((deg.get(a)||0)>=6||(deg.get(b)||0)>=6)return false;deg.set(a,(deg.get(a)||0)+1);deg.set(b,(deg.get(b)||0)+1);return true;}).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
metro.push(...endpoints.values());metro.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
const geom=new Map(c.stops.map(s=>[s.id,[Math.round(s.x*10),Math.round(s.z*10),s.edge]]));
const ids=[...new Set([...limited.flatMap(e=>e.slice(0,2)),...metro.map(v=>v[0])])].sort((a,b)=>a-b);
const out='// Generated from collision-sampled sidewalk and zebra-crossing paths. Rebuild: node tools/bake_flow_walks.mjs\nexport const FLOW_WALKS='+JSON.stringify({seed:c.seed,anchors:ids.map(i=>[i,...geom.get(i)]),bus:limited,metro})+';\n';
const dest=new URL('../src/generated_flow_walks.js',import.meta.url);if(process.argv.includes('--check'))assert.equal(fs.readFileSync(dest,'utf8'),out);else fs.writeFileSync(dest,out);
console.log(JSON.stringify({checked,landSamples,validBusPairs:bus.length,admittedBusPairs:limited.length,extraMetroPairs:metro.length,bytes:Buffer.byteLength(out)}));
