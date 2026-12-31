// Private driver practice demand. Read the same built-up catchments as CityFlow,
// without drawing, removing or modifying any of its real passenger cohorts.
// All distance tiers are classified by the legal directed road path, not air
// distance, and the chosen tier is not a promise when the network cannot serve it.
import {dist,signKey} from './roads.js';
import {canDrive} from '../road_vehicle.js';
const CELL=1000,TAU=2*Math.PI;
const tiers={
  short:{lo:420,hi:3000,r0:650,r1:2400},
  mid:{lo:3000,hi:8500,r0:2800,r1:6500},
  long:{lo:8500,hi:19000,r0:7300,r1:13000}
};
const key=(i,j)=>i*8192+j;
const grid=p=>key(Math.floor(p.x/CELL),Math.floor(p.z/CELL));
const rng=seed=>()=>{seed=(seed+0x9e3779b9)|0;let x=seed;x=Math.imul(x^(x>>>16),0x21f0aaad);x=Math.imul(x^(x>>>15),0x735a2d97);return ((x^(x>>>15))>>>0)/4294967296};
const areaAt=(city,p)=>city.districtOf?.(p.x,p.z)?.name||p.zone||'城区';
function sample(a,r,w){
  if(!a?.length)return null;
  let n=0;for(const p of a)n+=w(p);
  let roll=r()*n;
  for(const p of a)if((roll-=w(p))<=0)return p;
  return a.at(-1);
}
function purpose(p,h) {
  // Work and school attract morning journeys, homes the return rush; a rail
  // hub, hospital or shop can attract throughout the day. These weights only
  // shape supplemental player orders, never the city's mode choice.
  const k=p.kind||p.type||'';
  if(h>=6&&h<10)return /office|cbd|school|industrial|rail/.test(k)?1.8:1;
  if(h>=16&&h<21)return /residential|mall|rail/.test(k)?1.8:1;
  if(h<6||h>=22)return /residential|rail|hospital/.test(k)?2:0.8;
  return /mall|hospital|scenic|park|rail/.test(k)?1.7:1;
}
const weight=(p,h)=>Math.sqrt(Math.max(1,Math.min(200000,p.mass||5000)))*purpose(p,h);
const cache=new WeakMap();
function index(m){
  const zones=m.flow?.demand?.zones,base=zones?.length?zones:m.roads.city.zones;
  const old=cache.get(m);
  if(old&&old.base===base&&old.n===base?.length)return old;
  const city=m.roads.city,cells=new Map(),areas=new Map();
  const insert=p=>{
    if(!Number.isFinite(p.x+p.z))return;
    const k=grid(p),name=areaAt(city,p);
    if(!cells.has(k))cells.set(k,[]);
    cells.get(k).push(p);
    if(!areas.has(name))areas.set(name,[]);
    areas.get(name).push(p);
  };
  for(const p of base||[])insert(p);
  // A real built-up location is preferable, but landmarks also remain valid
  // destinations when transit demand has not finished initialization.
  for(const p of city.railHubs||[])insert({...p,kind:'rail',label:p.name,mass:80000});
  for(const p of city.landmarks||[])if(/mall|expo|hospital|stadium|univ/.test(p.kind))insert({...p,label:p.name,mass:40000});
  const state={base,n:base?.length,cells,areas};
  cache.set(m,state);return state;
}
function cellAnchor(state,point,r,h){
  const i=Math.floor(point.x/CELL),j=Math.floor(point.z/CELL);
  // Nine nearby pre-indexed cells, no traversal of the city's full OD set.
  let nearest=Infinity,list=null;
  for(let x=-1;x<=1;x++)for(let z=-1;z<=1;z++){
    const a=state.cells.get(key(i+x,j+z));if(!a?.length)continue;
    const score=x*x+z*z+r()*.9;
    if(score<nearest){nearest=score;list=a;}
  }
  return sample(list,r,p=>weight(p,h));
}
const heading=(d,p)=>d.current?Math.atan2(d.current.b.x-d.current.a.x,d.current.b.z-d.current.a.z):p.h||0;
function along(d,p,a,b){
  const h=heading(d,p);return Math.sin(h)*(b.x-a.x)+Math.cos(h)*(b.z-a.z)>=0;
}
function preferred(d,r){
  // Most journeys are short/mid; occasional long trips remain meaningful.
  if(tiers[d.prefs.length])return d.prefs.length;
  const t=r();return t<.54?'short':t<.88?'mid':'long';
}
export function* driverDestinationSteps(m,d,p,a,available,attempt){
  const r=rng(Math.imul(d.id||1,0x45d9f3b)^Math.imul(attempt,0x27d4eb2d)^
    Math.imul(a.edge||0,0x9e3779b9)^Math.round(a.s||0));
  const target=preferred(d,r),state=index(m),h=m.hour||0,book=m.roads;
  const initial=tiers[target];let solves=0,best=null,bestScore=Infinity;
  const used=new Set(),hub=m.stands||[];
  // Up to 16 cheap anchor proposals and six routed candidates. In ordinary
  // city blocks the first legal match wins. No generation work while off duty.
  for(let n=0;n<16&&solves<6;n++){
    const strict=n<10;
    const spec=strict?initial:tiers[target==='long'?'mid':target==='short'?'mid':'short'];
    const angle=d.prefs.toward&&n<10?heading(d,p)+(r()-.5)*Math.PI:r()*TAU;
    const radius=spec.r0+(spec.r1-spec.r0)*r();
    const point={x:a.x+Math.sin(angle)*radius,z:a.z+Math.cos(angle)*radius};
    let anchor=null,kerb=null;
    // Select a hub's verified taxi stand directly, preserving special airport
    // apron legality. A region preference gets its own proposals first.
    if(d.prefs.area&&n<4)anchor=sample(state.areas.get(d.prefs.area),r,z=>weight(z,h));
    if(!anchor&&hub.length&&n<5&&r()<.16){
      const q=hub[Math.floor(r()*hub.length)];
      if(dist(a,q)>=spec.lo*.45&&dist(a,q)<=spec.hi&&available(q))kerb=q;
    }
    if(!anchor&&!kerb)anchor=cellAnchor(state,point,r,h);
    if(!kerb&&anchor){
      const named={x:anchor.x,z:anchor.z,name:anchor.label||anchor.name||undefined};
      const near=book.near(named,260,3,available);
      // Try a different legal side occasionally: selecting only the nearest
      // kerb would favour road directions pointing back toward the origin.
      kerb=near.length?near[Math.floor(r()*Math.min(2,near.length))]:null;
    }
    if(!kerb||!driverOutlet(book,kerb))continue;
    const air=dist(a,kerb);
    if(air<260||air>spec.hi*1.05)continue;
    const id=kerb.edge+':'+kerb.dir+':'+Math.round(kerb.s/30);
    if(used.has(id))continue;used.add(id);
    if(d.prefs.toward&&strict&&!along(d,p,a,kerb))continue;
    solves++;
    const route=book.path(a,kerb,m.time);
    yield; // at most one A* expansion batch per driving scheduler slice
    if(!route||route.meters<420||route.meters>22000)continue;
    // Do not deliberately route a very short geospatial trip around a large
    // block just to claim a middle/long payout.
    if(route.meters>air*2.9+400)continue;
    const matches=route.meters>=initial.lo&&route.meters<initial.hi;
    const score=(matches?0:Math.min(Math.abs(route.meters-initial.lo),Math.abs(route.meters-initial.hi))/800+3)
      +(d.prefs.area&&kerb.zone!==d.prefs.area?2:0)+(d.prefs.toward&&!along(d,p,a,kerb)?2:0);
    if(score<bestScore){best={b:kerb,route};bestScore=score;}
    if(score===0)return best;
  }
  return best;
}

// Cheap directed escape check. A driver heading into an isolated cul-de-sac
// must turn onto the connected network before a meaningful trip can be served.
// It does not restore illegal U-turns or modify the city graph.
export function driverOutlet(book,p){
  const c=book.city,e=c.edges[p?.edge];
  if(!canDrive(c,e,p.dir))return false;
  const stack=[{e,dir:p.dir,m:c.usableLength(e)-p.s}],seen=new Set([signKey(p)]);
  for(let i=0;i<stack.length;i++){
    const q=stack[i];
    if(q.m>=800||i>=64)return true;
    const n=q.dir===1?q.e.b:q.e.a;
    for(const id of c.nodes[n].edges){
      const f=c.edges[id],dir=f.a===n?1:-1,k=id*2+(dir===1?1:0);
      if(seen.has(k)||f===q.e||!canDrive(c,f,dir)||!c.canTurn(n,q.e,f))continue;
      seen.add(k);stack.push({e:f,dir,m:q.m+c.usableLength(f)+c.nodeRadius(n)});
    }
  }
  return false;
}
