// Passenger origins are drawn from the actual built city, not a scalar per bus stop.
// Time is unwrapped GAME seconds, dates are civil dates without a DST discontinuity.
// All randomness is scoped to a city/date/minute. Seeking or changing frame rate
// never changes demand and never consumes the game's driving/dispatch RNG.
const DAY=86400, CELL=400, TAU=2*Math.PI;
const KINDS=['residential','office','school','mall','rail','hospital','scenic','industrial'];
const LOT={house:0,courtyard:0,oldres:0,midrise:0,residential:0,tower:1,office:1,hotel:1,school:2,shop:3,mall:3,hospital:5,factory:7,warehouse:7,yard:7};
const ZONE={residential:0,cbd:1,school:2,mall:3,hospital:5,park:6,industrial:7}; // railway districts are not train arrivals
const LAND={tvtower:6,stadium:6,expo:6,opera:6,wheel:6,pagoda:6,gate:6,lakepark:6,gov:1,busHQ:1,univ:2,hospital:5,mall:3};
const mod=(n,q)=>(n%q+q)%q, clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function mix(x){x=Math.imul(x^(x>>>16),0x21f0aaad);x=Math.imul(x^(x>>>15),0x735a2d97);return (x^(x>>>15))>>>0}
function str(s){let h=2166136261;s=String(s);for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return h>>>0}
function random(seed){return ()=>{seed=(seed+0x9e3779b9)>>>0;return mix(seed)/4294967296}}
const nround=(v,r)=>Math.floor(v)+(r()<v%1?1:0);
const key=(i,j)=>i*131071+j;
function makePool(items,weight){const a=[],w=[];let total=0;for(const v of items){const n=weight(v);if(n>0){total+=n;a.push(v);w.push(total)}}return {a,w,total}}
function draw(p,r){if(!p?.a.length)return null;let lo=0,hi=p.w.length-1,x=r()*p.total;while(lo<hi){const mid=(lo+hi)>>>1;if(x<p.w[mid])hi=mid;else lo=mid+1}return p.a[lo]}
function civil(date){if(date instanceof Date){if(!Number.isFinite(date.getTime()))throw new Error('Invalid simulation date');return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000}
  const s=String(date),m=/^(\d{4})-(\d{2})-(\d{2})/.exec(s);if(!m)throw new Error('Use YYYY-MM-DD or Date for startDate');return Date.UTC(+m[1],+m[2]-1,+m[3])/86400000}
export function flowDayKind(startDate,day=0,holidays=[],workdays=[]){
  const t=(civil(startDate)+day)*86400000,d=new Date(t),iso=d.toISOString().slice(0,10),mmdd=iso.slice(5);
  const has=(a,v)=>a instanceof Set?a.has(v):a.includes(v);
  if(has(workdays,iso))return 'workday';
  // Fictional city's recurring public holidays; callers can supply dated holidays
  // and make-up workdays. Do not silently claim a real government's full calendar.
  if(has(holidays,iso)||['01-01','05-01','10-01','10-02','10-03'].includes(mmdd))return 'holiday';
  return [0,6].includes(d.getUTCDay())?'weekend':'workday';
}

