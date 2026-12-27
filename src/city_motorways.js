// Separated motorway graph, appended AFTER legacy bus construction. No planar snapping.
// Heights are road-surface metres; grade is a topological layer, not slope.
//
// 第五轮重构：
//   · 原绕城高速并入城区后改称「中环高架」(S20)，仍按地面辅路克隆出高架主线；
//   · 新「绕城高速」(G98) 沿外围预留走廊成环，「南北高架」(S3) 贯通西城并连接两环；
//   · 所有匝道改为与主线相切的分/合流线形：出入口匝道贴主线外侧平行下地（先横向分离、后 4.8% 下坡），
//     枢纽匝道为象限内的相切曲线，主线尽端用落地匝道收头；找不到无冲突落点的匝道不建。
import { RING_NAME } from './city_metropolis.js';
export const MOTORWAY_HEIGHT = 10;
export const RING_ROUTE = 'S20';
const legacyRoute = (name) => name === RING_NAME ? RING_ROUTE : name === '机场高速' ? 'S2' : 'G60';
export const MOTORWAY_CORRIDORS = [
  { id: 'S1', name: '站港高架', route: 'S1', cls: 'expressway', joinStart: RING_ROUTE, joinEnd: 'S2', points: [[1420,-6985],[1470,-6400],[1780,-5830],[2600,-5550],[4400,-5500],[6500,-5300],[6900,-4200],[7000,-2800],[7050,-1200],[7150,400],[7250,2100],[7300,3900],[7500,5600],[7900,6600],[8550,7550]] },
  // 外环：西/东/南侧走 EXPANSION_RESERVES 预留走廊，北侧在站北以北 450m 外绕行后接入北岗走廊
  { id: 'G98', name: '绕城高速', route: 'G98', cls: 'highway', speedLimit: 100, ring: true, points: [
    [-10255,-6600],[-10255,-4300],[-10255,-2000],[-10450,-300],[-10550,1800],[-10500,4500],[-10250,7000],[-9000,8900],[-6500,9900],[-3000,10250],[-600,10280],[3600,10280],[7850,10300],
    [9400,10100],[10500,9100],[10780,7300],[10800,5300],[10720,3400],[10700,1200],[10650,-900],[10600,-2750],[10600,-6200],[9900,-8300],[8300,-9700],[6000,-10250],[4480,-10025],[2500,-9395],[700,-8830],[-1000,-9150],[-3500,-9500],[-6000,-9600],[-8300,-9300],[-9900,-8300]] },
  // 南北高架：沿青年路—西郊路上空，南北两端接绕城高速
  { id: 'S3', name: '南北高架', route: 'S3', cls: 'expressway', points: [[-5420,-9300],[-5480,-8600],[-5600,-7700],[-5600,-7000],[-5550,-3800],[-5450,-2260],[-5400,-1110],[-5360,-340],[-5300,20],[-5250,2310],[-5050,4720],[-4950,7200],[-4950,7500],[-4900,8400],[-4850,9760]] },
];
// 出入口（每个方向的上/下匝道独立寻找落地点）
export const MOTORWAY_ACCESS = [
  { id: 'hsr', name: '高铁新城', mw: 'S1', at: [2600,-5550] },
  { id: 'dev', name: '开发区', mw: 'S1', at: [6850,-4400] },
  { id: 'east', name: '东城', mw: 'S1', at: [7050,-1200] },
  { id: 'port', name: '东港', mw: 'S1', at: [7300,3700] },
  { id: 'ring-north', name: '建设路', mw: RING_ROUTE, at: [3300,-6900] },
  { id: 'ring-yudai', name: '玉带', mw: RING_ROUTE, at: [-2000,-7050] },
  { id: 'ring-west', name: '世纪大道', mw: RING_ROUTE, at: [-7720,2300] },
  { id: 'ring-xuefu', name: '学府大道', mw: RING_ROUTE, at: [-7350,-4300] },
  { id: 'ring-south', name: '中轴大道', mw: RING_ROUTE, at: [3000,6950] },
  { id: 'ring-heping', name: '和平路', mw: RING_ROUTE, at: [-3000,7030] },
  { id: 'ring-east2', name: '世纪东路', mw: RING_ROUTE, at: [7720,1300] },
  { id: 'ns-xueyuan', name: '学苑北', mw: 'S3', at: [-5520,-8250] },
  { id: 'ns-xuefu', name: '大学城', mw: 'S3', at: [-5550,-3800] },
  { id: 'ns-xicheng', name: '西城', mw: 'S3', at: [-5420,-1700] },
  { id: 'ns-shiji', name: '西郊', mw: 'S3', at: [-5250,2310] },
  { id: 'ns-nanhu', name: '南湖', mw: 'S3', at: [-5050,4720] },
  { id: 'ns-xinan', name: '西南新区', mw: 'S3', at: [-4910,8200] },
  { id: 'outer-beigang', name: '北岗', mw: 'G98', at: [2750,-9470] },
  { id: 'outer-kechuang', name: '东湖产业园', mw: 'G98', at: [10600,-5530] },
  { id: 'outer-donghu', name: '东湖', mw: 'G98', at: [10600,-3980] },
  { id: 'outer-konggang', name: '空港', mw: 'G98', at: [6600,10290] },
  { id: 'outer-nanjiao', name: '南郊', mw: 'G98', at: [2950,10280] },
  { id: 'outer-nanyuan', name: '南苑', mw: 'G98', at: [200,10280] },
  { id: 'outer-wangjia', name: '王家', mw: 'G98', at: [-10255,-3480] },
  { id: 'outer-kejiao', name: '科教园', mw: 'G98', at: [-10255,-5780] },
];
// 枢纽（两条主线相交 / T 形相接）
export const MOTORWAY_LINKS = [
  { id: 'ring-east', name: '中环东枢纽', a: 'S1', b: RING_ROUTE, at: [7450,5200] },
  { id: 'ring-station', name: '站北枢纽', a: 'S1', b: RING_ROUTE, at: [1420,-6985] },
  // 空港是部分互通：保留东北侧中环入口 → 东南侧机场高速。
  // 4 号线洞口南移后，不能因地铁不再阻挡就自动增设穿过中环东枢纽的匝道。
  { id: 'airport-ring', name: '空港枢纽', a: 'S2', b: RING_ROUTE, at: [6700,6250],
    allowedMovements: [RING_ROUTE + ':NE>S2:SE'] },
  { id: 'river-east', name: '沿江东枢纽', a: 'G60', b: RING_ROUTE, at: [7650,3000] },
  { id: 'river-west', name: '沿江西枢纽', a: 'G60', b: RING_ROUTE, at: [-7600,-1200] },
  { id: 'outer-east', name: '绕城东枢纽', a: 'G98', b: 'G60', at: [10700,3650] },
  { id: 'outer-west', name: '绕城西枢纽', a: 'G98', b: 'G60', at: [-10300,-2060] },
  { id: 'ns-north', name: '学苑枢纽', a: 'S3', b: RING_ROUTE, at: [-5600,-6560] },
  { id: 'ns-south', name: '南湖枢纽', a: 'S3', b: RING_ROUTE, at: [-4950,6700] },
  { id: 'outer-north', name: '绕城北枢纽', a: 'S3', b: 'G98', at: [-5420,-9560] },
  { id: 'outer-south', name: '绕城南枢纽', a: 'S3', b: 'G98', at: [-4850,10050] },
];
// 主线尽端落地
export const MOTORWAY_TERMINALS = [
  { id: 'airport', name: '机场', mw: 'S2', at: [8550,7550], ground: [8730,7740] },
];
const lerp = (a,b,t) => a+(b-a)*t;
const smooth01 = t => { t = Math.max(0, Math.min(1, t)); return t*t*(3-2*t); };
// 第 8 轮：匝道按国内城市快速路取值（CJJ 129/CJJ 193：匝道设计速度 40km/h，纵坡一般值 6%、受限时不超过 7%）
const RAMP_HW = 1.875, RAMP_SLOPE = 0.06, RAMP_SLOPE_MAX = 0.068, RAMP_LDIV_MIN = 55;
// 匝道节点 (x,z) 旁边、从接入点 M 沿主线两跳以内最近的主线边：{f,u,lat}
function mainTie(city, M, x, z, hops=2) {
  const {nodes,edges}=city, seen=new Set(); let best=null;
  // 只认接入点所在的那条主线（枢纽中心两条主线共用节点，两跳内会走到另一条主线上）
  const own=new Set(nodes[M].edges.map(id=>edges[id]).filter(f=>f&&!f.removed&&f.gradeSep&&!f.ramp).map(f=>f.motorway));
  const visit=(n,depth)=>{
    for(const id of nodes[n].edges){
      const f=edges[id]; if(!f||f.removed||!f.gradeSep||f.ramp||seen.has(id)||(own.size===1&&!own.has(f.motorway)))continue; seen.add(id);
      const a=nodes[f.a],b=nodes[f.b],L=Math.hypot(b.x-a.x,b.z-a.z)||1,dx=(b.x-a.x)/L,dz=(b.z-a.z)/L,al=(x-a.x)*dx+(z-a.z)*dz;
      if(al>=-1&&al<=L+1){const sl=-(x-a.x)*dz+(z-a.z)*dx,lat=Math.abs(sl);if(!best||lat<best.lat)best={f,u:Math.max(0,Math.min(1,al/L)),lat,sl,dx,dz};}
      if(depth<hops)visit(f.a===n?f.b:f.a,depth+1);
    }
  };
  visit(M,0); return best;
}

