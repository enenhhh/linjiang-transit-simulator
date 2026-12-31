// Pure-data worker router. No DOM, rendering or city generation dependencies.
import {fareYuan} from './metro/fare.js';
const DAY=86400;
const lower=(a,x)=>{let l=0,r=a.length;while(l<r){let m=l+r>>>1;if(a[m]<x)l=m+1;else r=m}return l};
class Heap{
  constructor(){this.a=[]}push(x){const a=this.a;let i=a.length;a.push(x);while(i){let p=(i-1)>>>1;if(a[p].score<=x.score)break;a[i]=a[p];i=p}a[i]=x}
  pop(){const a=this.a,top=a[0],x=a.pop();if(a.length){let i=0,n=a.length;while(2*i+1<n){let j=2*i+1;if(j+1<n&&a[j+1].score<a[j].score)j++;if(a[j].score>=x.score)break;a[i]=a[j];i=j}a[i]=x}return top}
}
// Reusable numeric heap for the rail fare Dijkstra. Keep the
// original <= insertion and >= removal comparisons, with the same left
// preference on equal children: distances and processing order are exact.
class NumericHeap {
  constructor(cap=128) {
    this.nodes=new Int32Array(cap);this.scores=new Float64Array(cap);
    this.length=0;this.score=0;
  }
  clear(){this.length=0;}
  push(node,score){
    let i=this.length++;
    if(i===this.nodes.length){
      const n=new Int32Array(i*2),v=new Float64Array(i*2);
      n.set(this.nodes);v.set(this.scores);this.nodes=n;this.scores=v;
    }
    const nodes=this.nodes,scores=this.scores;
    while(i){const p=(i-1)>>>1;if(scores[p]<=score)break;nodes[i]=nodes[p];scores[i]=scores[p];i=p;}
    nodes[i]=node;scores[i]=score;
  }
  pop(){
    const nodes=this.nodes,scores=this.scores,top=nodes[0];this.score=scores[0];
    const n=--this.length;
    if(n){
      const node=nodes[n],score=scores[n];let i=0;
      while(2*i+1<n){
        let j=2*i+1;if(j+1<n&&scores[j+1]<scores[j])j++;
        if(scores[j]>=score)break;
        nodes[i]=nodes[j];scores[i]=scores[j];i=j;
      }
      nodes[i]=node;scores[i]=score;
    }
    return top;
  }
}
// CSR packing follows the exact insertion order (including parallel edges).
// Keep the original representation for unusual, nonnumeric custom fixtures.
function numericReverse(rows){
  let count=0;
  const offset=new Uint32Array(rows.length+1);
  for(let i=0;i<rows.length;i++){
    offset[i]=count;
    for(const [_,w] of rows[i])if(!Number.isFinite(w)||w<0)return null;
    count+=rows[i].length;
  }
  offset[rows.length]=count;
  const to=new Int32Array(count),sec=new Float64Array(count);let n=0;
  for(const row of rows)for(const [i,w] of row){to[n]=i;sec[n++]=w;}
  return {offset,to,sec};
}
// Only the static reverse distances are used, never the order or predecessors.
// Buckets schedule work, not costs. Every strict Float64 improvement is queued,
// even after a pop in the same bucket (short/zero edges and the overflow bin).
// Nonnegative times cannot improve a bucket we have already drained.
function reverseQueue(size){
  const bins=1024,next=new Int32Array(size+bins),prev=new Int32Array(size);
  return function distances({offset,to,sec},d,end){
    // Extra slots at the end of next[] are linked-list heads.
    next.fill(-1,size);prev.fill(-1);
    next[size]=end;next[end]=-1;prev[end]=size;
    let last=size;
    for(let head=size;head<=last;head++){
      while(next[head]!==-1){
        const i=next[head],score=d[i],after=next[i];
        next[head]=after;if(after!==-1)prev[after]=head;prev[i]=-1;
        for(let k=offset[i];k<offset[i+1];k++){
          const j=to[k],v=score+sec[k];if(v>=d[j])continue;
          d[j]=v;
          const old=prev[j];
          if(old!==-1){
            const tail=next[j];next[old]=tail;if(tail!==-1)prev[tail]=old;
          }
          const bin=size+Math.min(bins-1,Math.floor(v/32)),first=next[bin];
          if(bin>last)last=bin;
          next[bin]=j;prev[j]=bin;next[j]=first;if(first!==-1)prev[first]=j;
        }
      }
    }
  };
}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function waitAt(s,i,t){
  if(!s.departures.length)return Infinity;
  const at=t-s.arrivals[i],day=Math.floor(at/DAY)*DAY,local=at-day,table=s.departures;
  // After a rate change only still-active old trips may provide an
  // arrival from a past departure. Never project a new train into the past.
  let best=Infinity;
  if(s.projection){
    const a=s.projection.starts[i],j=lower(a,at);
    if(j<a.length)best=a[j]-at;
  }
  for(let d=-1;d<=1;d++){
    const target=s.projection?Math.max(at,s.projection.at+.00001)-day-d*DAY:local-d*DAY;
    // The preceding/following-day search often lies outside the table.
    // Same sorted lower_bound including mixed midnight/overnight services.
    const j=target<=table[0]?0:target>table[table.length-1]?table.length:lower(table,target);
    if(j<table.length)best=Math.min(best,table[j]+day+d*DAY-at);
  }
  return Math.max(0,best);
}
const maxSize=3072; // entries, not passengers
const keyNum=x=>Math.round(x*10)/10;
export function hydrateFlowNetwork(data){
  const {stops,services,walks=[]}=data,stopById=new Map(),serviceById=new Map(),spatial=new Map(),cell=400;
  const at=[],railAdj=[],boards=[],alights=[],walkTo=[],walkFrom=[],reverse=[],internal=new Map();
  for(const [i,s] of stops.entries()){
    stopById.set(s.id,s);internal.set(s.id,i);
    const key=Math.floor(s.x/cell)+':'+Math.floor(s.z/cell);let p=spatial.get(key);if(!p)spatial.set(key,p=[]);p.push(s);
    railAdj[i]=[];boards[i]=[];alights[i]=[];walkTo[i]=[];walkFrom[i]=[];reverse[i]=[];
  }
  for(const [n,s] of services.entries()){
    serviceById.set(s.id,s);const ints=s.stops.map(id=>internal.get(id)); at[n]=ints; s.arrivals=[0];
    for(let k=0;k<s.travelSec.length;k++)s.arrivals.push(s.arrivals[k]+Math.max(1,s.travelSec[k]));
    for(let k=0;k<ints.length-1;k++){
      if(ints[k]==null||ints[k+1]==null)throw Error('unknown stop on '+s.id);
      if(s.mode==='metro'){const a=ints[k],b=ints[k+1],km=(s.distances?.[k]??Math.hypot(stops[a].x-stops[b].x,stops[a].z-stops[b].z))/1000;railAdj[a].push([b,km]);railAdj[b].push([a,km]);}
      boards[ints[k]].push([n,k]);alights[ints[k+1]].push([n,k+1]);reverse[ints[k+1]].push([ints[k],s.travelSec[k]]);
    }
  }
  for(const w of walks){let a=internal.get(w.from),b=internal.get(w.to);if(a==null||b==null)continue;walkTo[a].push({...w,b});walkFrom[b].push(a);reverse[b].push([a,w.sec]);}
  const packed=numericReverse(reverse),distances=reverseQueue(stops.length),
    frontier=new Int32Array(stops.length+1),sweptScratch=new Int32Array(services.length),walkSeen=new Uint8Array(stops.length);
  if(packed)reverse.length=0;
  // Flatten alight incidences for repeated reverse scans; preserve line order.
  const offsets=new Uint32Array(stops.length+1);
  for(let i=0;i<stops.length;i++)offsets[i+1]=offsets[i]+alights[i].length;
  const lines=new Int32Array(offsets[stops.length]),indices=new Int32Array(lines.length);
  for(let i=0;i<stops.length;i++){
    let a=offsets[i];for(const [n,j] of alights[i]){lines[a]=n;indices[a++]=j;}
  }
  alights.length=0;
  // Only stops that have rail edges need a fare matrix. Use a compact dense
  // index, not a full-city 2955x2955 allocation. The same undirected rail
  // adjacency, shortest distances and fare boundaries are retained.
  const railIndex=new Int32Array(stops.length).fill(-1),railVertices=[];
  for(let i=0;i<railAdj.length;i++)if(railAdj[i].length){railIndex[i]=railVertices.length;railVertices.push(i);}
  const boardingFareTables=new Array(railVertices.length),fareHeap=new NumericHeap(Math.max(16,railVertices.length));
  // Static, timetable-free costs are a lower bound. Per-target cached shortest-time trees
  // guide the expensive time-dependent search; shared arrays are not created per passenger.
  function railFare(source,stop){
    const si=railIndex[source],ti=railIndex[stop];
    if(si<0||ti<0)return 2;
    let fares=boardingFareTables[si];
    if(!fares){
      const n=railVertices.length,km=new Float64Array(n);km.fill(Infinity);km[si]=0;
      const heap=fareHeap;heap.clear();heap.push(si,0);
      while(heap.length){
        const i=heap.pop(),score=heap.score;if(score!==km[i])continue;
        for(const [j,len] of railAdj[railVertices[i]]){
          const idx=railIndex[j],v=score+len;
          if(v<km[idx]){km[idx]=v;heap.push(idx,v);}
        }
      }
      fares=new Float64Array(n);
      for(let i=0;i<n;i++)fares[i]=km[i]===Infinity?2:fareYuan(km[i]);
      boardingFareTables[si]=fares;
    }
    return fares[ti];
  }
  const bounds=new Map(),stats={requests:0,hits:0,templateHits:0,templatesRevalidated:0,templateWins:0,treeHits:0,treeBuilds:0,expanded:0,cacheSize:0,templateSize:0};
  const limits=(end)=>{
    if(bounds.has(end)){stats.treeHits++;const b=bounds.get(end);bounds.delete(end);bounds.set(end,b);return b}stats.treeBuilds++;
    const d=new Float64Array(stops.length);d.fill(Infinity);d[end]=0;
    if(packed){
      distances(packed,d,end);
    }else{
      const h=new Heap();h.push({i:end,score:0});
      while(h.a.length){const q=h.pop();if(q.score!==d[q.i])continue;
        for(const [j,t] of reverse[q.i]){const v=q.score+t;if(v>=d[j])continue;d[j]=v;h.push({i:j,score:v})}}
    }
    // Original reverse minimum-boardings expansion in the same order;
    // each marked platform is queued once (plus possible root self-edge).
    // Only the returned distances/hops stay in the LRU. Scratch is reused.
    const hops=new Uint8Array(stops.length);hops.fill(255);
    const serviceHops=new Uint8Array(services.length);serviceHops.fill(255);
    const egress=new Map(walkFrom[end].map(v=>[v,walkTo[v].find(w=>w.b===end)]));
    const swept=sweptScratch;swept.fill(0);walkSeen.fill(0);
    let first=0,last=1;frontier[0]=end;hops[end]=0;
    for(const v of egress.keys()){hops[v]=0;frontier[last++]=v;}
    for(let depth=1;depth<=6&&first<last;depth++){
      const limit=last;
      while(first<limit){
        const i=frontier[first++];
        for(let a=offsets[i];a<offsets[i+1];a++){
          const n=lines[a],j=indices[a],start=swept[n];
          if(j<=start)continue;
          // First alight reached by BFS gives the smallest possible leg
          // count from ANY boarding on this service, including this ride.
          if(!start)serviceHops[n]=depth;
          const route=at[n];
          for(let k=start;k<j;k++){
            const p=route[k];
            if(hops[p]===255){hops[p]=depth;frontier[last++]=p;}
            // The first scan marks every immediate predecessor it can.
            // All later scans of this same stop have no new predecessor.
            if(!walkSeen[p]){
              walkSeen[p]=1;
              const incoming=walkFrom[p];
              for(let z=0;z<incoming.length;z++){
                const v=incoming[z];if(hops[v]===255){hops[v]=depth;frontier[last++]=v;}
              }
            }
          }
          swept[n]=j;
        }
      }
    }
    const pair={d,hops,egress,serviceHops};if(bounds.size>=256)bounds.delete(bounds.keys().next().value);bounds.set(end,pair);return pair;
  };
  function nearest(x,z,limit=3,metres=700,mode){
    const out=[];const radius=Number.isFinite(metres)?Math.max(0,metres):30000;
    // For the small top-k queries used by access-points, no need to store
    // every in-radius result. Strict > makes equal distances retain the
    // original traversal/insertion order exactly as stable Array.sort does.
    const top=Number.isSafeInteger(limit)&&limit>=0&&limit<=16;
    const consider=s=>{
      if(mode?s.mode!==mode:s.mode==='tram')return;
      const d=Math.hypot(s.x-x,s.z-z);if(!(d<=radius))return;
      if(!top){out.push({stop:s,id:s.id,d});return;}
      if(!limit||out.length===limit&&d>=out[out.length-1].d)return;
      let i=out.length;while(i>0&&out[i-1].d>d)i--;
      out.splice(i,0,{stop:s,id:s.id,d});if(out.length>limit)out.pop();
    };
    if(radius>2500){for(const s of stops)consider(s);}
    else for(let ix=Math.floor((x-radius)/cell);ix<=Math.floor((x+radius)/cell);ix++)for(let iz=Math.floor((z-radius)/cell);iz<=Math.floor((z+radius)/cell);iz++)for(const s of spatial.get(ix+':'+iz)||[])consider(s);
    return top?out:out.sort((a,b)=>a.d-b.d).slice(0,limit);
  }
  // Keep at most an earliest and a cheapest label for each (platform,previous mode).
  // No per-frame route finding; this is called only when an OD or a replan is due.
  const cache=new Map(),templates=new Map(),crowdTokens=new WeakMap();
  // A quieter competing route can be preferable even when the old route stayed equally
  // crowded. Include the observed crowd bands of the whole snapshot in the plan cache key.
  function crowdRevision(crowd,context){
    if(context.crowdEpoch!=null||context.crowdingRevision!=null)return context.crowdEpoch??context.crowdingRevision;
    if(!crowd||typeof crowd!=='object')return '';
    if(crowdTokens.has(crowd))return crowdTokens.get(crowd);
    let h=2166136261;
    for(const [id,v] of crowd instanceof Map?crowd:Object.entries(crowd)){
      const text=String(id)+':'+Math.round((Number(v)||0)*10);for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);
    }
    crowdTokens.set(crowd,h);return h;
  }
  function plan(fromId,toId,profile={},context={}){
    stats.requests++;
    const origin=internal.get(fromId),end=internal.get(toId);if(origin==null||end==null||origin===end)return null;
    const now=Number.isFinite(context.nowSec)?context.nowSec:8*3600;
    const maxWalk=profile.maxWalkM??650,maxWait=profile.maxWaitSec??1500,maxLegs=clamp(1+(profile.maxTransfers??3),1,6);
    const walkW=clamp(profile.walkWeight??1.25,.1,6),timeW=clamp(profile.timeWeight??1,.1,6),waitW=clamp(profile.waitWeight??1.35,.1,6),
      crowdW=clamp(profile.crowdWeight??.22,0,3),fareW=clamp(profile.fareWeight??20,0,200),changeW=clamp(profile.transferPenaltySec??100,0,900);
    const crowd=context.crowding;
    const load=s=>clamp(Number(typeof crowd==='function'?crowd(s.id):crowd?.get?.(s.id)??crowd?.[s.id]??0)||0,0,1.8);
    const avoid=context.avoidService;const banned=id=>id===avoid||avoid?.has?.(id)||Array.isArray(avoid)&&avoid.includes(id);
    const samePaid=(a,b,kind)=>a==='metro'&&b==='metro'&&kind!=='outside';
    const costFare=(prev,mode,kind,service)=>samePaid(prev,mode,kind)?0:service.fare??2;
    const key=[fromId,toId,Math.floor(now/300),maxWalk,maxWait,maxLegs,keyNum(walkW),keyNum(timeW),keyNum(waitW),keyNum(crowdW),keyNum(fareW),keyNum(changeW),
      typeof avoid==='string'?avoid:avoid?Array.from(avoid).sort().join(','):'',crowdRevision(crowd,context)].join('|');
    // Refresh the exact waiting times for cached paths at every lookup; never claim a
    // missed last bus, and invalidate if the service's measured crowding materially changed.
    const cached=cache.get(key);
    if(cached){let t=now,ok=true;const answer=[];for(const prev of cached){
      const s=serviceById.get(prev.service),w=waitAt(s,prev.boardIndex,t+prev.walkSec);
      if(w>maxWait||Math.abs(load(s)-prev.crowding)>.16){ok=false;break;}
      answer.push({...prev,waitSec:w});t+=prev.walkSec+w+prev.rideSec;
    }if(ok){stats.hits++;return answer}}
    const {d:bound,hops,egress,serviceHops}=limits(end);if(!Number.isFinite(bound[origin])||hops[origin]>maxLegs)return null;
    const minW=Math.min(timeW,walkW),q=new Heap(),best=new Map();
    const root={i:origin,t:now,c:0,depth:0,path:null,m:0,mode:'',svc:null,score:bound[origin]*minW};q.push(root);
    // A cached OD template is only a candidate upper bound, never an excuse to ignore
    // a new wait limit, a missed last train, new crowding, or a genuinely faster route.
    const odKey=origin*stops.length+end,library=templates.get(odKey);
    let complete=Infinity,final=null,templateBest=null;
    if(library){
      stats.templateHits++;templates.delete(odKey);templates.set(odKey,library);
      for(const shape of library.values()){
        if(shape.length>maxLegs)continue;
        let t=now,c=(shape.length-1)*changeW,walk=0,prev=null,valid=true;
        for(const l of shape){
          const svc=serviceById.get(l.service),w=waitAt(svc,l.boardIndex,t+l.walkSec);
          walk+=l.walkM+(l.egressM||0);
          if(w>maxWait||walk>maxWalk||banned(svc.id)){valid=false;break}
          const loadNow=load(svc);t+=l.walkSec+w+l.rideSec;
          c+=(l.walkSec+(l.egressSec||0))*walkW+w*waitW+l.rideSec*(timeW+crowdW*Math.max(0,loadNow-.45))+l.fareYuan*fareW;
          prev={leg:{...l,waitSec:w,crowding:loadNow},prev};
        }
        if(valid){stats.templatesRevalidated++;if(c<complete){complete=c;templateBest=final=prev;}}
      }
    }
    while(q.a.length){
      const u=q.pop();if(u.score>=complete)break;if(u.dead)continue;stats.expanded++;
      if(u.depth>=maxLegs)continue;
      const choices=walkTo[u.i];
      for(let e=-1;e<choices.length;e++){
        const edge=e<0?null:choices[e];
        const v=edge?edge.b:u.i;if(edge&&u.m+edge.m>maxWalk)continue;
        const boarding=boards[v];
        for(let b=0;b<boarding.length;b++){
          const n=boarding[b][0],k=boarding[b][1],s=services[n],same=s.id===u.svc;
          if(banned(s.id)||(same&&!(s.loop&&k===0&&u.path?.leg.alightIndex===s.stops.length-1)))continue;
          // All downstream stops would fail the existing hops check.
          // Preserve callback invocations for custom crowding functions.
          if(u.depth+serviceHops[n]>maxLegs&&typeof crowd!=='function')continue;
          const paid=samePaid(u.mode,s.mode,edge?.kind);
          const lastService=paid&&u.svc?serviceById.get(u.svc):null;
          const samePlatform=lastService&&lastService.line===s.line&&lastService.dir===s.dir&&!edge;
          const internalM=paid&&!edge&&!samePlatform?90:0,m=u.m+(edge?.m||0)+internalM;if(m>maxWalk)continue;
          const walkSec=(edge?.sec||0)+(internalM?90:samePlatform?5:0),ready=u.t+walkSec,wait=waitAt(s,k,ready);
          const railEntry=s.mode==='metro'?(paid?u.railEntry:v):-1;
          if(wait>maxWait)continue;
          const baseline=u.c+walkSec*walkW+wait*waitW+(u.depth?changeW:0)+costFare(u.mode,s.mode,edge?.kind,s)*fareW;
          if(baseline>=complete)continue;
          const crowding=load(s),rideWeight=timeW+crowdW*Math.max(0,crowding-.45);
          const route=at[n],arrivals=s.arrivals,depart=arrivals[k];
          for(let j=k+1;j<route.length;j++){
            const p=route[j];if(u.depth+1+hops[p]>maxLegs)continue;
            const ride=arrivals[j]-depart,rideCost=baseline+ride*rideWeight;
            // This is exactly the old early break: the non-negative fare
            // increment cannot lower it. Avoid asking for an unused fare.
            if(rideCost>=complete)break;
            const railPrice=railEntry>=0?Math.max(paid?u.railPrice:2,railFare(railEntry,p)):0;
            const c=rideCost+Math.max(0,railPrice-(paid?u.railPrice:2))*fareW,score=c+bound[p]*minW+hops[p]*changeW;
            if(score>=complete)continue;
            const exit=egress.get(p),finish=p===end||(exit&&m+exit.m<=maxWalk);
            if(!finish&&(u.depth+1>=maxLegs||boards[p].length+walkTo[p].length===0))continue;
            const t=ready+wait+ride,depth=u.depth+1,tag=p*3+(s.mode==='metro'?2:1);
            const labels=best.get(tag)||[];
            // Keep labels which win on time/cost/walking or have transfers left. Exact
            // same-service continuations are already emitted by this downstream scan.
            if(!finish){
              let dominated=false;
              for(const l of labels)if(!l.dead&&l.t<=t&&l.c<=c&&l.m<=m&&l.depth<=depth){dominated=true;break;}
              if(dominated)continue;
            }
            const leg={service:s.id,line:s.line,dir:s.dir,mode:s.mode,express:s.express,from:s.stops[k],to:s.stops[j],boardIndex:k,alightIndex:j,
              walkSec,walkM:(edge?.m||0)+internalM,walkKind:edge?.kind??(samePlatform?'same-platform':paid?'paid':'platform'),waitSec:wait,rideSec:ride,crowding,fareYuan:costFare(u.mode,s.mode,edge?.kind,s)+Math.max(0,railPrice-(paid?u.railPrice:2))};
            const path={leg,prev:u.path};if(finish){const e=(p===end?null:exit),price=c+(e?e.sec*walkW:0);if(price<complete){
                complete=price;final={leg:{...leg,destination:toId,egressSec:e?.sec||0,egressM:e?.m||0},prev:u.path};
              }if(p===end||depth>=maxLegs)continue}
            // This per-tag list is private. Compact in place, preserving
            // stable tie order and dead flags on labels still in the heap.
            const keep=labels;let count=0;
            for(let a=0;a<labels.length;a++){
              const l=labels[a];
              if(t<=l.t&&c<=l.c&&m<=l.m&&depth<=l.depth)l.dead=true;
              else keep[count++]=l;
            }
            keep.length=count;
            const next={i:p,t,c,depth,path,m,mode:s.mode,svc:s.id,score,railEntry,railPrice,dead:false};
            // Bound pathological multi-criteria expansion by retaining the two cheap
            // plus two early alternatives per stop; no route edges are randomly dropped.
            keep.push(next);if(keep.length>4){const cheap=keep.toSorted?keep.toSorted((a,b)=>a.c-b.c):[...keep].sort((a,b)=>a.c-b.c);
              const early=[...keep].sort((a,b)=>a.t-b.t);const winners=new Set([...cheap.slice(0,2),...early.slice(0,2)]);
              for(const l of keep)if(!winners.has(l))l.dead=true;best.set(tag,keep.filter(l=>!l.dead));
            }else best.set(tag,keep);
            if(!next.dead)q.push(next);
          }
        }
      }
    }
    if(!final)return null;if(final===templateBest)stats.templateWins++;const answer=[];for(let p=final;p;p=p.prev)answer.push(p.leg);answer.reverse();
    if(cache.size>=maxSize)cache.delete(cache.keys().next().value);cache.set(key,answer);stats.cacheSize=cache.size;
    let patterns=templates.get(odKey);if(!patterns){if(templates.size>=4096)templates.delete(templates.keys().next().value);templates.set(odKey,patterns=new Map());}
    const sig=answer.map(v=>v.service+'@'+v.boardIndex+'>'+v.alightIndex).join('/');if(!patterns.has(sig)){if(patterns.size>=3)patterns.delete(patterns.keys().next().value);patterns.set(sig,answer)}
    stats.templateSize=templates.size;return answer.map(x=>({...x}));
  }
  // 用方向和站序快速筛选有直达机会的出入口对，具体可乘时间和容量仍由 plan 判定。
  function direct(a,b){
    const i=internal.get(a),j=internal.get(b);
    if(i==null||j==null)return false;
    for(const [n,k] of boards[i])for(let a=offsets[j];a<offsets[j+1];a++)
      if(lines[a]===n&&indices[a]>k)return true;
    return false;
  }
  // A scale change affects only 36 edges. Keep all physical manifests,
  // OD cohorts and non-T1 services. Refresh the reverse search lower bounds
  // and invalidate templates carrying old ride durations.
  function retimeTrams(scale,change){
    for(const s of services){
      if(s.mode!=='tram')continue;
      const factor=scale/(s.arrivals.at(-1)/2040);
      s.projection=change?{at:change.at,starts:s.stops.map((_,i)=>change.active
        .filter(([id,,first])=>id===s.id&&i>=first)
        .map(([,age])=>change.at-age*scale).sort((a,b)=>a-b))}:null;
      for(let i=0;i<s.travelSec.length;i++){
        const from=internal.get(s.stops[i]),to=internal.get(s.stops[i+1]);
        const seconds=s.travelSec[i]*factor;
        s.travelSec[i]=seconds;s.arrivals[i+1]=s.arrivals[i]+seconds;
        if(packed){
          for(let k=packed.offset[to];k<packed.offset[to+1];k++)
            if(packed.to[k]===from)packed.sec[k]=seconds;
        }else for(const edge of reverse[to])if(edge[0]===from)edge[1]=seconds;
      }
    }
    cache.clear();templates.clear();bounds.clear();stats.cacheSize=stats.templateSize=0;
  }
  return {stops,services,walks,stopById,serviceById,nearest,plan,stats,direct,retimeTrams};
}
