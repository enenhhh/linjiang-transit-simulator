// 公交换乘牌只指向确实开放、街面有路可走的同名地铁站入口。
import { getMetroLayout } from '../src/metro/layout.js';
import { TOWER, towerHeading } from '../src/metro/walk.js';
import { platformAccess } from '../src/platform_access.js';
import { WorldQuery } from '../src/explore/world_query.js';
import { entranceIdentity } from '../src/metro/entrance_sign.js';

const memo=new WeakMap(), d=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z), limit=420;
const add=(p,h,n)=>({x:p.x+Math.sin(h)*n,z:p.z+Math.cos(h)*n});
function get(city) {
  let db=memo.get(city);
  if (!db) memo.set(city,db={ result:new Map(), layout:getMetroLayout(city), query:null });
  return db;
}
// 采用角色实际碰撞、路面及斑马线判定。保持在同侧；遇需要过街的候选先走已验证的过街路径。
function clear(q,arr) {
  for(let i=1;i<arr.length;i++){
    const a=arr[i-1], b=arr[i], n=Math.max(1,Math.ceil(d(a,b)/1.3));
    for(let j=0;j<=n;j++){
      const x=a.x+(b.x-a.x)*j/n,z=a.z+(b.z-a.z)*j/n;
      const s=q.surface(x,z);
      if (['rail','void'].includes(s.kind) || s.kind==='road' && !q.crosswalkAt(x,z,0.18,s.y) ||
          q.inWater(x,z,.45) || q.inLandmark(x,z,.42) ||
          q.pushOutLots(x,z,.42,s.y).hit || q.pushOutMetro(x,z,.42).hit) return false;
    }
  }
  return true;
}
export function busEntranceGuide(city, st) {
  if (!Number.isInteger(st.metro) || !st.lines?.length) return null;
  const S=city.metro.stations[st.metro]; if (!S) return null;
  const db=get(city);
  if (db.result.has(st.id)) return db.result.get(st.id);
  const L=db.layout.stationLayout(S.id);
  const target=S.entrances.map((e,i)=>{
    const E=L.entrances[i];
    if(e.closed||E?.closed)return null;
    const h=e.stair?towerHeading(e,S)+Math.PI:e.h;
    return {e,h,mouth:add(e,h,e.stair?-TOWER.a0+1.35:6.7)};
  }).filter(x=>x&&d(st,x.mouth)<=limit).sort((a,b)=>d(st,a.mouth)-d(st,b.mouth));
  if (!target.length) {db.result.set(st.id,null);return null;}
  const q=db.query??=new WorldQuery(city);
  // 从站牌立杆之外的人行道起步，别从靠站公交车道找路。两端出口方向由牌的两面分别算。
  const local=p=>({x:p.x-Math.cos(p.h)*.65,z:p.z+Math.sin(p.h)*.65});
  const origin=local(st);
  const cross=platformAccess(city).crossing(st.id);
  const feet=[{base:origin,pts:[origin]}];
  if(cross){
    const paired=city.stops[cross.to];
    if(paired) {const base=local(paired);feet.push({base,pts:[...cross.points.slice(0,-1),base]});}
  }
  let best=null;
  const record=(t,pts)=>{
    const len=pts.reduce((s,p,i)=>i?s+d(pts[i-1],p):0,0);
    if (len>limit || best&&len>=best.dist) return;
    best={...entranceIdentity(S,t.e,city.metro.lines),sid:S.id,stopId:st.id,label:t.e.label,dist:len,pts};
  };
  for(const t of target){
    if (best && d(origin,t.mouth)>=best.dist) break;
    for(const {base,pts} of feet){
      const h=base===origin?st.h:city.stops[cross.to].h;
      const along=(t.mouth.x-base.x)*Math.sin(h)+(t.mouth.z-base.z)*Math.cos(h);
      const ob=add(t.mouth,t.h,4.5);
      for(const tail of [[base,t.mouth],[base,add(base,h,along),t.mouth],
        [base,add(base,h,along*.72),t.mouth],[base,ob,t.mouth],[base,add(base,h,along),ob,t.mouth]]){
        if(clear(q,tail)) record(t,[...pts.slice(0,-1),...tail]);
      }
    }
  }
  // 围墙、站亭或转角会挡住直线。仅离线烘焙时搜索，逐小段复核实际碰撞。
  if(!best && S.id>=116)for(const {base,pts} of feet){
    const route=walkToEntrance(q,base,target);
    if(route) record(route.exit,[...pts.slice(0,-1),...route.points]);
    if(best)break;
  }
  db.result.set(st.id,best);
  return best;
}

function walkToEntrance(q,start,exits) {
  const step=2.5,grid=new Map(),open=[];
  function push(i,j,g,parent) {
    const key=i*1000+j,old=grid.get(key);
    if(old&&old.g<=g)return;
    const p={x:start.x+step*i,z:start.z+step*j,i,j,g,parent};
    const h=Math.min(...exits.map(t=>d(t.mouth,p)));
    if(h+g>limit||parent&&!clear(q,[parent,p]))return;
    p.score=g+1.35*h;grid.set(key,p);
    let lo=0,hi=open.length;
    while(lo<hi){const m=(lo+hi)>>1;if(open[m].score>p.score)lo=m+1;else hi=m}
    open.splice(lo,0,p);
  }
  push(0,0,0,null);
  for(let count=0;open.length&&count<6500;count++){
    const p=open.pop();
    if(grid.get(p.i*1000+p.j)!==p)continue;
    for(const t of exits)if(d(t.mouth,p)<12 && clear(q,[p,t.mouth])){
      const points=[t.mouth];
      for(let a=p;a;a=a.parent)points.push({x:a.x,z:a.z});
      return {exit:t,points:points.reverse()};
    }
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)if(i||j)push(p.i+i,p.j+j,p.g+step*Math.hypot(i,j),p);
  }
}