// Catmull-Rom 样条后按弧长重采样（闭合时不重复首点）
function spline(points, closed, step = 150) {
  const P = points.map(([x,z]) => ({x,z})), n = P.length, fine = [];
  const g = i => closed ? P[((i % n) + n) % n] : P[Math.max(0, Math.min(n-1, i))];
  for (let i = 0; i < (closed ? n : n-1); i++) {
    const p0 = g(i-1), p1 = g(i), p2 = g(i+1), p3 = g(i+2), m = Math.max(2, Math.ceil(Math.hypot(p2.x-p1.x, p2.z-p1.z)/15));
    for (let k = 0; k < m; k++) {
      const t = k/m, t2 = t*t, t3 = t2*t, f = (a,b,c,d) => .5*(2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t2+(-a+3*b-3*c+d)*t3);
      fine.push({ x: f(p0.x,p1.x,p2.x,p3.x), z: f(p0.z,p1.z,p2.z,p3.z) });
    }
  }
  fine.push(closed ? { ...fine[0] } : { ...P[n-1] });
  const arc = [0]; for (let i = 1; i < fine.length; i++) arc.push(arc[i-1] + Math.hypot(fine[i].x-fine[i-1].x, fine[i].z-fine[i-1].z));
  const total = arc.at(-1), count = Math.max(2, Math.round(total/step)), out = []; let j = 0;
  for (let k = 0; k <= count; k++) {
    const s = total*k/count; while (j < fine.length-2 && arc[j+1] < s) j++;
    const t = (s-arc[j]) / Math.max(1e-9, arc[j+1]-arc[j]); out.push({ x: lerp(fine[j].x,fine[j+1].x,t), z: lerp(fine[j].z,fine[j+1].z,t) });
  }
  if (closed) out.pop();
  return out;
}

// Conservative bbox broad phase only: retain original segment order for exact
// hit counts and floating-point-identical clearance constraint application.
function segmentBBoxIndex(segments,nodes,cell=200) {
  const buckets=new Map();
  const key=(x,z)=>x+','+z;
  const bounds=(a,b)=>[Math.floor(Math.min(a.x,b.x)/cell),Math.floor(Math.max(a.x,b.x)/cell),Math.floor(Math.min(a.z,b.z)/cell),Math.floor(Math.max(a.z,b.z)/cell)];
  for(let order=0;order<segments.length;order++){
    const e=segments[order],[x0,x1,z0,z1]=bounds(nodes[e.a],nodes[e.b]);
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
      const k=key(x,z);let list=buckets.get(k);if(!list)buckets.set(k,list=[]);list.push(order);
    }
  }
  return (a,b)=>{
    const [x0,x1,z0,z1]=bounds(a,b),found=new Set();
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++)for(const order of buckets.get(key(x,z))||[])found.add(order);
    return [...found].sort((a,b)=>a-b).map(order=>segments[order]);
  };
}

