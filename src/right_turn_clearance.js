// 仅替代“同一节点即冲突”的粗筛。跟车、占道、出口和灯态由原控制器逐帧检查。
import {busEnvelope,riderEnvelope} from './bus_conflicts.js';
import {bookedTurnMatches,roadSweep,sweepClass} from './junction_paths.js';
import {slice,touches} from './motion_zones.js';

const padded = new WeakMap();
function expanded(boxes, margin) {
  let result = padded.get(boxes);
  if (result) return result;
  result = boxes.map(b => {
    const dr = margin * (Math.abs(b.sn) + Math.abs(b.cs));
    return {...b,l:b.l+margin,w:b.w+margin,rx:b.rx+dr,rz:b.rz+dr};
  });
  padded.set(boxes,result);
  return result;
}

function movement(T,a,node) {
  if (a?.type === 'bus') {
    if (!a.geo?.lines || a.state!=='drive' || a._yard || a._bodyHeight || a.artic || a._jc || a._roadSeam ||
        a._meetOffset || a._latV || a._yawOff || a.laneOffset!==a.laneStep ||
        !(a.len>0 && a.len<=12.2 && a.wid>0 && a.wid<=2.6)) return null;
    const L=a.geo.lines[T._firstBusLine(a,a.geo)];
    if (L?.node!==node || L.closing || (L.tt!=='right' && L.tt!=='straight')) return null;
    return {from:L.edge,to:L.edgeOut,tt:L.tt,boxes:expanded(busEnvelope(T,a,L).boxes,.56)};
  }
  const d=a?.decision;
  if (!d || d.node!==node || !d.edge || !a.e || a.lc || a.lcCarry ||
      (a.mode!=='lane' && a.mode!=='turn') || (d.tt!=='right' && d.tt!=='straight')) return null;
  if (a.type==='bike' && a.bike && d.tt==='straight' && Number.isFinite(a.slot) && Number.isFinite(a.latExtra)) {
    const boxes=riderEnvelope(T,a);
    // 骑行者可能在非机动车道内横移，保留两端最宽车道的完整横移范围。
    const width=Math.max(a.e.bikeW||0,d.edge.bikeW||0);
    return boxes && {from:a.e.id,to:d.edge.id,tt:d.tt,boxes:expanded(boxes,.26+width)};
  }
  if (a.type!=='car' || a.bike || !sweepClass(a,false) || !T._laneOK(a,d.tt)) return null;
  const p=T._skewPlan(a);
  if (p.node!==node || p.tt!==d.tt || (a.mode==='turn' && !bookedTurnMatches(p,a,a.lane))) return null;
  return {from:p.from,to:p.to,lane:p.outLane,tt:p.tt,boxes:expanded(roadSweep(p),.15)};
}

const pairs = new WeakMap();
export function separateRight(T,a,r,node) {
  if (!r || (r.type!=='bus' && r.decision?.tt!=='straight' && r.decision?.tt!=='right')) return false;
  const n=T.city.nodes[node];
  if (!n || n.grade || n.roundaboutId || n.edges?.length<3) return false;
  const q=movement(T,r,node);
  if (!q) return false;
  const p=movement(T,a,node);
  if (!p || p.tt!=='right' || p.from===q.from) return false;
  // 同一出口需同时确认两辆车的目标车道和完整扫掠，不能只看出口车道数。
  if (p.to===q.to && (!Number.isInteger(p.lane) || !Number.isInteger(q.lane) || p.lane===q.lane)) return false;
  for (const id of [p.from,p.to,q.from,q.to]) {
    const e=T.city.edges[id];
    if (!e || e.gradeSep || e.ramp || e.grade || e.roundaboutRole) return false;
  }
  // 完整曲线无交集才能并行。未驶入的车还要覆盖从当前位置到弯道的直线，
  // 防止斜交时漏掉进口处的车头。不能靠预计速度或超时释放。
  let memo=pairs.get(p.boxes);
  if (!memo) pairs.set(p.boxes,memo=new WeakMap());
  let free=memo.get(q.boxes);
  if (free===undefined) {
    free=!p.boxes.some(b=>q.boxes.some(c=>touches(b,c)));
    memo.set(q.boxes,free);
  }
  if (!free || !Number.isFinite(r.x+r.z+r.h+r.len+r.wid)) return false;
  const first=q.boxes[0], ahead=(first.x-r.x)*Math.sin(r.h)+(first.z-r.z)*Math.cos(r.h);
  const end=ahead>0 ? {x:first.x,z:first.z,h:r.h} : r;
  const body=slice(r,end,r.len,r.wid,0,0,r.type==='bus' ? .8 : .4);
  return !p.boxes.some(b=>touches(b,body));
}

// 即使行人还在路边，也按整条待过横道保护。几何取自轨道优先控制中的横道定义。
export function separateWalk(T,a,node,e) {
  const n=T.city.nodes[node];
  if (!e || T.city.edges[e.id]!==e || !n?.edges.includes(e.id) || n.grade || n.roundaboutId) return false;
  const p=movement(T,a,node);
  if (!p || p.tt!=='right' || e.id===p.from || e.id===p.to) return false;
  const d=(T.city.nodeRadius(n)-3)*(e.a===node?1:-1);
  const x=n.x+d*e.dir.x,z=n.z+d*e.dir.z,h=Math.atan2(-e.dir.z,e.dir.x);
  const center={x,z,h};
  const walk=slice(center,center,T.city.edgeHalfWidth(e)*2+2,5,0,0,.4);
  return !p.boxes.some(box=>touches(box,walk));
}