// Compile 102k+ lots exactly once. Keep mass and a real, dominant example location per
// use/cell; never pin a home to a uniformly random point in water or to an unrelated road.
export function* buildFlowCatchmentsSteps(city,net){
  const cells=new Map(), accessGrid=new Map(), represented=new Float64Array(8), admitted=new Float64Array(8);
  const grid=(x,z)=>key(Math.floor(x/CELL),Math.floor(z/CELL));
  let housingFloor=0,usedLots=0;
  function add(x,z,k,m,label,landmark=false){
    if(k==null||!Number.isFinite(x)||!Number.isFinite(z)||!(m>0))return;
    const id=grid(x,z);let c=cells.get(id);if(!c){c={id,uses:Array(8)};cells.set(id,c)}
    let u=c.uses[k];if(!u)c.uses[k]=u={m:0,sx:0,sz:0,top:-1,label:null,px:x,pz:z};
    u.m+=m;u.sx+=m*x;u.sz+=m*z;const prominence=landmark?m*100:m;
    if(prominence>u.top){u.top=prominence;u.label=label;u.px=x;u.pz=z}
    represented[k]+=m;
  }
  for(const l of city.buildingLots||[]){const k=LOT[l.type];if(k==null)continue;
    const floor=Math.max(20,(l.w||12)*(l.d||10)*Math.max(1,(l.h||4)/3.2));
    if(!k)housingFloor+=floor;usedLots++;add(l.x,l.z,k,floor,l.name||null);if((usedLots&2047)===0)yield;}
  for(const z of city.zones||[]){const k=ZONE[z.type];add(z.x,z.z,k,(z.r||300)**2*(k===6?.42:.06),z.names?.[0]||null)}
  for(const l of city.landmarks||[])add(l.x,l.z,LAND[l.kind],Math.max(24000,(l.w||100)*(l.d||100)*(l.h||14)/1.5),l.name||l.stop?.[0],true);
  for(const p of city.parks||[])add(p.x,p.z,6,(p.r||160)**2*.5,p.name,true);
  const indexed=new Map(),lineChoices=new Map();
  function registerChoice(id,mode,svc){let a=lineChoices.get(id);if(!a)lineChoices.set(id,a={board:new Set(),alight:new Set()});a[mode].add(svc)}
  for(const s of net.services||[])for(let i=0;i<s.stops.length;i++){
    if(i<s.stops.length-1)registerChoice(s.stops[i],'board',s.id);
    if(i)registerChoice(s.stops[i],'alight',s.id);
  }
  function alternatives(primary,pool,type,refs){
    // Always keep the originally preferred platform. A nearby alternative
    // supplies opposite directions/new routes rather than three versions of
    // the same station. Each carries its original measured/estimated access.
    const selected=[primary],a=pool.filter(q=>q.id!==primary.id);
    if(a.length)selected.push(a.shift());
    if(a.length){
      const known=new Set(selected.flatMap(q=>[...(lineChoices.get(q.id)?.[type]||[])])),modes=new Set(selected.map(q=>q.mode));
      let best=null,top=-Infinity;
      for(const q of a){
        const x=lineChoices.get(q.id)?.[type]||[];
        let fresh=0;for(const k of x)if(!known.has(k))fresh++;
        const score=(modes.has(q.mode)?0:600)+Math.min(5,fresh)*44-q.m*.44;
        if(score>top){top=score;best=q}
      }selected.push(best);
    }
    return selected.map(q=>refs.get(q.id));
  }
  function access(s,x,z){if(!Number.isFinite(x)||!Number.isFinite(z))return;const id=grid(x,z);let a=accessGrid.get(id);if(!a)accessGrid.set(id,a=[]);a.push({s,x,z})}
  for(const s of net.stops||[]){indexed.set(s.id,s);
    const raw=s.rawId??Number(String(s.id).split(':')[1]);
    if(s.mode==='metro'&&city.metro?.stations?.[raw]?.entrances?.length){
      for(const e of city.metro.stations[raw].entrances)if(!e.closed)access(s,e.x,e.z);
    }else access(s,s.x,s.z);if((indexed.size&255)===0)yield;}
  // Distances are conservative street access estimates, NOT a pedestrian path solver.
  // The transit network handles actual transfers. Sampled water crossings and
  // closed station mouths are excluded from approximate local access links.
  const wetCache=new Map();
  const water=city.water?.dist ? ((x,z)=>{const i=Math.floor(x/24),j=Math.floor(z/24),id=key(i,j);if(!wetCache.has(id))wetCache.set(id,city.water.dist((i+.5)*24,(j+.5)*24)<0);return wetCache.get(id)}) : null;
  function near(x,z,railOnly=null){
    const i=Math.floor(x/CELL),j=Math.floor(z/CELL),cand=new Map();
    for(let di=-3;di<=3;di++)for(let dj=-3;dj<=3;dj++){
      const cell=accessGrid.get(key(i+di,j+dj));if(!cell)continue;
      for(const q of cell){if(railOnly&&!railOnly.has(q.s.id))continue;
        const dx=q.x-x,dz=q.z-z,d2=dx*dx+dz*dz;
        if(d2>1100*1100)continue;
        const len=Math.sqrt(d2),metres=Math.round(len*1.20+8);
        if(cand.has(q.s.id)&&cand.get(q.s.id).m<=metres)continue;
        if(water&&len>110&&[.25,.5,.75].some(f=>water(x+f*dx,z+f*dz,0)))continue;
        cand.set(q.s.id,{id:q.s.id,mode:q.s.mode,m:metres});
      }}
    const ordered=[...cand.values()].sort((a,b)=>a.m-b.m);
    const picks=ordered.slice(0,4);
    for(const mode of ['bus','metro']){const first=ordered.find(q=>q.mode===mode);if(first&&!picks.includes(first))picks.push(first)}
    const candidates=ordered.slice(0,8);for(const q of picks)if(!candidates.includes(q))candidates.push(q);
    return {picks,candidates};
  }
  const zones=[],byKind=Array.from({length:8},()=>[]);
  function register(k,s){if(!s.stops.length)return;admitted[k]+=s.mass;s.kind=KINDS[k];s.type=k;s.idx=zones.length;
    s.phase=mix(s.cell^0x9d973133)%5;
    const refs=new Map(s.candidates.map(q=>[q.id,{id:q.id,m:q.m}]));
    s.accessOptions=new Map(s.stops.map(q=>[q.id,alternatives(q,s.candidates,'board',refs)]));
    s.egressOptions=new Map(s.stops.map(q=>[q.id,alternatives(q,s.candidates,'alight',refs)]));
    zones.push(s);byKind[k].push(s)}
  let work=0;for(const c of cells.values())for(let k=0;k<8;k++){const u=c.uses[k];if(!u)continue;
    const x=u.px,z=u.pz,{picks:stops,candidates}=near(x,z);
    register(k,{cell:c.id,x,z,mass:u.m,stops,candidates,label:u.label||null});if((++work&15)===0)yield;}
  const hubs=[];
  for(const h of city.railHubs||[]){
    const ids=new Set(['metro:'+h.sid,...(h.busIds||[]).map(i=>'bus:'+i)]);
    const valid=(h.access||[]).map(a=>({id:a.stopId==null?'metro:'+h.sid:'bus:'+a.stopId,m:Math.round(a.length),mode:a.stopId==null?'metro':'bus'})).filter(q=>indexed.has(q.id)&&Number.isFinite(q.m));
    const extra=near(h.x,h.z,ids),stops=valid.length?valid:extra.picks;
    const candidates=stops.slice().sort((a,b)=>a.m-b.m);
    const s={cell:grid(h.x,h.z),x:h.x,z:h.z,label:h.name,mass:(h.weight||1)*100000,stops,candidates,hubId:h.id,role:h.role,weight:h.weight||1};
    represented[4]+=s.mass;register(4,s);if(stops.length)hubs.push(s);
  }
  const pools=byKind.map(a=>makePool(a,s=>s.mass));
  const phases=byKind.map(a=>Array.from({length:5},(_,i)=>makePool(a.filter(x=>x.phase===i),s=>s.mass)));
  return {zones,byKind,pools,phases,hubs,housingFloor,usedLots,represented,admitted,stopCount:indexed.size};
}