export function appendMotorways(city, classDef) {
  const { nodes, edges } = city;
  const groundCount = nodes.length, groundEdgeCount = edges.length;
  const motorways = [], interchanges = [], roadSigns = [], notes = [];
  const addNode = (x,z,y=10,grade=1) => { const n={id:nodes.length,x,z,y,grade,signal:false,edges:[],outer:true,noSignal:true}; nodes.push(n); return n.id; };
  const addEdge = (a,b,attr={}) => {
    const A=nodes[a], B=nodes[b], dx=B.x-A.x,dz=B.z-A.z,L=Math.hypot(dx,dz);
    if(L<0.1) return null;
    const cls=attr.cls||'expressway',d=classDef[cls];
    const e={id:edges.length,a,b,cls,lanes:d.lanes,laneWidth:d.laneWidth,median:d.median,bikeW:0,busLane:false,speedLimit:d.speedLimit,name:attr.name||'快速路',length:L,length3D:Math.hypot(L,B.y-A.y),dir:{x:dx/L,z:dz/L},y0:A.y,y1:B.y,grade:attr.ramp?1:A.grade,gradeSep:true,elevated:Math.max(A.y,B.y)>0.5,oneway:0,ramp:false,closed:true,busForbidden:true,outer:true,sw:0,style:'modern',rough:false,parking:false,removed:false,kind:'motorway',...attr};
    edges.push(e); A.edges.push(e.id);B.edges.push(e.id);return e;
  };
  // ---- 1. 旧封闭道路（中环/沿江/机场高速）克隆为高架主线，地面保留辅路 ----
  const clone=new Map();
  const oldEdges=edges.slice(0,groundEdgeCount).filter(e=>e.legacyClosedClass);
  for(const e of oldEdges) for(const id of [e.a,e.b]) if(!clone.has(id)){const n=nodes[id];clone.set(id,addNode(n.x,n.z,10+2*Math.sin(n.x/1900)*Math.cos(n.z/1700)));}
  const groups=new Map();
  for(const e of oldEdges){
    const route=legacyRoute(e.legacyName);
    if(!groups.has(e.legacyName))groups.set(e.legacyName,{id:route,route,name:e.legacyName,edgeIds:[],nodeIds:[],closed:e.legacyName===RING_NAME});
    const g=groups.get(e.legacyName),a=nodes[clone.get(e.a)],b=nodes[clone.get(e.b)],count=Math.ceil(e.length/160);let prev=a.id;
    for(let k=1;k<=count;k++){const t=k/count,n=k===count?b.id:addNode(lerp(a.x,b.x,t),lerp(a.z,b.z,t),lerp(a.y,b.y,t));const q=addEdge(prev,n,{cls:e.legacyClosedClass,name:e.legacyName,motorway:route,route});g.edgeIds.push(q.id);g.nodeIds.push(q.a,q.b);prev=n;}
  }
  motorways.push(...[...groups.values()].map(g=>({...g,nodeIds:[...new Set(g.nodeIds)]})));
  const mwNodes=(key)=>{const s=new Set();for(const m of motorways)if(m.route===key||m.id===key)for(const id of m.nodeIds)s.add(id);return [...s];};
  const isMain=(e)=>e.gradeSep&&!e.ramp;
  // ---- 2. 新走廊（样条平滑；joinEnd 的终点并入既有主线尽端） ----
  for(const C of MOTORWAY_CORRIDORS){
    const pts=spline(C.points,!!C.ring,150),ids=[];let endJoin=null,startJoin=null;
    if(C.joinStart){const first=pts[0];let bd=400;for(const id of mwNodes(C.joinStart)){const n=nodes[id],d=Math.hypot(n.x-first.x,n.z-first.z);if(d<bd){bd=d;startJoin=id;}}}
    if(C.joinEnd){const last=pts.at(-1);let bd=400;for(const id of mwNodes(C.joinEnd)){const n=nodes[id],d=Math.hypot(n.x-last.x,n.z-last.z);if(d<bd&&n.edges.filter(q=>isMain(edges[q])).length===1){bd=d;endJoin=id;}}}
    pts.forEach((p,i)=>ids.push(endJoin!==null&&i===pts.length-1?endJoin:startJoin!==null&&i===0?startJoin:addNode(p.x,p.z,10+1.2*Math.sin(p.z/1800))));
    const edgeIds=[],count=C.ring?ids.length:ids.length-1;
    for(let i=0;i<count;i++){const e=addEdge(ids[i],ids[(i+1)%ids.length],{cls:C.cls,name:C.name,motorway:C.id,route:C.route,...(C.speedLimit?{speedLimit:C.speedLimit}:{})});if(e)edgeIds.push(e.id);}
    motorways.push({id:C.id,route:C.route,name:C.name,edgeIds,nodeIds:[...new Set(ids)],closed:!!C.ring});
  }
  const groundSegments=edges.slice(0,groundEdgeCount);
  const groundIndex=segmentBBoxIndex(groundSegments,nodes);
  // 主线先定标高（互跨、跨地面道路），匝道按定好的标高设计纵坡
  enforceClearances(city,groundCount,groundEdgeCount,groundIndex,true);

  // ---- 3. 几何工具 ----
  const E=id=>edges[id];
  const other=(e,n)=>e.a===n?e.b:e.a;
  const mainAt=(n,key)=>nodes[n].edges.map(E).filter(e=>isMain(e)&&e.motorway===key);
  const edgeBetween=(a,b)=>nodes[a].edges.map(E).find(e=>isMain(e)&&other(e,a)===b);
  const straightest=(n,from,list)=>{const A=nodes[from],B=nodes[n],L=Math.hypot(B.x-A.x,B.z-A.z)||1,dx=(B.x-A.x)/L,dz=(B.z-A.z)/L;
    return list.slice().sort((p,q)=>{const P=nodes[other(p,n)],Q=nodes[other(q,n)];return ((Q.x-B.x)*dx+(Q.z-B.z)*dz)/q.length-((P.x-B.x)*dx+(P.z-B.z)*dz)/p.length;})[0];};
  // 从节点 n 经边 e 向外走：[{node,edge(通向中心一侧的边),d}]
  const walk=(n,e,maxDist,d0=0)=>{
    const out=[],seen=new Set();let d=d0,cur=n,edge=e;
    while(edge&&d<maxDist&&!seen.has(edge.id)){
      seen.add(edge.id);const nx=other(edge,cur);d+=edge.length;out.push({node:nx,edge:edge.id,d});
      const next=mainAt(nx,edge.motorway).filter(q=>q.id!==edge.id);
      edge=next.length?straightest(nx,cur,next):null;cur=nx;
    }
    return out;
  };
  const makeChain=(pts)=>{const C=[];let s=0;pts.forEach((p,i)=>{if(i)s+=Math.hypot(p.x-pts[i-1].x,p.z-pts[i-1].z);C.push({id:p.id,x:p.x,z:p.z,y:p.y,s});});return C;};
  const chainAt=(C,s)=>{let i=1;while(i<C.length-1&&C[i].s<s)i++;const a=C[i-1],b=C[i],L=b.s-a.s||1,t=(s-a.s)/L;
    return {x:lerp(a.x,b.x,t),z:lerp(a.z,b.z,t),y:lerp(a.y,b.y,Math.max(0,Math.min(1,t))),dx:(b.x-a.x)/L,dz:(b.z-a.z)/L};};
  // 投影到链：l>0 在行进方向右侧
  const project=(C,x,z)=>{let best=null;
    for(let i=1;i<C.length;i++){const a=C[i-1],b=C[i],L=b.s-a.s;if(L<1e-6)continue;const dx=(b.x-a.x)/L,dz=(b.z-a.z)/L,al=Math.max(0,Math.min(L,(x-a.x)*dx+(z-a.z)*dz)),px=a.x+dx*al,pz=a.z+dz*al,d=Math.hypot(x-px,z-pz);
      if(!best||d<best.d)best={d,s:a.s+al,l:(x-px)*(-dz)+(z-pz)*dx,dx,dz};}
    return best;};
  const usableGround=(n)=>n.id<groundCount&&n.edges.some(id=>{const e=edges[id];return !e.closed&&!e.bridge&&!e.removed&&!e.gradeSep;});
  // 非地下的地铁轨道（高架/地面/出入段线）：匝道不得贴近
  const metroGrid=new Map();
  for(const L of city.metro?.lines||[])for(const p of L.track||[])if((p.y??-20)>-4){const k=Math.floor(p.x/60)+','+Math.floor(p.z/60);if(!metroGrid.has(k))metroGrid.set(k,[]);metroGrid.get(k).push(p);}
  for(const L of city.metro?.lines||[])if(L.depot)for(let a=0;a<12;a++){const p={x:L.depot.x+Math.cos(a*Math.PI/6)*150,z:L.depot.z+Math.sin(a*Math.PI/6)*150,y:0,r:110};const k=Math.floor(p.x/60)+','+Math.floor(p.z/60);if(!metroGrid.has(k))metroGrid.set(k,[]);metroGrid.get(k).push(p);}
  const metroHit=(x,z,y)=>{const gx=Math.floor(x/60),gz=Math.floor(z/60);
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)for(const p of metroGrid.get((gx+i)+','+(gz+j))||[])if(Math.hypot(p.x-x,p.z-z)<(p.r||12)&&Math.abs(y-p.y)<7.5)return true;
    return false;};
  let appIndex=null,appCount=-1;
  const elevatedIndex=()=>{if(appCount!==edges.length){appIndex=segmentBBoxIndex(edges.slice(groundEdgeCount),nodes);appCount=edges.length;}return appIndex;};
  // 匝道折线 pts[{x,z,y}]（首点 = 主线分/合流点）的冲突数；G = 落地节点 id（可为 null）
  const pathHits=(pts,G,ownKey,startNode=-1)=>{
    let hits=0,arc=0;const idx=elevatedIndex();
    for(let i=1;i<pts.length;i++){
      const a=pts[i-1],b=pts[i],L=Math.hypot(b.x-a.x,b.z-a.z),steps=Math.max(1,Math.ceil(L/6));
      const lo={x:Math.min(a.x,b.x)-32,z:Math.min(a.z,b.z)-32},hi={x:Math.max(a.x,b.x)+32,z:Math.max(a.z,b.z)+32};
      if(Math.min(a.y,b.y)<7.3)for(const e of groundIndex(lo,hi)){
        if(e.removed)continue;
        const touch=G!==null&&(e.a===G||e.b===G),c=nodes[e.a],d=nodes[e.b],rx=b.x-a.x,rz=b.z-a.z,sx=d.x-c.x,sz=d.z-c.z,den=rx*sz-rz*sx;
        if(!touch&&Math.abs(den)>1e-8){const t=((c.x-a.x)*sz-(c.z-a.z)*sx)/den,u=((c.x-a.x)*rz-(c.z-a.z)*rx)/den;if(t>=0&&t<=1&&u>=0&&u<=1&&lerp(a.y,b.y,t)<7.3){hits++;continue;}}
        const need=city.edgeHalfWidth(e)+RAMP_HW+1.2;
        for(let k=0;k<=steps;k++){const t=k/steps,y=lerp(a.y,b.y,t);if(y>=6.7||(touch&&y<1.4))continue;const x=lerp(a.x,b.x,t),z=lerp(a.z,b.z,t),u=Math.max(0,Math.min(1,((x-c.x)*sx+(z-c.z)*sz)/(e.length*e.length)));
          if(Math.hypot(x-lerp(c.x,d.x,u),z-lerp(c.z,d.z,u))<need){hits++;break;}}
      }
      for(const f of idx(lo,hi)){
        if(f.a===G||f.b===G||f.a===startNode||f.b===startNode)continue;
        const c=nodes[f.a],d=nodes[f.b],sx=d.x-c.x,sz=d.z-c.z,need=city.edgeHalfWidth(f)+RAMP_HW+1.5;
        for(let k=0;k<=steps;k++){const t=k/steps,y=lerp(a.y,b.y,t),x=lerp(a.x,b.x,t),z=lerp(a.z,b.z,t),u=Math.max(0,Math.min(1,((x-c.x)*sx+(z-c.z)*sz)/(f.length*f.length)));
          if(Math.hypot(x-lerp(c.x,d.x,u),z-lerp(c.z,d.z,u))>=need)continue;
          const dy=Math.abs(y-lerp(c.y,d.y,u));if(dy>=6.6)continue;
          if(dy<1.5&&!f.ramp&&f.motorway===ownKey&&arc+L*t<=110)continue;
          hits++;break;}
      }
      for(let k=0;k<=steps;k+=2){const t=k/steps,y=lerp(a.y,b.y,t),x=lerp(a.x,b.x,t),z=lerp(a.z,b.z,t);
        if(metroHit(x,z,y)||(y<7&&city.inLandmark?.(x,z,8))||(y<2.5&&city.water?.inWater?.(x,z,0))){hits++;break;}}
      arc+=L;
    }
    return hits;
  };
  // 贴主线外侧的分流线形：从链节点 C[i0] 相切分出，先在主线标高横移到 lmin，再按 4.8% 下坡到 G。
  // side=+1 在链行进方向右侧。返回 {i0, pts}（pts 首点为 C[i0]，末点为 G）
  const slipPath=(C,G,side,o)=>{
    const pr=project(C,G.x,G.z);if(!pr)return null;
    const lG=pr.l*side;if(lG<-3||lG>(o.maxLG||260))return null;
    const beside=lG>=o.lmin+1,c=beside?0:45,lEnd=beside?lG:Math.max(o.lmin,(o.hwPar||0)+RAMP_HW+1.3),lmin=beside?o.lmin:lEnd,sEnd=pr.s-c,yEnd=beside?0:0.3;
    let ldesc=Math.max(chainAt(C,sEnd).y/RAMP_SLOPE,Math.abs(lEnd-lmin)/0.35,60);
    ldesc=Math.max(chainAt(C,sEnd-ldesc).y/RAMP_SLOPE,Math.abs(lEnd-lmin)/0.35,60);
    let i0=-1,ldiv=o.ldiv;for(let i=C.length-1;i>=0;i--)if(C[i].s<=sEnd-ldesc-o.ldiv){i0=i;break;}
    if(o.forceStart&&i0>0)i0=0;
    // 主线节点间距 150m：能用更靠近落地点的那个节点就用它（渐变段压到 ≥55m、纵坡 ≤6.8%），匝道不再白白多出一截
    if(!o.forceStart&&i0>=0&&i0+1<C.length){
      const La=sEnd-C[i0+1].s,latNeed=Math.abs(lEnd-lmin)/0.35;
      if(La>RAMP_LDIV_MIN+60){
        const yTop=chainAt(C,C[i0+1].s+RAMP_LDIV_MIN).y,dMin=Math.max(yTop/RAMP_SLOPE_MAX,latNeed,60);
        if(La-RAMP_LDIV_MIN>=dMin){i0++;ldiv=Math.max(RAMP_LDIV_MIN,Math.min(o.ldiv,La-Math.max(yTop/RAMP_SLOPE,latNeed,60)));ldesc=La-ldiv;}
      }
    }
    if(i0<0||(o.forceStart?i0!==0:i0<1)||(o.maxLen&&pr.s-C[i0].s>o.maxLen))return null;
    o={...o,ldiv};
    const s0=C[i0].s,sD=sEnd-ldesc,yD=chainAt(C,sD).y,stations=[];
    const span=(a,b,step)=>{const n=Math.max(1,Math.ceil((b-a)/step-1e-6));for(let k=1;k<=n;k++)stations.push(a+(b-a)*k/n);};
    span(s0,s0+o.ldiv,55);if(sD-(s0+o.ldiv)>8)span(s0+o.ldiv,sD,60);else stations[stations.length-1]=sD;span(sD,sEnd,50);
    const pts=[{x:C[i0].x,z:C[i0].z,y:C[i0].y}];
    for(const s of stations){
      const u=s-s0,l=s<=sD+1e-6?lmin*smooth01(u/Math.max(1,Math.min(o.ldiv,sD-s0))):lerp(lmin,lEnd,smooth01((s-sD)/ldesc)),base=chainAt(C,s);
      pts.push({x:base.x-base.dz*l*side,z:base.z+base.dx*l*side,y:s<=sD+1e-6?base.y:lerp(yD,yEnd,(s-sD)/ldesc)});
    }
    if(beside)pts[pts.length-1]={x:G.x,z:G.z,y:0};else pts.push({x:G.x,z:G.z,y:0});
    return {i0,pts,sG:pr.s};
  };
  let rampSerial=0;
  // 第9轮：匝道平面线形圆顺。原先每 30–55 m 一个折点、单个折角常见 14°（最大 43°），看上去是一段段硬折线。
  // 这里在建节点之前把每个折角换成与两边相切的二次曲线并细分（每个小折角约 5–7°、弦长约 ≥16 m），
  // 首尾两段只让出 30%，保证与主线/地面道路相接处的方向不变。高程按原折线里程线性取值，之后仍由 enforceClearances 统一求解。
  const smoothRampPath=(A,inner,B)=>{
    const ENV=typeof process!=='undefined'&&process.env?process.env:{};if(ENV.NO_SMOOTH)return inner;const CH=+(ENV.RAMP_CHORD||16),MN=+(ENV.RAMP_MIN||8);
    const P=[{x:A.x,z:A.z,y:A.y||0},...inner.map(q=>({x:q.x,z:q.z,y:q.y||0})),{x:B.x,z:B.z,y:B.y||0}],n=P.length;
    if(n<3)return inner;
    const seg=[];for(let i=0;i<n-1;i++){const dx=P[i+1].x-P[i].x,dz=P[i+1].z-P[i].z,L=Math.hypot(dx,dz)||1e-6;seg.push({L,dx:dx/L,dz:dz/L});}
    const yAt=(i,t)=>P[i].y+(P[i+1].y-P[i].y)*Math.max(0,Math.min(1,t));
    const out=[];
    for(let i=1;i<n-1;i++){
      const s1=seg[i-1],s2=seg[i],th=Math.acos(Math.max(-1,Math.min(1,s1.dx*s2.dx+s1.dz*s2.dz)));
      if(th<4*Math.PI/180){out.push(P[i]);continue;}
      const T1=s1.L*(i===1?0.3:0.5),T2=s2.L*(i===n-2?0.3:0.5),T=Math.min(T1,T2);
      const ax=P[i].x-s1.dx*T,az=P[i].z-s1.dz*T,bx=P[i].x+s2.dx*T,bz=P[i].z+s2.dz*T;
      const k=Math.max(2,Math.min(Math.ceil(th/(5*Math.PI/180)),Math.floor(2*T/CH)));   // 弦长约 ≥16 m：再短的话 AI 车在连续折点间跟驰会漏看前车
      for(let j=0;j<=k;j++){
        const t=j/k,u=1-t;
        const x=u*u*ax+2*u*t*P[i].x+t*t*bx,z=u*u*az+2*u*t*P[i].z+t*t*bz;
        const y=t<0.5?yAt(i-1,1-(T*(1-2*t))/s1.L):yAt(i,(T*(2*t-1))/s2.L);
        out.push({x,z,y});
      }
    }
    // 清理：相邻点过近（<7 m）合并；离首尾节点过近的点去掉
    const res=[];let last=P[0];
    for(const q of out){if(Math.hypot(q.x-last.x,q.z-last.z)<MN)continue;res.push(q);last=q;}
    while(res.length&&Math.hypot(res.at(-1).x-P[n-1].x,res.at(-1).z-P[n-1].z)<MN)res.pop();
    return res.length?res:inner;
  };
  const makeRamp=(from,inner0,to,info)=>{
    const inner=smoothRampPath(nodes[from],inner0,nodes[to]);
    const ids=[],clearanceRank=++rampSerial;let prev=from;
    for(let i=0;i<=inner.length;i++){
      const next=i===inner.length?to:addNode(inner[i].x,inner[i].z,inner[i].y,1);
      const e=addEdge(prev,next,{cls:'expressway',lanes:1,laneWidth:3.75,median:0,name:info.name+'匝道',motorway:info.motorway,route:info.route,ramp:true,rampKind:info.rampKind,interchange:info.id,oneway:1,speedLimit:info.speed||40,kind:'ramp',clearanceRank});
      if(e)ids.push(e.id);prev=next;
    }
    return ids;
  };
  const hwParallel=(G,dx,dz)=>{let m=0;for(const id of G.edges){const e=edges[id];if(e.gradeSep||e.removed)continue;if(Math.abs(e.dir.x*dx+e.dir.z*dz)>0.85)m=Math.max(m,city.edgeHalfWidth(e));}return m;};
  // 在候选落地点中找第一条无冲突的匝道：kind 'off' 沿 chain 右侧分出，'on' 为反向链左侧线形的逆行
  const findSlip=(chainNodes,kind,candidates,o,ownKey)=>{
    const C=makeChain(kind==='off'?chainNodes:chainNodes.slice().reverse()),side=kind==='off'?1:-1;
    // 先找“短匝道”落地点（全长 ≤360m、落地点离主线 ≤80m），找不到再逐级放宽
    for(const lim of o.tiers||[null]){
      for(const g of candidates){
        const G=nodes[g],pr=project(C,G.x,G.z);if(!pr)continue;
        const path=slipPath(C,G,side,{...o,...(lim||{}),hwPar:Math.abs(pr.l)<4?hwParallel(G,pr.dx,pr.dz):0});
        if(!path||pathHits(path.pts,g,ownKey,C[path.i0].id))continue;
        return {...path,C,G:g,kind};
      }
    }
    return null;
  };
  const buildSlip=(found,info,approachEdges)=>{
    const {C,i0,pts,G,kind}=found,main=C[i0].id,inner=pts.slice(1,-1);
    const next=i0>0?edgeBetween(C[i0].id,C[i0-1].id):null,list=approachEdges||(next?[next.id]:null);
    if(kind==='off'){const ids=makeRamp(main,inner,G,{...info,rampKind:'off'});if(list)edges[ids[0]].allowedInEdges=list;return {ids,moves:(list||[null]).map(e=>({fromEdge:e,toEdge:null,ramps:ids})),node:main};}
    const ids=makeRamp(G,inner.slice().reverse(),main,{...info,rampKind:'on'});if(list)edges[ids.at(-1)].allowedOutEdges=list;
    return {ids,moves:[{fromEdge:null,toEdge:list?list[0]:null,ramps:ids}],node:main};
  };
  const groundNear=(x,z,r,sx,sz)=>city.nodesNear(x,z,r).map(id=>nodes[id]).filter(usableGround).map(n=>({id:n.id,score:Math.hypot(n.x-sx,n.z-sz)+(n.edges.length>=3?90:0)+(n.signal?90:0)})).sort((p,q)=>p.score-q.score||p.id-q.id).slice(0,260).map(p=>p.id);

  // ---- 4. 出入口 ----
  for(const A of MOTORWAY_ACCESS){
    let M=null,bd=600;for(const id of mwNodes(A.mw)){const n=nodes[id],d=Math.hypot(n.x-A.at[0],n.z-A.at[1]);if(d<bd){bd=d;M=id;}}
    if(M===null){notes.push({id:A.id,note:'no mainline'});continue;}
    const arms=mainAt(M,A.mw);if(!arms.length){notes.push({id:A.id,note:'no mainline edge'});continue;}
    const fwd=walk(M,arms[0],1500),back=arms[1]?walk(M,arms[1],1500):[];
    const chain=[...back.slice().reverse().map(p=>nodes[p.node]),nodes[M],...fwd.map(p=>nodes[p.node])];
    const hw=city.edgeHalfWidth(arms[0]),o={lmin:hw+RAMP_HW+2,ldiv:arms[0].cls==='highway'?80:70,tiers:[{maxLen:360,maxLG:80},{maxLen:480,maxLG:140},null]};
    const cands=groundNear(A.at[0],A.at[1],1000,(A.ground||A.at)[0],(A.ground||A.at)[1]);
    const info={id:A.id,name:A.name,motorway:A.mw,route:arms[0].route},ramps=[],movements=[];let ground=null,diverge=null,merge=null;
    for(const dir of [1,-1]){
      const oriented=dir>0?chain:chain.slice().reverse();
      for(const kind of ['off','on']){
        let found=findSlip(oriented,kind,cands,o,A.mw);
        // 修复轮 3（S04）：1000 m 内找不到落地点的（港口立交的一个出口），把候选地面路口放宽到 1800 m、匝道不限长再找一次
        if(!found){const wide=groundNear(A.at[0],A.at[1],1800,(A.ground||A.at)[0],(A.ground||A.at)[1]);found=findSlip(oriented,kind,wide,{...o,tiers:[{maxLen:480,maxLG:140},{maxLen:760,maxLG:260},null]},A.mw);if(found)notes.push({id:A.id,note:`${kind}-ramp placed by wide search (dir ${dir})`,fixed:true});}
        if(!found){notes.push({id:A.id,note:`no ${kind}-ramp site (dir ${dir})`});continue;}
        const r=buildSlip(found,info);ramps.push(...r.ids);movements.push(...r.moves);ground=ground??found.G;
        if(kind==='off')diverge=diverge??r.node;else merge=merge??r.node;
      }
    }
    if(!ramps.length)continue;
    interchanges.push({id:A.id,exitNumber:String(interchanges.filter(i=>!i.system).length+1),name:A.name,x:nodes[ground].x,z:nodes[ground].z,y:0,groundNode:ground,mainNode:M,mergeNode:merge??M,divergeNode:diverge??M,route:info.route,ramps,movements,complete:movements.length===4,destinations:[A.name]});
  }

  // ---- 5. 主线尽端落地 ----
  for(const T of MOTORWAY_TERMINALS){
    let N=null,bd=300;for(const id of mwNodes(T.mw)){const n=nodes[id],d=Math.hypot(n.x-T.at[0],n.z-T.at[1]);if(d<bd){bd=d;N=id;}}
    if(N===null)continue;
    const mains=nodes[N].edges.map(E).filter(isMain),own=mains.find(e=>e.motorway===T.mw);if(!own)continue;
    const P=nodes[other(own,N)],Q=nodes[N],L=Math.hypot(Q.x-P.x,Q.z-P.z),dx=(Q.x-P.x)/L,dz=(Q.z-P.z)/L;
    // 尽端下方若有地面道路继续向前，匝道沿该路两侧落地；否则沿切线直落
    let guide=[{id:N,x:Q.x,z:Q.z,y:Q.y}],cands=null;
    const g0=city.nodesNear(Q.x,Q.z,60).map(id=>nodes[id]).filter(n=>n.id<groundCount&&Math.hypot(n.x-Q.x,n.z-Q.z)<40)[0];
    if(g0){
      let cur=g0,px=dx,pz=dz,len=0;const ids=[];
      while(len<900){
        const opts=cur.edges.map(E).filter(e=>!e.gradeSep&&!e.closed&&!e.removed&&!e.legacyClosedClass).map(e=>{const B=nodes[other(e,cur.id)],l=Math.hypot(B.x-cur.x,B.z-cur.z);return {e,B,l,dot:((B.x-cur.x)*px+(B.z-cur.z)*pz)/l};}).filter(p=>p.dot>0.6).sort((p,q)=>q.dot-p.dot);
        if(!opts.length)break;const s=opts[0];guide.push({id:s.B.id,x:s.B.x,z:s.B.z,y:Q.y});ids.push(s.B.id);px=(s.B.x-cur.x)/s.l;pz=(s.B.z-cur.z)/s.l;len+=s.l;cur=s.B;
      }
      if(ids.length)cands=ids.filter(id=>usableGround(nodes[id]));
    }
    if(!cands){guide=[{id:N,x:Q.x,z:Q.z,y:Q.y},{id:-1,x:Q.x+dx*1200,z:Q.z+dz*1200,y:Q.y}];cands=groundNear(Q.x+dx*400,Q.z+dz*400,700,(T.ground||T.at)[0],(T.ground||T.at)[1]);}
    const o={lmin:6,ldiv:60,forceStart:true,maxLen:680},info={id:T.id,name:T.name,motorway:T.mw,route:own.route},ramps=[],movements=[];let ground=null;
    const C=makeChain(guide),mainIds=mains.map(e=>e.id);
    for(const [kind,side] of [['off',1],['on',-1]]){
      let found=null;
      for(const g of cands){const G=nodes[g],pr=project(C,G.x,G.z);if(!pr)continue;const path=slipPath(C,G,side,{...o,hwPar:Math.abs(pr.l)<4?hwParallel(G,pr.dx,pr.dz):0});if(!path||pathHits(path.pts,g,T.mw,N))continue;found={...path,C,G:g,kind};break;}
      if(!found){notes.push({id:T.id,note:`no terminal ${kind}-ramp site`});continue;}
      const inner=found.pts.slice(1,-1);
      if(kind==='off'){const ids=makeRamp(N,inner,found.G,{...info,rampKind:'off'});edges[ids[0]].allowedInEdges=mainIds;ramps.push(...ids);for(const m of mainIds)movements.push({fromEdge:m,toEdge:null,ramps:ids});}
      else{const ids=makeRamp(found.G,inner.slice().reverse(),N,{...info,rampKind:'on'});edges[ids.at(-1)].allowedOutEdges=mainIds;ramps.push(...ids);movements.push({fromEdge:null,toEdge:own.id,ramps:ids});}
      ground=ground??found.G;
    }
    if(!ramps.length)continue;
    interchanges.push({id:T.id,exitNumber:String(interchanges.filter(i=>!i.system).length+1),name:T.name,x:nodes[ground].x,z:nodes[ground].z,y:0,groundNode:ground,mainNode:N,mergeNode:N,divergeNode:N,route:own.route,ramps,movements,terminal:true,complete:movements.length>=2,destinations:[T.name]});
  }

  // ---- 6. 枢纽：每个象限一对相切匝道（内侧 a→b，外侧 b→a），夹角过小的象限不建 ----
  const routeName=(key)=>motorways.find(m=>m.route===key||m.id===key)?.name||key;
  const linkRamp=(from,dFrom,to,dTo,info,needA,needB)=>{
    const A=nodes[from],B=nodes[to],chord=Math.hypot(B.x-A.x,B.z-A.z),k=chord*.36;
    const P1={x:A.x+dFrom.x*k,z:A.z+dFrom.z*k},P2={x:B.x-dTo.x*k,z:B.z-dTo.z*k},N=Math.max(24,Math.ceil(chord/5)),fine=[],arc=[0];
    for(let i=0;i<=N;i++){const t=i/N,u=1-t;fine.push({x:A.x*u*u*u+3*P1.x*u*u*t+3*P2.x*u*t*t+B.x*t*t*t,z:A.z*u*u*u+3*P1.z*u*u*t+3*P2.z*u*t*t+B.z*t*t*t});if(i)arc.push(arc[i-1]+Math.hypot(fine[i].x-fine[i-1].x,fine[i].z-fine[i-1].z));}
    // 第 8 轮：两端按“平行式分/合流”在 90m 内横移出主线桥面（原来贝塞尔曲线贴着主线走 200m+，桥面互相穿插）
    const PUSH=90;
    // 横向距离按主线实际折线量（主线每 150m 一个折点，按切线量会在弯道上重新贴回主线桥面）
    const mainLat=(M,d,p)=>{const t=mainTie(city,M,p.x,p.z,3);if(!t)return null;const o=t.dx*d.x+t.dz*d.z>=0?1:-1;return {sl:t.sl*o,nx:-t.dz*o,nz:t.dx*o};};
    const pushEnd=(M,d,need,fromStart)=>{
      const tot=arc[N],sOf=i=>fromStart?arc[i]:tot-arc[i];
      let sg=0;for(let q=1;q<N;q++){const i=fromStart?q:N-q;if(sOf(i)>=Math.min(160,tot*.4)){const m=mainLat(M,d,fine[i]);sg=m?Math.sign(m.sl)||1:0;break;}}
      if(!sg)return;
      for(let i=1;i<N;i++){const sd=sOf(i);if(sd>Math.min(340,tot*.48))continue;const m=mainLat(M,d,fine[i]);if(!m)continue;const def=need*smooth01(sd/PUSH)-sg*m.sl;if(def>0){fine[i].x+=m.nx*sg*def;fine[i].z+=m.nz*sg*def;}}
    };
    if(chord>2*PUSH+60){pushEnd(from,dFrom,needA+.3,true);pushEnd(to,dTo,needB+.3,false);for(let i=1;i<=N;i++)arc[i]=arc[i-1]+Math.hypot(fine[i].x-fine[i-1].x,fine[i].z-fine[i-1].z);}
    const total=arc.at(-1),lat=(p,M,d)=>{const m=mainLat(M,d,p);return m?Math.abs(m.sl):Infinity;};
    let a0=1;while(a0<N-1&&lat(fine[a0],from,dFrom)<needA&&arc[a0]<110)a0++;
    let b0=N-1;while(b0>1&&lat(fine[b0],to,dTo)<needB&&total-arc[b0]<110)b0--;
    const stations=[];
    if(arc[b0]-arc[a0]<30){for(let k2=1;k2<3;k2++)stations.push(total*k2/3);}
    else{const n=Math.max(1,Math.ceil((arc[b0]-arc[a0])/60));for(let k2=0;k2<=n;k2++)stations.push(arc[a0]+(arc[b0]-arc[a0])*k2/n);
      if(arc[a0]>64)stations.unshift(arc[a0]/2);if(total-arc[b0]>64)stations.push(total-(total-arc[b0])/2);}
    let j=0;const inner=stations.map(s=>{while(j<N-1&&arc[j+1]<s)j++;const t=(s-arc[j])/Math.max(1e-9,arc[j+1]-arc[j]);return {x:lerp(fine[j].x,fine[j+1].x,t),z:lerp(fine[j].z,fine[j+1].z,t),y:lerp(A.y,B.y,s/total)};});
    // 第 8 轮：首/末内点还贴着主线桥面，标高取主线的（否则匝道桥面会插进/浮出主线桥面 1~2m）；中间线性过渡
    {const tieY=(M,p,need)=>{const t=mainTie(city,M,p.x,p.z);return t&&t.lat<need+4?lerp(nodes[t.f.a].y,nodes[t.f.b].y,t.u):null;};
      const ia=stations.findIndex(v=>v>=arc[a0]-1e-6),ib=stations.length-1-stations.slice().reverse().findIndex(v=>v<=arc[b0]+1e-6);
      const sa=stations[Math.max(0,ia)],sb=stations[Math.min(stations.length-1,ib)],ya=tieY(from,inner[Math.max(0,ia)],needA)??inner[Math.max(0,ia)].y,yb=tieY(to,inner[Math.min(inner.length-1,ib)],needB)??inner[Math.min(inner.length-1,ib)].y;
      inner.forEach((p,i)=>{const sv=stations[i];p.y=sv<sa-1e-6?(tieY(from,p,needA)??ya):sv>sb+1e-6?(tieY(to,p,needB)??yb):sb-sa<1?(ya+yb)/2:lerp(ya,yb,(sv-sa)/(sb-sa));});}
    const poly=[{x:A.x,z:A.z,y:A.y},...inner,{x:B.x,z:B.z,y:B.y}];
    for(const p of poly)if(metroHit(p.x,p.z,p.y))return null;
    for(let i=1;i<poly.length;i++){const a=poly[i-1],b=poly[i];for(let k2=1;k2<4;k2++)if(metroHit(lerp(a.x,b.x,k2/4),lerp(a.z,b.z,k2/4),lerp(a.y,b.y,k2/4)))return null;}
    return makeRamp(from,inner,to,info);
  };
  for(const K of MOTORWAY_LINKS){
    const near=(key)=>mwNodes(key).filter(id=>Math.hypot(nodes[id].x-K.at[0],nodes[id].z-K.at[1])<800);
    const byAt=(p,q)=>Math.hypot(nodes[p].x-K.at[0],nodes[p].z-K.at[1])-Math.hypot(nodes[q].x-K.at[0],nodes[q].z-K.at[1]);
    const NA=near(K.a),NB=near(K.b),setB=new Set(NB),shared=NA.filter(id=>setB.has(id)).sort(byAt)[0];
    const armsFromNode=(c,key)=>mainAt(c,key).map(e=>[{node:c,d:0,edge:null},...walk(c,e,1500)]);
    const armsFromEdge=(e,P)=>[e.a,e.b].map(n=>{const d0=Math.hypot(nodes[n].x-P.x,nodes[n].z-P.z),next=mainAt(n,e.motorway).filter(q=>q.id!==e.id);return [{node:n,d:d0,edge:e.id},...(next.length?walk(n,straightest(n,other(e,n),next),1500,d0):[])];});
    const edgesOf=(list,key)=>{const s=new Map();for(const id of list)for(const e of mainAt(id,key))s.set(e.id,e);return [...s.values()];};
    let armsA=null,armsB=null,centre=null;
    if(shared!==undefined){armsA=armsFromNode(shared,K.a);armsB=armsFromNode(shared,K.b);centre={x:nodes[shared].x,z:nodes[shared].z,y:nodes[shared].y,node:shared};}
    else{
      let best=null;
      for(const ea of edgesOf(NA,K.a))for(const eb of edgesOf(NB,K.b)){
        const a=nodes[ea.a],b=nodes[ea.b],c=nodes[eb.a],d=nodes[eb.b],rx=b.x-a.x,rz=b.z-a.z,sx=d.x-c.x,sz=d.z-c.z,den=rx*sz-rz*sx;if(Math.abs(den)<1e-8)continue;
        const t=((c.x-a.x)*sz-(c.z-a.z)*sx)/den,u=((c.x-a.x)*rz-(c.z-a.z)*rx)/den;if(t<0||t>1||u<0||u>1)continue;
        const P={x:a.x+rx*t,z:a.z+rz*t,y:lerp(a.y,b.y,t)},dd=Math.hypot(P.x-K.at[0],P.z-K.at[1]);if(!best||dd<best.dd)best={dd,ea,eb,P};
      }
      if(best){armsA=armsFromEdge(best.ea,best.P);armsB=armsFromEdge(best.eb,best.P);centre={...best.P,node:best.ea.a};}
      else{
        // T 形：一条主线在另一条旁边收头
        const endOf=(list,key)=>list.filter(id=>nodes[id].edges.filter(q=>isMain(edges[q])).length===1).sort(byAt)[0];
        const endA=endOf(NA,K.a),endB=endOf(NB,K.b),stemKey=endA!==undefined?K.a:K.b,crossKey=endA!==undefined?K.b:K.a,end=endA!==undefined?endA:endB;
        if(end===undefined){notes.push({id:K.id,note:'no crossing found'});continue;}
        let bestE=null;for(const e of edgesOf(endA!==undefined?NB:NA,crossKey)){const c=nodes[e.a],d=nodes[e.b],u=Math.max(0,Math.min(1,((nodes[end].x-c.x)*(d.x-c.x)+(nodes[end].z-c.z)*(d.z-c.z))/(e.length*e.length))),P={x:lerp(c.x,d.x,u),z:lerp(c.z,d.z,u),y:lerp(c.y,d.y,u)},dd=Math.hypot(P.x-nodes[end].x,P.z-nodes[end].z);if(!bestE||dd<bestE.dd)bestE={dd,e,P};}
        if(!bestE){notes.push({id:K.id,note:'no cross road'});continue;}
        const stem=[[{node:end,d:bestE.dd,edge:null},...walk(end,mainAt(end,stemKey)[0],1500,bestE.dd)]],cross=armsFromEdge(bestE.e,bestE.P);
        armsA=stemKey===K.a?stem:cross;armsB=stemKey===K.a?cross:stem;centre={...bestE.P,node:end};
      }
    }
    const pick=(arm,dmin)=>{for(let k=0;k+1<arm.length;k++)if(arm[k].d>=dmin){const P=nodes[arm[k].node],Q=nodes[arm[k+1].node],L=Math.hypot(Q.x-P.x,Q.z-P.z);return {node:arm[k].node,d:arm[k].d,out:{x:(Q.x-P.x)/L,z:(Q.z-P.z)/L},far:arm[k+1].edge,nearE:arm[k].edge};}return null;};
    const info={id:K.id,name:K.name,motorway:K.a,route:K.a,rampKind:'system',speed:60},ramps=[],movements=[];
    const neg=v=>({x:-v.x,z:-v.z}),needOf=(id)=>city.edgeHalfWidth(edges[id])+RAMP_HW+2;
    let skipped=0;
    // 按道路名和接入臂方位指定局部互通，不依赖匝道创建顺序或烘焙边号。
    const arm=(edge,node)=>edges[edge].motorway+':'+(nodes[node].z<centre.z?'N':'S')+(nodes[node].x<centre.x?'W':'E');
    const add=(from,to,dFrom,dTo,fromEdge,toEdge)=>{
      if(K.allowedMovements){
        const movement=arm(fromEdge,from.node)+'>'+arm(toEdge,to.node);
        if(!K.allowedMovements.includes(movement)){
          skipped++;notes.push({id:K.id,note:'partial interchange: '+movement});return;
        }
      }
      const ids=linkRamp(from.node,dFrom,to.node,dTo,info,needOf(from.far),needOf(to.far));
      if(!ids){skipped++;notes.push({id:K.id,note:'ramp skipped (metro)'});return;}
      edges[ids[0]].allowedInEdges=[fromEdge];edges[ids.at(-1)].allowedOutEdges=[toEdge];
      ramps.push(...ids);movements.push({fromEdge,toEdge,ramps:ids});
    };
    const pairs=[];
    for(const armA of armsA)for(const armB of armsB){const a=pick(armA,290),b=pick(armB,290);if(!a||!b)continue;pairs.push({armA,armB,angle:Math.acos(Math.max(-1,Math.min(1,a.out.x*b.out.x+a.out.z*b.out.z)))*180/Math.PI});}
    const shallow=armsA.length>1&&armsB.length>1&&pairs.some(p=>p.angle<55);
    for(const {armA,armB,angle} of pairs){
      if(angle<55){
        // 小夹角：两主线同向渐分，过交点后在夹缝里换线（外行 a→b），回程在更远处并回（内行 b→a）
        const sep=Math.max(290,24/Math.sin(angle*Math.PI/360)),a1=pick(armA,sep),b1=a1&&pick(armB,a1.d+250),a2=b1&&pick(armA,b1.d+140),b2=a2&&pick(armB,a2.d+250);
        if(a1&&b1&&a1.nearE!=null)add(a1,b1,a1.out,b1.out,a1.nearE,b1.far);
        if(a2&&b2&&a2.nearE!=null)add(b2,a2,neg(b2.out),neg(a2.out),b2.far,a2.nearE);
        continue;
      }
      if(angle>150||(shallow&&angle>125))continue;
      const a1=pick(armA,290),b1=pick(armB,290),a2=pick(armA,450),b2=pick(armB,450);
      add(a1,b1,neg(a1.out),b1.out,a1.far,b1.far);
      if(!a2||!b2||a2.node===a1.node||b2.node===b1.node)continue;
      add(b2,a2,neg(b2.out),a2.out,b2.far,a2.far);
    }
    if(!ramps.length){notes.push({id:K.id,note:'no ramps'});continue;}
    interchanges.push({id:K.id,name:K.name,exitNumber:'枢纽',x:centre.x,z:centre.z,y:centre.y,mainNode:centre.node,mergeNode:centre.node,divergeNode:centre.node,route:K.a,targetRoute:K.b,ramps,movements,complete:skipped===0,skipped,system:true,destinations:[routeName(K.b),routeName(K.a)]});
  }
  enforceClearances(city,groundCount,groundEdgeCount,groundIndex);
  roadSigns.push(...buildMotorwaySigns(city,interchanges));
  Object.assign(city,{motorways,interchanges,roadSigns,motorwayNotes:notes,motorwayGroundNodeCount:groundCount,motorwayGroundEdgeCount:groundEdgeCount});
  return {motorways,interchanges,roadSigns};
}

