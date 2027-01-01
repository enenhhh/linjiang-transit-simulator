// Speculation is local to one live worker. Nothing here is cloned into a warm
// ledger, inserted into the OD cache ahead of time, or awaited by CityFlow.
import {canPrefetchHire,hireGraph,prepareHireGraph,validHirePath} from './route_search.js';

const active=new WeakMap();
const directed=p=>2*p.edge+Number(p.dir===1);
const limit=96;
function put(map,key,value){
 if(map.size>=limit)map.delete(map.keys().next().value);
 map.set(key,value);
}

// Preserve the ordinary FIFO and the identity of live kerb records. Only
// static demand zones are previewed; player pickups still use free()/near().
export function takePreviewSite(book,p){
 const state=active.get(book),site=state?.sites.get(p);
 if(!site)return undefined;
 state.sites.delete(p);
 if(p.x===site.x && p.z===site.z && p.name===site.name && hireGraph(book.city)===state.graph)return site.value;
}
export function takePreviewPath(book,source,target){
 const state=active.get(book);if(!state)return;
 const key=source*100000+target,path=state.paths.get(key);
 if(!path)return;
 state.paths.delete(key);
 if(path[0]!==source||path[path.length-1]!==target||hireGraph(book.city)!==state.graph)return;
 const mid=[];
 for(let i=1;i<path.length-1;i++){
  const leg=path[i];mid.push({edge:leg>>>1,dirSign:leg&1?1:-1});
 }
 state.stats.used++;return mid;
}

export class RoutePreview {
 constructor(worker,graph){
  this.worker=worker;this.graph=graph;this.sites=new Map();this.paths=new Map();
  this.builder=null;
  this.stats={sent:0,received:0,used:0,disabled:false,graphSent:!!graph,graphSlices:0};
 }
 // A replay can prepare static rows locally while it waits for real replies.
 // No worker message, demand lookahead or new timer is needed for that.
 prepare(city,deadline){
  if(!this.worker||this.graph)return;
  this.graph=hireGraph(city);
  if(this.graph){this.builder=null;return;}
  const it=this.builder??=prepareHireGraph(city);
  this.stats.graphSlices++;
  while(performance.now()<deadline){
   const result=it.next();
   if(!result.done)continue;
   this.builder=null;this.graph=result.value;
   if(!this.graph){this.stats.disabled=true;this.close();}
   return;
  }
 }
 close(){
  if(this.book && active.get(this.book)===this)active.delete(this.book);
  this.worker=this.book=this.request=this.demand=this.trips=this.graph=this.builder=null;
  this.sites.clear();this.paths.clear();
 }
 site(p){
  const book=this.book;
  if(book.zones.has(p))return book.zones.get(p);
  const cached=this.sites.get(p);
  if(cached && p.x===cached.x && p.z===cached.z && p.name===cached.name)return cached.value;
  const value=book.near(p,260,1)[0]||null;
  put(this.sites,p,{x:p.x,z:p.z,name:p.name,value});return value;
 }
 // Never enqueue a backlog behind the worker's public-transport planner.
 // Use spare pump time for at most one pair, with a guard before the next
 // demand boundary. If the worker falls behind the original A* still runs.
 step(flow,deadline){
  if(!this.worker||this.request||flow._warmActive||flow.pending.size||flow.now<flow.target)return;
  const book=flow.hire?.roads,{nextDemand:end,lastDemand:start,demand}=flow;
  if(!book||!demand?.upcomingTrips||start==null||end-start!==15||end-flow.target<1)return;
  if(this.end===end && this.demand===demand && !this.trips.length)return;
  if(performance.now()>=deadline)return;
  if(!this.graph){
   this.prepare(book.city,deadline);
   if(!this.graph||performance.now()>=deadline)return;
  }
  if((this.book && this.book!==book)||hireGraph(book.city)!==this.graph){this.close();return;}
  // Post the complete numeric graph once, in its own idle slot. Subsequent
  // hints follow it in the existing worker's FIFO; no ready wait is needed.
  if(!this.stats.graphSent){
   try{this.worker.postMessage({roads:this.graph});this.stats.graphSent=true;}
   catch{this.stats.disabled=true;this.close();}
   return;
  }
  if(!this.book){this.book=book;active.set(book,this);}
  if(this.end!==end || this.demand!==demand){
   const trips=demand.upcomingTrips(start,end,deadline);
   if(!trips)return; // unfinished minute: resume only in another spare slot
   this.end=end;this.demand=demand;this.trips=trips.reverse();
  }
  while(this.trips.length && performance.now()<deadline){
   const g=this.trips.pop(),orig=demand.zones[g.originZone],dest=demand.zones[g.destinationZone];
   if(!orig||!dest||Math.hypot(orig.x-dest.x,orig.z-dest.z)<2200)continue;
   const a=this.site(orig);
   // A cold kerb scan can consume the rest of this slot. The origin is
   // cached, so resume with the destination rather than doing both now.
   if(!a) return;
   if(performance.now()>=deadline){this.trips.push(g);return;}
   const b=this.site(dest);
   if(!b||(a.walk+b.walk)*1.18>(g.profile?.maxWalkM||750))return;
   if(performance.now()>=deadline){this.trips.push(g);return;}
   const source=directed(a),target=directed(b),key=source*100000+target;
   if(source===target||this.paths.has(key)||book.cache.has(key)||!canPrefetchHire(book.city,source,target))return;
   const request={source,target,hireId:++this.stats.sent};
   this.request=request;
   try{this.worker.postMessage(request);}catch{this.stats.disabled=true;this.close();}
   return;
  }
 }
 receive({hireId,path,disabled}){
  const req=this.request;
  if(!req||req.hireId!==hireId)return;
  this.request=null;
  if(disabled){this.stats.disabled=true;this.close();return;}
  if(!(path instanceof Uint32Array)||path.length<3||path[0]!==req.source||path[path.length-1]!==req.target)return;
  const key=req.source*100000+req.target;
  if(this.book.cache.has(key)||hireGraph(this.book.city)!==this.graph||!validHirePath(this.graph,path))return;
  this.stats.received++;put(this.paths,key,path);
 }
}