export function buildFlowCatchments(city,net){const it=buildFlowCatchmentsSteps(city,net);let r;while(!(r=it.next()).done);return r.value;}

// Curves integrate to approximately 1 over 24 h. Fraction of all calibrated daily trips,
// then day-type factor. Times/widths are GAME minutes; areas have different clock phases.
const channels=[
 // from,to,purpose,base share,weekend,holiday, [peak,sd,weight]...
 [0,1,'work',.225,.29,.17,[[470,48,.82],[630,78,.13],[790,90,.05]]],
 [1,0,'return-work',.225,.29,.17,[[1055,68,.79],[1190,78,.14],[840,145,.07]]],
 [0,2,'school',.084,.105,.042,[[435,25,.8],[590,51,.075],[795,40,.125]]],
 [2,0,'return-school',.084,.105,.042,[[960,41,.43],[1055,32,.35],[1275,31,.15],[705,25,.07]]],
 [0,7,'shift',.066,.74,.64,[[365,37,.30],[445,36,.23],[814,37,.23],[1290,44,.24]]],
 [7,0,'return-shift',.066,.74,.64,[[400,42,.24],[873,45,.30],[1020,38,.23],[1378,43,.23]]],
 [0,3,'shopping',.048,2.45,3.12,[[675,72,.29],[855,74,.37],[1105,80,.34]]],
 [3,0,'return-shopping',.048,2.45,3.12,[[760,70,.24],[970,76,.38],[1220,74,.38]]],
 [1,3,'lunch',.012,.48,.3,[[737,29,1]]], [3,1,'return-lunch',.012,.48,.3,[[799,31,1]]],
 [0,5,'medical',.025,.77,.65,[[500,48,.7],[658,58,.13],[831,68,.17]]],
 [5,0,'return-medical',.025,.77,.65,[[657,60,.60],[800,54,.16],[995,75,.24]]],
 [0,6,'sightseeing',.019,3.6,5.3,[[568,69,.51],[842,67,.37],[1070,51,.12]]],
 [6,0,'return-sightseeing',.019,3.6,5.3,[[744,62,.26],[1034,80,.59],[1232,69,.15]]],
 [0,4,'catch-train',.029,1.29,1.68,[[458,90,.37],[773,119,.30],[1045,95,.33]]],
 [0,3,'errands',.017,1.4,1.2,[[580,56,.50],[880,78,.50]]],
 [3,0,'return-errands',.017,1.4,1.2,[[670,59,.50],[955,80,.50]]],
 [0,0,'visit',.024,2.6,3.0,[[653,133,.30],[935,112,.45],[1182,105,.25]]],
];
const curve=(m,curve)=>{let v=.009/1440;for(const [peak,sd,w] of curve){
  const d=(mod(m-peak+720,1440)-720)/sd;v+=.991*w*Math.exp(-.5*d*d)/(Math.sqrt(TAU)*sd)}return v};