const clamp01 = t => Math.max(0,Math.min(1,t));
const endNode = (e,dir) => dir>0?e.b:e.a;
const directionAt = (e,node) => e.a===node?1:-1;

// Follow only a unique, legal, same-route continuation backwards. A turn onto a
// different road, a branch, a dead end or a cycle cannot supply advance distance.
export function buildMotorwaySigns(city,interchanges) {
  const {nodes,edges}=city,signs=[];
  const make=(I,M,kind,e,dirSign,t,extra={})=>({id:`${M.id}-${kind}${extra.distance??''}`,edge:e.id,edgeId:e.id,
    dirSign,direction:dirSign,t,kind,route:e.route,routeCode:e.route,interchange:I.id,movementId:M.id,
    speedLimit:e.speedLimit,destinations:[],color:'green',...extra});
  // 入口牌上的“方向”：沿主线往下游走，取前两个出口/枢纽的名字
  const atNode=new Map();for(const I of interchanges)for(const n of [I.divergeNode,I.mainNode,I.mergeNode])if(n!=null&&!atNode.has(n))atNode.set(n,I.name.replace(/枢纽$/,''));
  const towardNames=(e,dir,skip)=>{
    const out=[],seen=new Set([e.id]);let len=0;
    for(let k=0;k<80&&e&&len<9000&&out.length<2;k++){
      const n=endNode(e,dir),nm=atNode.get(n);len+=e.length;
      if(nm&&nm!==skip.replace(/枢纽$/,'')&&!out.includes(nm))out.push(nm);
      const next=nodes[n].edges.map(id=>edges[id]).filter(q=>q&&!q.removed&&q.gradeSep&&!q.ramp&&q.motorway===e.motorway&&!seen.has(q.id)&&city.canTraverse(q,directionAt(q,n)));
      if(!next.length)break;
      const best=next.sort((a,b)=>(b.dir.x*directionAt(b,n)*e.dir.x*dir+b.dir.z*directionAt(b,n)*e.dir.z*dir)-(a.dir.x*directionAt(a,n)*e.dir.x*dir+a.dir.z*directionAt(a,n)*e.dir.z*dir))[0];
      dir=directionAt(best,n);e=best;seen.add(e.id);
    }
    return out;
  };
  for(const I of interchanges)for(const [index,M] of (I.movements||[]).entries()){
    M.id=`${I.id}-${index+1}`;
    const first=edges[M.ramps[0]],last=edges[M.ramps.at(-1)],approach=edges[M.fromEdge],depart=edges[M.toEdge];
    if(!first||!last)continue;
    const firstDir=M.directions?.[0]||first.oneway||1,lastDir=M.directions?.at(-1)||last.oneway||1;
    const entry=endNode(first,-firstDir),merge=endNode(last,lastDir);
    const approachDir=approach?-directionAt(approach,entry):null,departDir=depart?directionAt(depart,merge):null;
    if(approach&&(!nodes[entry].edges.includes(approach.id)||!city.canTraverse(approach,approachDir)||!city.canTurn(entry,approach,first)))continue;
    if(depart&&(!nodes[merge].edges.includes(depart.id)||!city.canTraverse(depart,departDir)||!city.canTurn(merge,last,depart)))continue;
    Object.assign(M,{entryNode:entry,mergeNode:merge,fromDir:approachDir,toDir:departDir,fromRoute:approach?.route??null,targetRoute:depart?.route??null});
    const mark=(dir,fraction)=>dir>0?fraction:1-fraction;
    signs.push(make(I,M,'speed',first,firstDir,mark(firstDir,.3)));
    if(depart)signs.push(make(I,M,'merge',last,lastDir,mark(lastDir,.8)));
    if(!approach){
      // 第 8 轮：地面入口。国标做法：匝道口上方绿底“××高架 入口 + 方向”，地面各进口道提前用蓝底套绿底的入口预告
      if(!depart)continue;
      const mwName=depart.name||first.name.replace(/匝道$/,''),towards=towardNames(depart,departDir,I.name);
      signs.push(make(I,M,'gate',first,firstDir,mark(firstDir,Math.min(.45,16/first.length)),{name:mwName,towards,arrow:'straight',targetRoute:depart.route,
        destinations:[{name:mwName,arrow:'straight'}]}));
      const rank={arterial:0,secondary:1,branch:2};
      const apps=nodes[entry].edges.map(id=>edges[id]).filter(q=>q&&!q.removed&&!q.gradeSep&&!q.closed&&q.length>=45&&city.canTraverse(q,q.b===entry?1:-1))
        .sort((a,b)=>(rank[a.cls]??3)-(rank[b.cls]??3)||b.length-a.length||a.id-b.id).slice(0,3);
      for(const q of apps){
        const qd=q.b===entry?1:-1,ax=q.dir.x*qd,az=q.dir.z*qd,bx=first.dir.x*firstDir,bz=first.dir.z*firstDir,ang=Math.atan2(ax*bz-az*bx,ax*bx+az*bz);
        if(Math.abs(ang)>2.5)continue;
        const arrow=Math.abs(ang)<.45?'straight':ang>0?'right':'left',setback=Math.min(q.length*.55,75);
        signs.push(make(I,M,'entrance',q,qd,qd>0?1-setback/q.length:setback/q.length,{id:`${M.id}-entrance-${q.id}`,color:'blue',name:mwName,towards,arrow,
          targetRoute:depart.route,targetNode:entry,destinations:[{name:mwName,arrow}]}));
      }
      continue;
    }
    const destination=I.system?depart?.name||I.name:I.name;
    const turn=(approach.dir.x*first.dir.z-approach.dir.z*first.dir.x)*approachDir*firstDir;
    const arrow=Math.abs(turn)<.03?'straight':turn>0?'right':'left';
    for(const distance of [1000,500,Math.min(30,Math.floor(approach.length/2))]){
      let e=approach,dir=approachDir,remaining=distance;const seen=new Set([e.id]),backtrack=[];
      while(remaining>e.length){
        remaining-=e.length;backtrack.unshift({edge:e.id,dirSign:dir});
        const before=endNode(e,-dir);
        const prev=nodes[before].edges.map(id=>edges[id]).filter(p=>p.id!==e.id&&p.closed&&!p.ramp&&p.motorway===e.motorway&&
          city.canTraverse(p,-directionAt(p,before))&&city.canTurn(before,p,e));
        if(prev.length!==1||seen.has(prev[0].id)){e=null;break;}
        e=prev[0];seen.add(e.id);dir=-directionAt(e,before);
      }
      if(!e)continue;
      const advance=distance===500||distance===1000;
      signs.push(make(I,M,advance?'advance':'exit',e,dir,mark(dir,1-remaining/e.length),{distance,distanceM:distance,
        approachEdge:approach.id,approachDirection:approachDir,divergeNode:entry,targetNode:entry,exitNumber:I.exitNumber,
        targetRoute:M.targetRoute,name:I.name,arrow,destinations:[{name:destination,distanceM:distance,arrow}],
        mainline:[{edge:e.id,dirSign:dir},...backtrack]}));
    }
  }
  return signs;
}

