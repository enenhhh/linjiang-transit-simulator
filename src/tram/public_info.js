// Public-only T1 data. Audited after 2803 main.js installs T1 corridor; never registers a routing
// edge and never pretends that a near surface transit stop is a legal crossing.
import { T1, stops, pos, endIndex, pose } from './ops.js';
export const ACCESS_AUDIT = {"seed":20261029,"release":"2026122803","stations":[{"id":1,"anchor":[-1931.4,446.8],"zebraM":54.94,"bus":[{"id":"bus:156","name":"游乐园南","m":133,"lines":["4路","28路","N6"]},{"id":"bus:157","name":"游乐园南","m":133.9,"lines":["4路","28路","游1","N6"]}],"metro":[]},{"id":2,"anchor":[-2450.2,701.7],"zebraM":119.02,"bus":[{"id":"bus:310","name":"和平南路地铁站","m":37.9,"lines":["8路","41路"]},{"id":"bus:311","name":"和平南路地铁站","m":37.9,"lines":["8路","41路"]}],"metro":[{"id":"metro:51","name":"和平南路","label":"E口","m":27.2,"lines":[5,13]}]},{"id":3,"anchor":[-2484.9,1166.9],"zebraM":159.02,"bus":[{"id":"bus:313","name":"滨江公园西","m":60.1,"lines":["8路","41路"]},{"id":"bus:312","name":"滨江公园西","m":60.1,"lines":["8路","41路"]}],"metro":[]},{"id":4,"anchor":[-2535.4,1816.3],"zebraM":68.55,"bus":[{"id":"bus:314","name":"和平路枫林北路口","m":36.1,"lines":["8路"]},{"id":"bus:315","name":"和平路枫林北路口","m":36.1,"lines":["8路"]}],"metro":[{"id":"metro:133","name":"江南西路","label":"D口","m":169.3,"lines":[13]}]},{"id":5,"anchor":[-2164.9,1989.8],"zebraM":108.08,"bus":[{"id":"bus:195","name":"世纪大道墨池东路口","m":83.9,"lines":["5路","108路","N4","N8","社区5"]},{"id":"bus:194","name":"世纪大道墨池东路口","m":83.9,"lines":["5路","社区5","108路","N4","N8"]}],"metro":[]},{"id":6,"anchor":[-1608.5,1981.2],"zebraM":82.27,"bus":[{"id":"bus:196","name":"安居家园","m":78.5,"lines":["5路","41路","社区5","108路","N4","N8"]},{"id":"bus:197","name":"安居家园","m":78.5,"lines":["5路","41路","108路","N4","N8","社区5"]}],"metro":[]},{"id":7,"anchor":[-1080.0,1967.6],"zebraM":97.82,"bus":[{"id":"bus:199","name":"世纪大道杏林北路口","m":29.1,"lines":["5路","31路","B1","108路","N4","N8"]},{"id":"bus:198","name":"世纪大道杏林北路口","m":29.1,"lines":["5路","31路","B1","108路","N4","N8"]}],"metro":[]},{"id":8,"anchor":[-299.8,1888.4],"zebraM":42.7,"bus":[{"id":"bus:610","name":"海棠路碧云东巷口","m":46.8,"lines":["38路"]},{"id":"bus:611","name":"海棠路碧云东巷口","m":61,"lines":["38路"]}],"metro":[]},{"id":9,"anchor":[569.6,1836.1],"zebraM":42.55,"bus":[{"id":"bus:542","name":"海棠华庭","m":98.8,"lines":["31路","N4"]},{"id":"bus:543","name":"海棠华庭","m":98.8,"lines":["31路","N4"]}],"metro":[{"id":"metro:21","name":"世纪大道","label":"C口","m":119.4,"lines":[2]}]},{"id":10,"anchor":[1250.8,1893.3],"zebraM":55.53,"bus":[{"id":"bus:541","name":"紫荆公馆","m":26,"lines":["31路","B1","N4"]},{"id":"bus:540","name":"紫荆公馆","m":26,"lines":["31路","B1","N4"]}],"metro":[]},{"id":11,"anchor":[1758.8,1939.9],"zebraM":105.69,"bus":[{"id":"bus:538","name":"世纪大道沧浪东巷口","m":81.5,"lines":["31路","N4"]},{"id":"bus:539","name":"世纪大道沧浪东巷口","m":81.5,"lines":["31路","N4"]}],"metro":[{"id":"metro:131","name":"江南路","label":"C口","m":34.4,"lines":[12]}]},{"id":12,"anchor":[2199.5,1954.4],"zebraM":72.14,"bus":[{"id":"bus:2820","name":"世纪大道新华路口","m":49.6,"lines":["社区21","社区7","N4"]},{"id":"bus:1928","name":"世纪大道新华路口","m":49.6,"lines":["社区21","社区7","N4"]}],"metro":[]},{"id":13,"anchor":[2517.4,2369.6],"zebraM":75.22,"bus":[{"id":"bus:1933","name":"绿城公馆南","m":139.8,"lines":["社区21"]},{"id":"bus:2816","name":"绿城公馆南","m":149.7,"lines":["社区21"]}],"metro":[{"id":"metro:36","name":"新华路","label":"D口","m":162.8,"lines":[3]}]},{"id":14,"anchor":[2742.7,2805.5],"zebraM":57.95,"bus":[{"id":"bus:458","name":"新华路画眉东巷口","m":56.6,"lines":["16路","31路","社区7","高峰快线2"]},{"id":"bus:459","name":"新华路画眉东巷口","m":56.6,"lines":["16路","31路","高峰快线2","社区7"]}],"metro":[]},{"id":15,"anchor":[3050.0,3393.2],"zebraM":54.6,"bus":[{"id":"bus:1292","name":"新华路浣花东路口","m":253.2,"lines":["16路","31路","快2","B2","95路","102路","社区7"]},{"id":"bus:1291","name":"新华路浣花东路口","m":253.3,"lines":["16路","31路","快2","社区7","B2","95路","102路"]}],"metro":[{"id":"metro:110","name":"浣花东路","label":"B口","m":161.4,"lines":[10]}]},{"id":16,"anchor":[3338.6,3926.4],"zebraM":56.56,"bus":[{"id":"bus:460","name":"玉兰名苑","m":59.7,"lines":["16路","31路","社区7","高峰快线2","B2","95路","102路"]},{"id":"bus:461","name":"玉兰名苑","m":59.7,"lines":["16路","31路","高峰快线2","B2","95路","102路","社区7"]}],"metro":[]},{"id":17,"anchor":[3435.2,4405.5],"zebraM":103.85,"bus":[{"id":"bus:2627","name":"玉兰名苑南","m":28.9,"lines":["165路","167路","31路","102路"]},{"id":"bus:2626","name":"玉兰名苑南","m":28.9,"lines":["165路","167路","31路","102路"]}],"metro":[]},{"id":18,"anchor":[2965.1,4571.0],"zebraM":98,"bus":[{"id":"bus:2625","name":"奥体中心北","m":23.8,"lines":["165路"]},{"id":"bus:2624","name":"奥体中心北","m":23.8,"lines":["165路"]}],"metro":[]},{"id":19,"anchor":[2341.8,4691.2],"zebraM":65.15,"bus":[{"id":"bus:534","name":"奥体中心地铁站","m":117,"lines":["31路","86路","102路","165路"]},{"id":"bus:535","name":"奥体中心地铁站","m":122.2,"lines":["31路","86路","102路","165路"]}],"metro":[{"id":"metro:24","name":"奥体中心","label":"C口","m":30.1,"lines":[2,6]}]}]};
export function tramStationInfo(city,i){
 const st=city?.tram?.stops?.[i];if(!st)return null;
 const p=pos(st.s),a=city.seed===ACCESS_AUDIT.seed&&ACCESS_AUDIT.stations[i];
 const valid=!!(a&&a.id===st.id&&Math.round(p.x*10)===Math.round(a.anchor[0]*10)&&Math.round(p.z*10)===Math.round(a.anchor[1]*10));
 const bus=valid?a.bus.filter(x=>{const b=city.stops[Number(x.id.slice(4))];return b?.name===x.name&&b.lines?.length}).map(x=>({...x,lines:city.stops[Number(x.id.slice(4))].lines.map(id=>city.lines[id]?.name).filter(Boolean)})):[];
 const metro=valid?a.metro.filter(x=>{const b=city.metro?.stations?.[Number(x.id.slice(6))];return b?.name===x.name&&b.entrances?.some(e=>e.label===x.label&&!e.closed)}).map(x=>({...x,lines:city.metro.stations[Number(x.id.slice(6))].lines})):[];
 const access=city.tramPedAccess?.find(w=>w.station===i),walks=access?.connections||[],metroWalks=access?.metroConnections||[];
 return {i,id:st.id,name:st.name,x:p.x,z:p.z,h:p.h,road:st.road,chainage:st.s,bus,metro:metro.filter(m=>!metroWalks.some(w=>w.id===m.id)),walks,metroWalks,walkingVerified:!!access,auditRelease:valid?ACCESS_AUDIT.release:null,nearestExistingZebraM:valid?a.zebraM:null};
}
// Equal display names and line sets can identify opposing platforms. Keep the
// raw audited points, but group them only for presentation, retaining count.
export function tramBusRefs(info){
 const groups=new Map();
 for(const b of info?.bus||[]){const key=JSON.stringify([b.name,[...b.lines].sort()]);const g=groups.get(key);if(g){g.m=Math.min(g.m,b.m);g.count++;}else groups.set(key,{...b,count:1});}
 return [...groups.values()].sort((a,b)=>a.m-b.m);
}
const offsetAt=(i,dir)=>dir>0?stops[i].a:stops[i].b;
export function tramPublicTimes(i,dir,seconds,scale=1,net=null){
 if(!Number.isInteger(i)||i<0||i>=stops.length||![1,-1].includes(dir))return null;
 const at=offsetAt(i,dir)*scale,now=((Number(seconds)%86400)+86400)%86400;
 const times=T1.departures.map(m=>m*60+at),terminal=i===endIndex(dir);
 // In a session that changed speed, keep published offsets for requests
 // already made. Today's unrequested slots follow the new rate.
 const base=(net?.serviceDay??0)*86400;
 let next=null;
 for(let j=0;j<times.length;j++){
  const dep=T1.departures[j]*60;
  if(net?.runs?.size){
   const key='tram:T1:'+dir+'@';
   const run=net.runs.get(key+(base+dep));
   if(run)times[j]=dep+offsetAt(i,dir)*run.scheduleScale;
  }
  if(times[j]>=now&&(next==null||times[j]<next))next=times[j];
  // At midnight a previous day's late trip can precede today's first.
  if(dep+4*offsetAt(i,dir)>=86400+now){
   const prior=net?.runs?.get('tram:T1:'+dir+'@'+(base+dep-86400));
   const carry=dep+offsetAt(i,dir)*(prior?.scheduleScale??scale)-86400;
   if(carry>=now&&(next==null||carry<next))next=carry;
  }
 }
 return {times,first:times[0],last:times.at(-1),next:terminal?null:next,
  terminal,towards:stops[endIndex(dir)].name,origin:stops[endIndex(-dir)].name};
}
export function tramVisibleETA(net,i,dir){
 if(!net||!Number.isInteger(i)||i===endIndex(dir))return null;
 let best=null;
 for(const t of net.live||[]){
  if(t.finished||t.dir!==dir)continue;
  const d=dir*(stops[i].s-t.s);if(d<-.2)continue;
  const at=t.stopped===i;
  // Predict from the actual section and remaining door cycle in physical
  // seconds. A change in clock rate affects predictions, never train pose.
  let remaining=0;
  if(!at){
   const j=t.i,here=stops[j],to=offsetAt(i,dir)-offsetAt(j,dir);
   if(t.phase==='run'&&stops[j-dir]){
    const prev=stops[j-dir],fraction=Math.min(1,Math.abs(here.s-t.s)/Math.abs(here.s-prev.s));
    remaining=to+fraction*(offsetAt(j,dir)-offsetAt(j-dir,dir)-prev.wait);
   }else{
    const doors=t.phase==='closing'?t.door*1.65:t.phase==='ready'?0:
      (1-t.door)*1.35+Math.max(0,t.hold)+1.65;
    remaining=to-here.wait+doors;
   }
  }
  const sec=at?0:Math.max(1,Math.round(remaining*(net.serviceScale||1)));
  const open=at&&t.phase==='open'&&t.door>.95,departing=at&&(t.phase==='ready'||t.phase==='closing');
  const item={sec,at,open,departing,id:t.id,tripId:t.tripId??null,
    held:t.phase==='run'&&t.v<.1&&(t.staticTime||0)>=30};
  if(!best||sec<best.sec||sec===best.sec&&open&&!best.open)best=item;
 }
 return best;
}
// One arrival decision serves the island display, the boarding prompt and City Transit.
 // A queued run is real service, but has no safe arrival countdown until it leaves the origin.