const curveTable=new Array(channels.length);
function shape(i,m){let t=curveTable[i];if(!t){t=curveTable[i]=new Float32Array(1440);for(let x=0;x<1440;x++)t[x]=curve(x+.5,channels[i][6])}return t[mod(m,1440)]}
function profile(r,purpose){const budget=r(),time=r(),crowd=r(),short=purpose.includes('medical');
  return {maxWalkM:Math.round((short?340:650)+(short?620:1020)*r()),maxWaitSec:Math.round((short?8:9)*60+(10+r()*14)*60*(.55+.45*budget)),
    timeWeight:.85+.55*time,walkWeight:(short?1.67:1.08)+.66*r(),waitWeight:1.23+.57*time,
    fareWeight:24+103*budget,crowdWeight:.10+.95*crowd,transferPenaltySec:Math.round(105+r()*240)};
}
function chooseAccess(site,r,prof){let total=0;const arr=site.stops;
  const scale=site.type===4?290:155;let cap=prof.maxWalkM;
  for(const v of arr)if(v.m<=cap)total+=(v.mode==='metro'?1.55:1)*Math.exp(-v.m/scale);
  if(!total)return arr[0];let x=total*r();for(const v of arr)if(v.m<=cap){
    x-=(v.mode==='metro'?1.55:1)*Math.exp(-v.m/scale);if(x<=0)return v}return arr[0];
}
const arrivalsCDF=u=>{u=clamp(u,0,1);return u*u*(6+u*(-8+3*u))}; // Beta(2,3)
export function createFlowDemand(city,net,options={}){
  const seeded=options.seed??city.seed??20261217,seed=typeof seeded==='number'?seeded:str(seeded);
  const start=options.startDate??new Date(), catchments=options.catchments??buildFlowCatchments(city,net);
  const {zones,byKind,pools,phases,hubs}=catchments;
  // Explicit game-world calibration: modeled residential gross floor, not FPS,
  // vehicle limit, camera distance or indoor render complexity.
  // 用地决定全市需求。原先另按站名、车容量投放的客流并入此预算。
  // 同一小区同一时刻共用一次寻路，保留每人的容量、上下车和拒载统计。
  const weight=options.dailyTrips==null ? 4 : 1;
  const base=options.dailyTrips??Math.max(10,Math.round(catchments.housingFloor/1150||zones.length*130))*weight;
  const strength=Math.max(0,options.scale??1),days=new Map(),minutes=new Map(),link=new Map();
  const shifts=[-29,-14,0,13,32];
  function dayData(d){if(days.has(d))return days.get(d);
    const kind=options.eventDay && options.eventDay!=="auto" ? options.eventDay : flowDayKind(start,d,options.holidays||[],options.workdays||[]);
    const daySeed=mix(seed^mix(civil(start)+d)),r=random(daySeed);
    const v={kind,daySeed,gain:.96+.08*r(),offset:Array.from({length:channels.length},()=>Math.round(r()*12-6)),rail:[]};
    for(const h of hubs){const he=random(mix(daySeed^str(h.hubId)));
      const hsr=h.hubId==='hsr',startMin=320+he()*30+20*(h.hubId==='lj-tech');
      for(let min=startMin,n=0;min<23*60+26;n++){
        const peak=(min>410&&min<570)||(min>965&&min<1130);
        const second=d*DAY+Math.round(min*60), size=Math.max(0,Math.round((hsr?153:91)*(peak?1.15:1)*h.weight*(.75+.5*he())*strength*(kind==='holiday'?1.42:kind==='weekend'?1.17:1)));
        v.rail.push({id:h.hubId+':'+d+':'+n,hubId:h.hubId,name:h.label,site:h,second,count:size,
          firstExit:second+Math.round(48+he()*47),spread:Math.round(250+he()*149)});
        min+=(hsr?47:h.hubId==='lj-tech'?79:65)*(peak?.78:1)*(.84+.32*he());
      }}v.rail.sort((a,b)=>a.second-b.second);
    days.set(d,v);if(days.size>3)days.delete(days.keys().next().value);return v;
  }
  // Keep a stable small choice set for commuters of the same source/catchment.
  // Distance decay is evaluated against actual locations, with a separate
  // citywide attraction sample so e.g. the main hospital need not be next door.
  function destination(site,k,variant){const id=(site.idx*8+k)*8+variant;if(link.has(id))return link.get(id);
    const r=random(mix(seed^id)),p=pools[k];if(!p.total)return null;
    const range=[4800,6300,3250,3700,9000,5200,6400,7000][k];
    let best=null,bestScore=Infinity;
    for(let n=0;n<18;n++){const s=draw(p,r);const d=Math.hypot(s.x-site.x,s.z-site.z);
      if(s===site||d<420)continue;const score=-Math.log(Math.max(1e-10,r()))*(1+(d/range)**2)*(d<850?4:1);
      if(score<bestScore){best=s;bestScore=score}}
    if(!best)for(const s of p.a){if(s!==site&&Math.hypot(s.x-site.x,s.z-site.z)>=280){best=s;break}}
    // bounded, deterministic cache; evictions change speed only, never chosen OD.
    if(link.size>=16384)link.delete(link.keys().next().value);link.set(id,best);return best;
  }
  function trip(list,site,k,n,t,purpose,r,srcType,railEvent=null){
    if(!site||!n)return;const dest=destination(site,k,Math.floor(r()*8));if(!dest)return;
    const p=profile(r,purpose),a=chooseAccess(site,r,p),b=chooseAccess(dest,r,p);
    if(!a||!b)return;
    list.push({from:a.id,to:b.id,count:n,departSec:t,purpose,profile:p,
      originZone:site.idx,destinationZone:dest.idx,originType:KINDS[srcType],destinationType:KINDS[k],
      accessM:a.m,egressM:b.m,accessChoices:site.accessOptions.get(a.id),egressChoices:dest.egressOptions.get(b.id),railEvent:railEvent?.id??null});
  }
  // The preview may run out of time while generating a minute. Keep one
  // private generator with its local RNG; never expose a partial, unsorted
  // minute. The real demand clock finishes the same work without a deadline.
  let preparing;
  function minute(m,until=Infinity){
    if(minutes.has(m))return minutes.get(m);
    if(until!==Infinity && performance.now()>=until)return null;
    // Only retain a suspended iterator. If speculation throws, the next real
    // request must start a fresh deterministic minute, not a closed iterator.
    const it=preparing?.m===m?preparing.it:minuteSteps(m);
    preparing=null;
    do{
      const step=it.next();
      if(step.done)return step.value;
    }while(until===Infinity||performance.now()<until);
    preparing={m,it};
    return null;
  }
  function* minuteSteps(m){
    let work=0;
    const d=Math.floor(m/1440),clock=mod(m,1440),a=dayData(d),r=random(mix(a.daySeed^mix(clock+1))),out=[];
    for(let i=0;i<channels.length;i++){
      const [src,k,pur,share,we,hol]=channels[i];
      if(!pools[src].total||!pools[k].total)continue;
      const coef=base/weight*strength*a.gain*share*(a.kind==='workday'?1:a.kind==='weekend'?we:hol);
      for(let j=0;j<5;j++){const q=phases[src][j];if(!q.total)continue;
        const count=nround(coef*(q.total/pools[src].total)*shape(i,clock-shifts[j]-a.offset[i]),r);
        for(let rest=count;rest>0;){const n=Math.min(rest,1+Math.floor(r()*7)),site=draw(q,r);
          trip(out,site,k,n*weight,m*60+r()*60,pur,r,src);rest-=n;
          if((++work&7)===0)yield;}
      }}
    for(const e of a.rail){
      if(e.firstExit>=m*60+60)break;
      if(e.firstExit+e.spread<=m*60)continue;
      const l=clamp((m*60-e.firstExit)/e.spread,0,1),u=clamp(((m+1)*60-e.firstExit)/e.spread,0,1);
      const target=x=>Math.floor(e.count*arrivalsCDF(x)+1e-8);
      let rem=target(u)-target(l);
      while(rem>0){const n=Math.min(rem,1+Math.floor(r()*7)),toKind=r();
        trip(out,e.site,toKind<.62?0:toKind<.82?1:toKind<.9?3:6,n,e.firstExit+e.spread*(l+(u-l)*r()),'rail-arrival',r,4,e);rem-=n;
        if((++work&7)===0)yield;}
    }
    out.sort((x,y)=>x.departSec-y.departSec);
    // Stable group IDs including calendar date; people in a cohort are distinct
    // (e.g. id:0..count-1) but do not need individual Three.js objects.
    for(let n=0;n<out.length;n++)out[n].demandId=(a.daySeed>>>0).toString(36)+'/'+clock+'/'+n;
    minutes.set(m,out);if(minutes.size>2)minutes.delete(minutes.keys().next().value);return out;
  }
  function visit(t0,t1,emit,until){
    if(!(t1>t0)||!Number.isFinite(t0)||!Number.isFinite(t1))return 0;
    let count=0;
    for(let m=Math.floor(t0/60),end=Math.ceil(t1/60);m<end;m++){
      const list=minute(m,until);
      if(!list)return null;
      for(const v of list){
        if(v.departSec>=t1)break;
        if(v.departSec>=t0){emit(v);count+=v.count;}
      }
    }
    return count;
  }
  function step(t0,t1,emit){return visit(t0,t1,emit,Infinity);}
  // Only return complete slices. No group is committed or dispatched here.
  function upcomingTrips(t0,t1,until=Infinity){
    const trips=[];
    return visit(t0,t1,v=>trips.push(v),until)===null?null:trips;
  }
  return {step,upcomingTrips,zones,catchments,baseDailyTrips:base,railArrivals:(day=0)=>dayData(day).rail,
    dayKind:(day=0)=>dayData(day).kind,cacheSize:()=>({days:days.size,minutes:minutes.size,links:link.size})};
}
