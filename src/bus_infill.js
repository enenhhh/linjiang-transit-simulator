// 片区线路建完后，既有线路才能看到后来增设的站台。只改停站表，不改道路和首末站。
import {busDirections} from './bus_directions.js';
export const localService = line => ['normal','community','night'].includes(line?.type) && !line.xway;
export function completeLocalStops(city) {
  const {lines,stops}=city, byRoad=new Map(), changes=[];
  const key=s=>s.edge*2+Number(s.dirSign>0);
  for (const s of stops) {
    if(s.terminal||s.terminalHub!=null||!s.lines.length) continue;
    const k=key(s);
    if(!byRoad.has(k))byRoad.set(k,[]);
    byRoad.get(k).push(s);
  }
  for(const line of lines) {
    if(!localService(line))continue;
    for(const back of busDirections(line)){
      const field=back?'stopsBack':'stops', old=line[field], legs=back?line.legsBack:line.legs;
      const seen=new Set(old), names=new Set(old.map(i=>stops[i].name)),extra=[];
      const keys=legs.map(key);
      for(const k of new Set(keys)) {
        if(keys.indexOf(k)!==keys.lastIndexOf(k))continue; // 无法唯一确定途经位置
        for(const s of byRoad.get(k)||[]) {
          if(seen.has(s.id)||names.has(s.name))continue;
          const e=city.edges[s.edge];
          if(e.closed||e.ramp||e.bridge||e.roundaboutRole==='ring')continue;
          const transfer=s.metro!=null||s.lines.some(id=>lines[id].type==='brt')||s.lines.length>=3;
          const rural=line.tier==='suburb'||e.outer;
          const gap=rural?(transfer?340:410):line.type==='community'?230:transfer?260:300;
          extra.push({s,transfer,gap});
        }
      }
      if(!extra.length)continue;
      const all=[...old,...extra.map(o=>o.s.id)];
      const geom=city.routeGeometry({...line,[field]:all},back);
      const at=new Map(geom.stopAt.map(q=>[q.stopId,q.s]));
      if(old.some((id,i)=>!at.has(id)||i&&at.get(id)<=at.get(old[i-1])))continue;
      const sequence=old.map(id=>({id,pos:at.get(id),gap:0}));
      if(line.loop)sequence.push({id:old[0],pos:geom.length+sequence[0].pos,gap:0});
      for(const x of extra){
        x.pos=at.get(x.s.id);
        if(line.loop&&x.pos<sequence[0].pos)x.pos+=geom.length;
        const j=sequence.findIndex(q=>q.pos>x.pos);
        if(j<1)continue;
        const a=x.pos-sequence[j-1].pos,b=sequence[j].pos-x.pos;
        if(Math.min(a,b)<x.gap)continue;
        x.score=(x.s.metro!=null?600:x.transfer?240:0)+Math.min(a,b)+Math.min(6,x.s.lines.length)*20;
      }
      for(const x of extra.filter(x=>x.score).sort((a,b)=>b.score-a.score||a.s.id-b.s.id)){
        const {s,pos,gap}=x;
        if(names.has(s.name))continue;
        const j=sequence.findIndex(q=>q.pos>pos),prev=sequence[j-1],next=sequence[j];
        if(pos-prev.pos<Math.max(gap,prev.gap)||next.pos-pos<Math.max(gap,next.gap))continue;
        sequence.splice(j,0,{id:s.id,pos,gap});
        names.add(s.name);
        changes.push({line:line.id,back,stop:s.id,gap});
      }
      if(line.loop)sequence.pop();
      line[field]=sequence.map(x=>x.id);
    }
  }
  // 普通往返线须在对侧也能停。两侧任一不满足间距，成对撤销这次加站。
  const accepted=new Set(changes.map(q=>[q.line,q.stop].join('/')));
  for(let i=changes.length-1;i>=0;i--){
    const {line,back,stop}=changes[i],l=lines[line];
    if(l.loop||accepted.has(line+'/'+stops[stop].pair))continue;
    const ids=back?l.stopsBack:l.stops;
    ids.splice(ids.indexOf(stop),1);changes.splice(i,1);
  }
  // 11、12 号线末班前的接驳，沿用原首班及各时段班距。
  for(const l of lines) {
    if(['社区15','社区9'].includes(l.name))l.hours=[[6.5,23.5]];
    if(l.name==='6路')l.hours=[[5.5,23.5]];
    if(l.name==='101路')l.hours=[[6,23.5]];
  }
  // 等所有方向都排完再更新，避免线路遍历顺序改变站点优先级。
  for(const {stop,line} of changes)if(!stops[stop].lines.includes(line))stops[stop].lines.push(line);
  return changes;
}
