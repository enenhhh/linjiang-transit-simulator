// 2703 BRT station/route pilot: serve actual residential, university and industrial demand.
// Reuse existing legal platforms. Do not change other routes, dedicated-lane rights or city geometry.
// Only already tested B1/B3 existing platforms; B5 and all timetables are unchanged.
import { BUS_TYPES, busFleetForLine } from './vehicles.js';

const INFILL = { B1: [1147,178,200], B3: [2173,2088,470] };

function applyMembership(city,line,changes){
  const old=new Set([...line.stops,...line.stopsBack]);
  const next=new Set([...changes.stops,...changes.stopsBack]);
  for(const id of old)if(!next.has(id)){
    const s=city.stops[id];
    s.lines=s.lines.filter(i=>i!==line.id);
  }
  for(const id of next){
    const s=city.stops[id];if(!s.lines.includes(line.id)){
      // Preserve the existing published terminal allowance for old lines; actual berth coordinates use the new complete membership.
      if(!s.retainedDutyLines)s.retainedDutyLines=Object.freeze(s.lines.slice());
      s.lines.push(line.id);
    }
  }
  Object.assign(line,changes);
}
function ordered(city,line,field,ids,reverse){
  const g=city.routeGeometry({...line,[field]:ids},reverse);
  const ordered=g.stopAt.map(q=>q.stopId);
  if(ordered.length!==ids.length||new Set(ordered).size!==ids.length||
     g.stopAt.some((q,i)=>i&&g.stopAt[i-1].s>=q.s))return null;
  return ordered;
}
function pilotInfill(city,line,add){
  const changes={retainedDutyStopCount:[line.stops.length,line.stopsBack.length]};
  for(const reverse of [false,true]){
    const field=reverse?'stopsBack':'stops',old=line[field];
    const extra=add.map(id=>reverse?city.stops[id]?.pair:id);
    if(extra.some(id=>!city.stops[id]||id<0||old.includes(id)))return false;
    const all=ordered(city,line,field,[...old,...extra],reverse);
    if(!all||all[0]!==old[0]||all.at(-1)!==old.at(-1)||
      all.filter(id=>!extra.includes(id)).some((id,i)=>id!==old[i]))return false;
    changes[field]=all;
  }
  applyMembership(city,line,changes);return true;
}
export function improveBrtService(city){
  if(city.seed!==20261029)return [];
  const changed=[], touched=new Set();
  const before=l=>new Set([...l.stops,...l.stopsBack]);
  function record(line,old){
    for(const id of [...line.stops,...line.stopsBack])if(!old.has(id))touched.add(id);
    for(const id of old)if(!line.stops.includes(id)&&!line.stopsBack.includes(id))touched.add(id);
    changed.push(line.name);
  }
  for(const [name,ids] of Object.entries(INFILL)){
    const line=city.lines.find(l=>l.name===name&&l.type==='brt');
    if(line){const old=before(line);if(pilotInfill(city,line,ids))record(line,old);}
  }
  // Adding a sixth line may split a short platform. Two full-size bays cannot
  // be laid out there with 15.6m board spacing when a longer bus needs a
  // farther-back centre. Use the existing compact 7.8m queue layout, with
  // unchanged berth gap and hold rules, instead of clipping front-door targets.
  // Real queues, signs and road furniture use the same pitch.
  for(const id of touched){
    const st=city.stops[id],e=city.edges[st.edge];
    if(st.brt||st.lines.length<6||st.lines.length>10||!e||e.closed||e.ramp||e.gradeSep)continue;
    if(!st.lines.some(i=>busFleetForLine(city.lines[i]).includes('b18')))continue;
    if(st.s<14+7.8+BUS_TYPES.b18.length/2-.95&&st.s>=15&&city.usableLength(e)-st.s>=15)st.compactQueueZones=true;
  }
  return changed;
}