// Resolve projected crossings in the independent appended graph. Heights propagate with
// a 6% Lipschitz bound, so clearance is geometry, not a renderer-only illusion.
function enforceClearances(city, groundCount, firstEdge, groundIndex, prelim=false) {
  const {nodes,edges}=city, roads=edges.slice(firstEdge), crossings=[];
  const roadIndex=segmentBBoxIndex(roads,nodes);
  for(const e of roads)for(const f of roadIndex(nodes[e.a],nodes[e.b])){
    if(f.id<=e.id||e.a===f.a||e.a===f.b||e.b===f.a||e.b===f.b)continue;
    const a=nodes[e.a],b=nodes[e.b],c=nodes[f.a],d=nodes[f.b];
    if(Math.max(a.x,b.x)<Math.min(c.x,d.x)||Math.max(c.x,d.x)<Math.min(a.x,b.x)||Math.max(a.z,b.z)<Math.min(c.z,d.z)||Math.max(c.z,d.z)<Math.min(a.z,b.z))continue;
    const rx=b.x-a.x,rz=b.z-a.z,sx=d.x-c.x,sz=d.z-c.z,den=rx*sz-rz*sx;
    if(Math.abs(den)<1e-8)continue;
    const t=((c.x-a.x)*sz-(c.z-a.z)*sx)/den,u=((c.x-a.x)*rz-(c.z-a.z)*rx)/den;
    if(t<.001||t>.999||u<.001||u>.999)continue;
    const ey=lerp(a.y,b.y,t),fy=lerp(c.y,d.y,u);
    // Mainline over ramp; between ramps a stable path rank avoids cyclic height orders.
    const rank=e=>e.ramp?100+(e.clearanceRank||0):10000+e.id;
    const upper=rank(e)>rank(f)?e:f,lower=upper===e?f:e;
    crossings.push({upper,lower,t:upper===e?t:u,u:upper===e?u:t});
  }
  const groundCrossings=[];
  for(const e of roads)for(const f of groundIndex(nodes[e.a],nodes[e.b])){
    if(e.a===f.a||e.a===f.b||e.b===f.a||e.b===f.b)continue;
    const a=nodes[e.a],b=nodes[e.b],c=nodes[f.a],d=nodes[f.b];
    if(Math.max(a.x,b.x)<Math.min(c.x,d.x)||Math.max(c.x,d.x)<Math.min(a.x,b.x)||Math.max(a.z,b.z)<Math.min(c.z,d.z)||Math.max(c.z,d.z)<Math.min(a.z,b.z))continue;
    const rx=b.x-a.x,rz=b.z-a.z,sx=d.x-c.x,sz=d.z-c.z,den=rx*sz-rz*sx;if(Math.abs(den)<1e-8)continue;
    const t=((c.x-a.x)*sz-(c.z-a.z)*sx)/den,u=((c.x-a.x)*rz-(c.z-a.z)*rx)/den;
    if(t>.001&&t<.999&&u>.001&&u<.999)groundCrossings.push({e,t});
  }
  // 渐变段绑定：匝道上离接入点 ≤135m、平面上还贴着主线桥面、设计标高本来就等于主线的节点，标高永远跟主线走
  const ties=[],tieChains=[];
  if(!prelim){
    const chains=new Map();for(const e of roads)if(e.ramp&&!e.removed){if(!chains.has(e.clearanceRank))chains.set(e.clearanceRank,[]);chains.get(e.clearanceRank).push(e);}
    const isMainNode=(n)=>nodes[n].edges.some(id=>{const f=edges[id];return f&&!f.removed&&f.gradeSep&&!f.ramp;});
    for(const es of chains.values()){
      const bs=new Set(es.map(e=>e.b));let cur=es.find(e=>!bs.has(e.a));const chain=[];
      while(cur&&chain.length<=es.length){chain.push(cur);cur=es.find(e=>e.a===chain[chain.length-1].b);}
      if(!chain.length)continue;
      const walkTie=(M,list)=>{let arc=0,k=0;for(const [n,len] of list){arc+=len;if(arc>135||n<groundCount)break;const P=nodes[n],t=mainTie(city,M,P.x,P.z);
        if(!t||t.lat>city.edgeHalfWidth(t.f)+RAMP_HW+3||Math.abs(P.y-lerp(nodes[t.f.a].y,nodes[t.f.b].y,t.u))>0.9)break;ties.push({n,f:t.f,u:t.u});k++;}
        if(k)tieChains.push({list,k});};
      const head=chain[0].a,tail=chain[chain.length-1].b;
      if(isMainNode(head))walkTie(head,chain.slice(0,-1).map(e=>[e.b,e.length]));
      if(isMainNode(tail))walkTie(tail,chain.slice(1).reverse().map(e=>[e.a,e.length]));
    }
  }
  // 同一次高架净空求解要迭代至多 1200 轮。只在每次求解前生成约束系数和固定点，
  // 不在每一轮、每个交点反复分配临时数组和 Set。原迭代次序、浮点数运算及阈值不变。
  const solve = (extraFixed = null, passes = 1200) => {
    const fixed = new Uint8Array(nodes.length);
    fixed.fill(1, 0, groundCount);
    if (extraFixed) for (const id of extraFixed) fixed[id] = 1;
    const y = Float64Array.from(nodes, n => n.y);
    const constraints = [];
    const add = terms => {
      const norm = terms.reduce((s, [id, w]) => s + (fixed[id] ? 0 : w*w), 0);
      if (norm) constraints.push({ terms, norm });
    };
    for (const {upper:e,lower:f,t,u} of crossings) add([[e.a,1-t],[e.b,t],[f.a,-(1-u)],[f.b,-u]]);
    for (const {e,t} of groundCrossings) add([[e.a,1-t],[e.b,t]]);
    const slopes = roads.map(e => ({
      a:e.a, b:e.b, limit:e.length*(e.ramp?RAMP_SLOPE_MAX:.051), count:2-fixed[e.a]-fixed[e.b],
    }));
    for (let pass=0; pass<passes; pass++) {
      for (const {terms, norm} of constraints) {
        let value = 0;
        for (let i=0; i<terms.length; i++) value += y[terms[i][0]] * terms[i][1];
        const need = 6.8-value;
        if (need>0) for (let i=0; i<terms.length; i++) {
          const id = terms[i][0];
          if (!fixed[id]) y[id] += need * terms[i][1] / norm;
        }
      }
      for (const {a,b,limit,count} of slopes) {
        const delta = y[a]-y[b];
        if (Math.abs(delta)>limit && count) {
          const adjust = (Math.abs(delta)-limit)*Math.sign(delta);
          if (!fixed[a]) y[a] -= adjust/count;
          if (!fixed[b]) y[b] += adjust/count;
        }
      }
      for (let id=groundCount; id<y.length; id++) y[id]=Math.max(0,Math.min(45,y[id]));
    }
    for (let id=groundCount; id<y.length; id++) nodes[id].y = y[id];
  };
  solve();
  if(prelim){for(const e of roads){e.y0=nodes[e.a].y;e.y1=nodes[e.b].y;e.length3D=Math.hypot(e.length,e.y1-e.y0);}return;}
  const bandIndex=segmentBBoxIndex(edges,nodes),bandCrossings=[];
  // 分/合流鼻端：两条路面标高接近、且沿路网（不计方向）250m 内相连，视为同一块路面
  const nearFork=(e,t,f,u)=>{
    const start=[[e.a,t*e.length],[e.b,(1-t)*e.length]],goal=new Map([[f.a,u*f.length],[f.b,(1-u)*f.length]]),seen=new Map(),q=start.map(([n,d])=>({n,d}));
    for(let k=0;k<q.length;k++){const p=q[k];if(p.d>250||p.d>=(seen.get(p.n)??Infinity))continue;seen.set(p.n,p.d);
      if(goal.has(p.n)&&p.d+goal.get(p.n)<=250)return true;
      for(const id of nodes[p.n].edges){const x=edges[id];if(x.id===e.id||x.id===f.id||x.removed)continue;q.push({n:x.a===p.n?x.b:x.a,d:p.d+x.length});}}
    return false;
  };
  const mergeArea=(e,t,f,u)=>{
    if(!(e.ramp||f.ramp))return false;
    const dy=Math.abs(lerp(nodes[e.a].y,nodes[e.b].y,t)-lerp(nodes[f.a].y,nodes[f.b].y,u));
    if(dy<1.6&&nearFork(e,t,f,u))return true;
    if(dy>1)return false;
    const directed=(src,st,dst,dt)=>{
      for(const sd of [-1,1])for(const dd of [-1,1]){
        if(!city.canTraverse(src,sd)||!city.canTraverse(dst,dd)||sd*dd*(src.dir.x*dst.dir.x+src.dir.z*dst.dir.z)<.7)continue;
        const start=sd>0?src.b:src.a,end=dd>0?dst.a:dst.b,budget=120-(sd>0?1-st:st)*src.length-(dd>0?dt:1-dt)*dst.length;
        if(budget<0)continue;
        const q=[{node:start,last:src.id,d:0}],seen=new Map();
        for(let k=0;k<q.length;k++){const p=q[k],key=p.node+':'+p.last;if(p.d>budget||p.d>=(seen.get(key)??Infinity))continue;seen.set(key,p.d);
          if(p.node===end&&city.canTurn(end,p.last,dst))return true;
          for(const next of city.outgoing(p.node)){if(next.id===src.id||next.id===dst.id||!city.canTurn(p.node,p.last,next))continue;q.push({node:next.a===p.node?next.b:next.a,last:next.id,d:p.d+next.length});}
        }
      }return false;
    };
    return directed(e,t,f,u)||directed(f,u,e,t);
  };
  city.isRoadMergeArea=(e,t,f,u)=>mergeArea(typeof e==='number'?edges[e]:e,t,typeof f==='number'?edges[f]:f,u);
  city.isMergeEnvelope=(e,f,x,z)=>{e=typeof e==='number'?edges[e]:e;f=typeof f==='number'?edges[f]:f;const t=(q)=>{const a=nodes[q.a];return Math.max(0,Math.min(1,((x-a.x)*q.dir.x+(z-a.z)*q.dir.z)/q.length));};return mergeArea(e,t(e),f,t(f));};
  for(const e of edges){const a=nodes[e.a],b=nodes[e.b],pad=city.edgeHalfWidth(e)+24;
    for(const f of bandIndex({x:Math.min(a.x,b.x)-pad,z:Math.min(a.z,b.z)-pad},{x:Math.max(a.x,b.x)+pad,z:Math.max(a.z,b.z)+pad})){
      if(f.id<=e.id||(!e.gradeSep&&!f.gradeSep)||e.a===f.a||e.a===f.b||e.b===f.a||e.b===f.b)continue;
      const c=nodes[f.a],d=nodes[f.b],need=city.edgeHalfWidth(e)+city.edgeHalfWidth(f)+.5;
      for(let along=city.nodeRadius(e.a);along<=e.length-city.nodeRadius(e.b);along+=4){
        const x=a.x+e.dir.x*along,z=a.z+e.dir.z*along,t=along/e.length,u=Math.max(0,Math.min(1,((x-c.x)*(d.x-c.x)+(z-c.z)*(d.z-c.z))/(f.length*f.length)));
        if(Math.hypot(x-lerp(c.x,d.x,u),z-lerp(c.z,d.z,u))>=need||mergeArea(e,t,f,u))continue;
        const ey=lerp(a.y,b.y,t),fy=lerp(c.y,d.y,u);if(Math.abs(ey-fy)>=6.2)continue;const upper=!e.gradeSep?f:!f.gradeSep?e:ey>=fy?e:f,lower=upper===e?f:e;
        bandCrossings.push({upper,lower,t:upper===e?t:u,u:upper===e?u:t});
      }
    }
  }
  crossings.push(...bandCrossings);
  solve();
  let unresolved=0;
  // 求解完成后再把渐变段节点贴回主线标高（只动匝道自己，不参与迭代，避免把主线顶高），随后把多出来的高差按 ≤6.8% 顺到后面的节点
  {
    for(const t of ties)nodes[t.n].y=lerp(nodes[t.f.a].y,nodes[t.f.b].y,t.u);
    for(const {list,k} of tieChains){
      for(let i=k;i<list.length;i++){
        const prev=nodes[list[i-1][0]],cur=nodes[list[i][0]],lim=list[i][1]*RAMP_SLOPE_MAX,d=cur.y-prev.y;
        if(cur.id<groundCount||Math.abs(d)<=lim)break;
        if(i===list.length-1)break;   // 另一端也是主线/地面：不动
        cur.y=prev.y+Math.sign(d)*lim;
      }
    }
    // 第二阶段：主线和已绑定的渐变段节点不动，只让匝道其余节点重新满足净空/纵坡
    const hold=new Set(ties.map(t=>t.n));
    for(const e of roads)if(!e.ramp){hold.add(e.a);hold.add(e.b);}
    solve(hold,600);
    // 第9轮：净空与纵坡互相矛盾的个别交叉处（两条枢纽匝道刚离开同一块桥面就要上下错开），交替投影会留下 11% 的短陡坡。
    // 最后只做纵坡松弛（上限 8%）：宁可净空略小于 6.8 m，也不要桥面上出现台阶一样的折坡。
    for(let pass=0;pass<300;pass++){let moved=false;
      for(const e of roads){if(!e.ramp)continue;const a=nodes[e.a],b=nodes[e.b],limit=e.length*.08,delta=a.y-b.y;
        if(Math.abs(delta)<=limit+1e-4)continue;
        const fa=hold.has(a.id)||a.id<groundCount,fb=hold.has(b.id)||b.id<groundCount,count=Number(!fa)+Number(!fb);if(!count)continue;
        const adjust=(Math.abs(delta)-limit)*Math.sign(delta);if(!fa)a.y-=adjust/count;if(!fb)b.y+=adjust/count;moved=true;}
      if(!moved)break;}
  }
  for(const e of roads){e.y0=nodes[e.a].y;e.y1=nodes[e.b].y;e.length3D=Math.hypot(e.length,e.y1-e.y0);}
  // 高差 <0.8m 的是已绑定的分/合流渐变段（同一块桥面），不算净空冲突
  for(const c of crossings){const g=Math.abs(lerp(c.upper.y0,c.upper.y1,c.t)-lerp(c.lower.y0,c.lower.y1,c.u));if(g<6&&g>=.8)unresolved++;}
  city.roadClearanceAudit={ties:ties.length,crossings:crossings.length,unresolved,minGap:Math.min(...crossings.map(c=>Math.abs(lerp(c.upper.y0,c.upper.y1,c.t)-lerp(c.lower.y0,c.lower.y1,c.u)))),conflicts:crossings.map(c=>({a:c.upper.id,b:c.lower.id,gap:Math.abs(lerp(c.upper.y0,c.upper.y1,c.t)-lerp(c.lower.y0,c.lower.y1,c.u))})).filter(c=>c.gap<6&&c.gap>=.8),maxHeight:Math.max(...roads.map(e=>Math.max(e.y0,e.y1))),maxSlope:Math.max(...roads.map(e=>Math.abs(e.y1-e.y0)/e.length))};
}