export function tramArrivalStatus(net,i,dir,seconds=net?.seconds??0){
 if(!Number.isInteger(i)||i<0||i>=stops.length||![1,-1].includes(dir)||i===endIndex(dir))return {kind:'terminal',pendingCount:0,sec:null};
 let pendingCount=0,pendingDeparture=Infinity;
 for(const run of net?.pending?.values?.()||[]){
  if(run.dir!==dir||run.state!=='pending')continue;
  pendingCount++;pendingDeparture=Math.min(pendingDeparture,run.plannedDepartureSec);
 }
 const pending={pendingCount,pendingDeparture:pendingCount?pendingDeparture:null};
 const live=tramVisibleETA(net,i,dir);
 if(live)return {...pending,kind:live.open?'open':live.departing?'departing':live.at?'at':live.held?'held':'live',
   sec:live.held?null:live.sec,live};
 if(pendingCount)return {...pending,kind:'pending',sec:null};
 // Once running, enumerate future departures at the origin, not elapsed timetable
 // arrivals from cancelled, already-passed or completed trips. Only a live train
 // or a pending dispatch can represent a departure that should already have left.
 const now=Number.isFinite(net?.absoluteSeconds)?net.absoluteSeconds:null;
 const day=now==null?null:Math.floor(now/86400)*86400;
 const offset=offsetAt(i,dir)*(net?.serviceScale||1);
 let next=null;
 if(day==null)next=tramPublicTimes(i,dir,seconds,net?.serviceScale).next;
 else {
  // 142 ordered departures per direction: binary-search the future origin slot.
  let lo=0,hi=T1.departures.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(day+T1.departures[mid]*60<now)lo=mid+1;else hi=mid;}
  for(let n=lo;n<T1.departures.length;n++){
   const dep=day+T1.departures[n]*60,id='tram:T1:'+dir+'@'+dep;
   if(net.runs?.has(id))continue;
   next=dep-day+offset;break;
  }
 }
 if(next==null)return {...pending,kind:'closed',sec:null};
 const local=now==null?((seconds%86400)+86400)%86400:now-day;
 return {...pending,kind:'planned',plannedAt:next,sec:Math.max(0,next-local)};
}
export function tramArrivalLabel(s){
 const mins=()=>Math.max(1,Math.ceil(s.sec/60));
 switch(s.kind){
  case 'terminal':return '终点站';
  case 'open':return '正在上客';
  case 'departing':return '即将发车';
  case 'at':return '正在停靠';
  case 'held':return '车辆延误';
  case 'live':return s.sec<45?'即将到站':'约 '+mins()+' 分钟';
  case 'pending':return '始发待发';
  case 'planned':return '计划 '+mins()+' 分钟';
  default:return '末班已过';
 }
}
const mapCache=new WeakMap();
export function tramPublicMap(city,net,index=0,dir=1){
 if(!city?.tram)return null;
 let data=mapCache.get(city);
 if(!data){data={points:city.tram.path.map(([x,z])=>({x,z})),stations:city.tram.stops.map((s,i)=>({...pos(s.s),name:s.name,i}))};mapCache.set(city,data);}
 return {...data,index,dir,
   markers:(net?.live||[]).filter(t=>!t.finished).map(t=>({...pose(t),color:'#ffad79',label:t===net.focal?'当前电车':''}))};
}
