import { SHORT_BUS_EXTENSIONS } from './baked/short_bus_extensions.js';
import { lineRoadStats } from './city_bus.js';
import { busDeadheadGeometry } from './bus_deadhead.js';
import { refreshTerminalHubs } from './bus_terminal_hubs.js';
import { busTimetable } from './bus_service.js';
import { zoneBerth } from './stop_zones.js';
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const legal=(c,legs)=>{
 const used=new Set();
 for(let i=0;i<legs.length;i++){
  const l=legs[i],e=c.edges[l.edge];if(!e||e.closed||e.busForbidden||e.gradeSep||e.stub||['highway','expressway'].includes(e.cls)||used.has(e.id)||!c.canTraverse(e,l.dirSign))return false;
  used.add(e.id);
  if(i){const p=legs[i-1],a=c.edges[p.edge],at=p.dirSign>0?a.b:a.a;if(at!==(l.dirSign>0?e.a:e.b)||!c.canTurn(at,a,e))return false;}
 }
 return true;
};
/** Fixed-city extensions only. Preserve old identities and every served stop;
 *  newly shared stops are existing city platforms, not invented depots. */
export function installShortBusExtensions(city){
 if(city.seed!==20261029)return [];
 const changes=[],formerTerminals=new Set();
 for(const row of SHORT_BUS_EXTENSIONS){
  const l=city.lines[row.id];
  if(!l||l.name!==row.name||l.type!=='normal'||l.trolley||l.loop||
    !same(l.stops,row.old[0])||!same(l.stopsBack,row.old[1]))throw Error('短线延伸的原班线站序不一致：'+row.name);
  const legs=row.legs.map(d=>d.map(v=>({edge:Math.abs(v),dirSign:Math.sign(v)})));
  if(!legs.every(g=>legal(city,g)))throw Error('短线延伸存在不合法道路：'+row.name);
  const candidate={...l,legs:legs[0],legsBack:legs[1],stops:[...row.stops[0]],stopsBack:[...row.stops[1]]};
  for(const [i,seq] of row.stops.entries()){
   if(new Set(seq).size!==seq.length||!row.old[i].every((x,j)=>x===seq[seq.indexOf(row.old[i][0])+j]))throw Error('短线延伸改变原站序：'+row.name);
   if(!same(city.routeGeometry(candidate,!!i).stopAt.map(s=>s.stopId),seq))throw Error('短线延伸站台不在相应方向道路：'+row.name);
  }
  const stats=lineRoadStats(city,candidate);
  if(stats.xwayM||stats.uturns||stats.minHeightLimit!=null&&stats.minHeightLimit<3.5)throw Error('短线延伸道路不适配：'+row.name);
  const terminal=city.stops[row.target],back=city.stops[row.targetBack],turn=busDeadheadGeometry(city,terminal,back);
  if(terminal?.pair!==back?.id||!turn||turn.length>1450)throw Error('短线延伸折返道路不成立：'+row.name);
  for(const seq of row.old)for(const id of [seq[0],seq.at(-1)])formerTerminals.add(id);
  const oldSet=new Set([...l.stops,...l.stopsBack]),added=[...new Set(row.stops.flat())].filter(id=>!oldSet.has(id));
  // Existing terminal plan estimates are retained for the other routes that
  // share a new platform. Actual stopping position is still recomputed.
  for(const id of added){
   const s=city.stops[id];if(!s?.lines?.length||s.lines.includes(l.id))throw Error('短线延伸站位状态不一致：'+row.name);
   if(!s.retainedDutyLines)s.retainedDutyLines=Object.freeze([...s.lines]);
   s.lines.push(l.id);
  }
  Object.defineProperty(l,'shortExtensionOriginal',{value:{legs:l.legs,legsBack:l.legsBack,stops:l.stops,stopsBack:l.stopsBack,roadStats:l.roadStats},enumerable:false});
  Object.assign(l,candidate,{roadStats:stats,shortExtension:true});
  if(row.peak)l.extensionPeakBase=row.peak;
  // If a former departure curb had a special offset, never move the old
  // berth's timetable to the new end; busTimetable checks the stop identity.
  changes.push({line:l.id,name:l.name,added,terminal:terminal.id,terminalBack:back.id,turnLength:turn.length,oldStops:row.old.map(x=>x.length),newStops:row.stops.map(x=>x.length)});
 }
 const terminalNow=new Set(city.lines.flatMap(l=>[l.stops?.[0],l.stops?.at(-1),l.stopsBack?.[0],l.stopsBack?.at(-1)]));
 for(const id of formerTerminals){const s=city.stops[id];if(!terminalNow.has(id)&&!terminalNow.has(s?.pair))delete s.terminal;}
 refreshTerminalHubs(city);
 // 同一物理泊位的同秒发车错开，不挪动原线路班次、也不减少班次数。
 // 多线路站台可并行的不同泊位不受此规则影响。
 for(const q of changes){
  const l=city.lines[q.line],st=city.stops[q.terminalBack],rev=l.stopsBack[0]===st.id;
  const at=zoneBerth(city,st,l.id),occupied=[];
  for(const other of city.lines){
   if(other===l||Math.abs(zoneBerth(city,st,other.id)-at)>=13)continue;
   for(const back of [false,true])if((back?other.stopsBack:other.stops)?.[0]===st.id)
     occupied.push(...busTimetable(other,back));
  }
  const fixed=[...new Set(occupied)].sort((a,b)=>a-b);
  const orig=busTimetable({...l,terminalSlot:undefined},rev);
  if(!orig.some(t=>fixed.includes(t)))continue;
  for(const offset of [60,-60,30,-30,90,-90]){
   const terminalSlot={stop:st.id,offset,occupied:fixed};
   const trial=busTimetable({...l,terminalSlot},rev);
   if(trial.length===orig.length&&trial.every(t=>!fixed.includes(t))){
    l.terminalSlot=terminalSlot;q.berthOffset=offset;q.shifted=trial.filter((t,i)=>t!==orig[i]).length;break;
   }
  }
  if(!q.shifted)throw Error('新终点同泊位时刻无法安全错开：'+l.name);
 }
 return changes;
}
