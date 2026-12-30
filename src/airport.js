// 航站楼沿用旧站址与跑道方位。a 沿跑道向东北，+b 向机坪，-b 向城市。
// 把所有落地设施的足迹和可达路径放在同一坐标系，避免把雨棚当作空气墙。
import { displayBusLines } from './bus_line_order.js';
import { towerHeading, TOWER } from './metro/walk.js';
import { railPoint } from './rail_hubs.js';

const dist = (u,v) => Math.hypot(u.x-v.x, u.z-v.z);
export const GATES = [-105,-63,-21,21,63,105];
// The feeder road and its paired BRT platforms share a corridor with the rising
// motorway slips. Reserve the elevated section, not the near-ground gore.
// Reposition the *stop*, not its mesh, before any berths, caches or lots are made.
export function reserveAirportPlatforms(city) {
  const named=city.stops.filter(s=>s.name==='机场' && s.brt);
  if(named.length!==2) return;
  const [a,b]=named,e=city.edges[a.edge];
  if(a.pair!==b.id || b.pair!==a.id || a.edge!==b.edge || e?.name!=='机场路') return;
  const exit=city.interchanges.find(x=>x.id==='airport');
  if(!exit || (e.a!==exit.groundNode && e.b!==exit.groundNode)) return;
  const fromA=e.a===exit.groundNode, usable=city.usableLength(e);
  // 170 m effective offset from the gore puts the 34 m platform, high sign,
  // bus body and headroom all on the high side; keep both ends clear of junctions.
  const fromGore=166;
  if(usable-fromGore<40) return;
  // The published airport express has 20 physical buses in the 2602 roster.
  // Moving a terminal shortens turnback/deadhead time, not the asset register:
  // retain any newly idle car as real depot reserve instead of deleting it
  // or shifting subsequent bus IDs onto other routes, types and liveries.
  const express=city.lines.find(l=>l.name==='机场快线' && named.every(st=>st.lines.includes(l.id)));
  if(express)express.retainedFleet=20;
  for(const st of named) {
    const s=(st.dirSign===1)===fromA?fromGore:usable-fromGore;
    const ds=(s-st.s)*st.dirSign;
    st.s=s; st.x+=ds*e.dir.x; st.z+=ds*e.dir.z; st.airportTransferPlatform=true; st.airportAccessFrom=fromA?e.b:e.a;
  }
}

export function installAirport(city) {
  const A = city.airport;
  if (!A?.runway || !A.terminal) return;
  const origin = A.frame = { ...A.terminal, rot:A.runway.rot };
  const P = (a,b) => railPoint(origin,a,b), c = Math.cos(origin.rot), s = Math.sin(origin.rot);
  const local = p => [(p.x-origin.x)*c - (p.z-origin.z)*s, (p.x-origin.x)*s + (p.z-origin.z)*c];
  [A.ra,A.rb] = local(A.runway);
  const solids = A.solids = [];
  const add = (type,a,b,w,d,h,rot=0) => solids.push({ ...P(a,b), a,b,w,d,h,rot:origin.rot+rot,type });
  add('terminal',0,0,260,70,20);
  add('tower',197,60,9,9,52);
  for (let a=-120;a<=120;a+=20) add('column',a,-46,.84,.84,7.1);
  const fence = [[-130,35],[-270,35],[-270,368],[-680,368],[-680,835],[840,835],[840,368],[270,368],[270,35],[130,35]];
  for (let i=1;i<fence.length;i++) {
    const [a,b]=fence[i-1], da=fence[i][0]-a, db=fence[i][1]-b;
    const len=Math.hypot(da,db), n=Math.ceil(len/42);
    for(let k=0;k<n;k++) add('fence',a+da*(k+.5)/n,b+db*(k+.5)/n,len/n,.22,2.5,Math.atan2(-db,da));
  }
  // 郊区农田与林带由生成器铺满地图，在生成结束后清理，不重排道路、建筑或站号。
  const outside = p => {
    const [a,b] = local(p), r=p.r || Math.hypot(p.w,p.d)/2;
    return !(Math.abs(a)<270+r && b>-94-r && b<368+r || a>-680-r && a<840+r && b>368-r && b<835+r);
  };
  city.farms = city.farms.filter(outside);
  city.forests = city.forests.filter(outside);

  const S = city.metro.stations.find(st => st.name==='机场');
  const ent = S?.entrances.find(e => e.label==='B口' && !e.closed);
  if(!ent) return;
  const anchor = P(-20,-73);
  const stops = city.stops.filter(st => st.name==='机场' && st.lines?.length && (st.airportTransferPlatform || dist(st,anchor)<300));
  const h = A.hub = { ...anchor, id:'airport-terminal', name:'临江机场航站楼', role:'民航航站楼', aliases:['航站楼','临江机场','空港','T1','t1'],
    metro:S.name, sid:S.id, exit:ent.label, lines:S.lines.slice(), distance:Math.round(dist(ent,anchor)), access:[],
    busIds:stops.map(st=>st.id), busLines:displayBusLines([...new Set(stops.flatMap(st=>st.lines))].map(id=>city.lines[id])).map(l=>l.name) };
  city.transferHubs = [...(city.railHubs || []),h];
  const path = (ref,points,stopId=null) => h.access.push({ x:ref.x,z:ref.z,points,stopId,cw:null,
    length:points.slice(1).reduce((v,p,i)=>v+dist(points[i],p),0) });
  // B 口为高架站，先从楼梯外口走到接驳路的人行横道，不穿站亭。
  const heading=towerHeading(ent,S), outsideA=TOWER.a0-1.5;
  const mouth = { x:ent.x+outsideA*Math.sin(heading), z:ent.z+outsideA*Math.cos(heading) };
  path(ent,[mouth,{x:8826.29,z:8099.91},P(-185,-73),anchor]);
  h.walkMetres = Math.round(h.access[0].length);
  // Two geometrically independent stations: the airport plaza connects their
  // B exits. Do not represent this as an in-gate connection or invent a shared PSD.
  const U=city.metro.stations.find(s=>s.name==='机场航站楼' && s.lines.includes(10));
  const b=U?.entrances.find(e=>e.label==='B口' && !e.closed);
  const cc=U?.entrances.find(e=>e.label==='C口' && !e.closed);
  const kioskMouth=e=>({x:e.x+6.5*Math.sin(e.h),z:e.z+6.5*Math.cos(e.h)});
  if (b) {
    const foot=kioskMouth(b);
    city.metro.airportTransfer={ from:{sid:S.id, line:4, label:ent.label, point:mouth}, to:{sid:U.id,line:10,label:b.label,point:foot}, metres:Math.round(dist(foot,mouth)) };
    S.streetTransfer={line:10,label:ent.label,to:'机场航站楼'};
    U.streetTransfer={line:4,label:b.label,to:'机场'};
    b.railName=h.name;
    path(b,[foot,{x:8694,z:8114},mouth,...h.access[0].points.slice(1)]);
  }
  if (cc) {
    cc.railName=h.name;
    const foot=kioskMouth(cc);
    // Join the verified covered terminal approach without crossing the 10-line kiosk itself.
    path(cc,[foot,{x:8794,z:8096},...h.access[0].points.slice(1)]);
  }
  h.metroServices=[{line:4, station:S.id, exit:ent.label},...(b?[{line:10,station:U.id,exit:(cc||b).label}]:[])];
  ent.railName = h.name;
  for (const st of stops) {
    if(!st.airportTransferPlatform) {
      // An alternate map without the reserved terminal pair retains its own legacy access.
      const near=st.dirSign>0?{x:8870.03,z:7878.11}:{x:8876.93,z:7870.94};
      const curb=st.dirSign>0?[{x:near.x+12,z:near.z+11.53},P(-27,-221)]:[{x:near.x+19,z:near.z+18.26}];
      path(st,[{x:st.x,z:st.z},near,...curb,P(-22,-175),anchor],st.id);
      st.railName=h.name;continue;
    }
    // Follow the OUTSIDE of the slip corridor, crossing it only underneath the
    // high bridge. The opposite platform uses the existing upstream zebra;
    // its actual road ID is consumed by the navigation wait/green logic.
    const e=city.edges[st.edge],o=city.nodes[st.airportAccessFrom],f=o.id===e.a?e.dir:{x:-e.dir.x,z:-e.dir.z};
    const T=(t,v)=>({x:o.x+f.x*t-f.z*v,z:o.z+f.z*t+f.x*v});
    const t=(st.x-o.x)*f.x+(st.z-o.z)*f.z, v=-(st.x-o.x)*f.z+(st.z-o.z)*f.x;
    let cw=city.crosswalks.find(c=>c.edge===e.id && c.node===o.id);
    // Outer-flagged suburban surface junctions are skipped by buildCrosswalks.
    // Register the physical public zebra on the approaching feeder, not the
    // ramp. This one record supplies the world, signal lookup and road markings.
    if(!cw){
      const p=T(city.nodeRadius(o)+5,0);
      cw={node:o.id,edge:e.id,...p,h:Math.atan2(f.x,f.z),len:city.edgeHalfWidth(e)*2,width:4,median:e.median||0};
      city.crosswalks.push(cw);
    }
    const tc=cw ? (cw.x-o.x)*f.x+(cw.z-o.z)*f.z : NaN;
    const common=[T(t,-51),T(e.length-11.4,-51),P(-22,-175),anchor];
    let pts,at;
    if(v>0 && cw) {
      pts=[{x:st.x,z:st.z},T(tc,v),T(tc,-v),T(t,-v),...common]; at=1;
    } else pts=[{x:st.x,z:st.z},...common];
    path(st,pts,st.id);
    const link=h.access.at(-1);
    if(at!=null){link.cw=cw;link.crossings=[{node:cw.node,edge:cw.edge,at,cw}];}
    // Only draw the NEW sidewalk outside the highway. Native road rendering
    // already owns the real zebra, curb and original roadside walk.
    if(!A.brtBoardwalk) A.brtBoardwalk=[T(t,-12),...common];
    st.railName=h.name;
  }
  // Surveyed direct outdoor transfer: retain the existing terminal links.
  // Build only against the surveyed pair and the actual open Line 10 C portal.
  const pA=h.access.find(l=>l.stopId===1698), pB=h.access.find(l=>l.stopId===1699);
  if (pA?.crossings?.length===1 && pA.crossings[0].edge===13465 && pA.crossings[0].node===1572 &&
      pA.crossings[0].at===1 && pA.points?.length>=4 && pB?.points?.length>=2 && cc && !cc.closed) {
    const start=pA.points[1], mouth=kioskMouth(cc);
    const source=city.stops[1698], other=city.stops[1699];
    if(source.airportTransferPlatform && other.airportTransferPlatform &&
        dist(start,{x:8738.651457404128,z:7758.8383004467})<.05 &&
        dist(mouth,{x:8796.130943183996,z:8091.246101523856})<.05) {
      const spur=[start,{x:8762.5,z:7880},{x:8795,z:8080},mouth];
      A.brtMetroSpur=spur;
      // The opposite stop reaches the same curb by the existing marked crossing;
      // it is unnecessary to walk all the way into the other platform and back.
      const routes=[
        {stopId:1698,points:[pA.points[0],...spur],crossings:[]},
        {stopId:1699,points:[pA.points[3],pA.points[2],...spur],crossings:[{node:1572,edge:13465,at:1}]},
      ];
      A.brtMetroTransfer={stationId:U.id,entrance:cc.label,portal:{x:cc.x,z:cc.z},
        routes:routes.map(v=>({...v, length:v.points.slice(1).reduce((sum,p,i)=>sum+dist(v.points[i],p),0)}))};
    }
  }
  // The airport road is a suburban ground-level feeder and its ordinary
  // road generator intentionally omits sidewalks. Make the two already
  // verified platform-to-zebra approaches genuine pavement, rather than
  // treating dirt or vehicle pavement as a walk surface. The marked roadway
  // crossing itself remains a roadway with its existing zebra.
  const marked=h.access.find(l=>l.stopId!=null && l.crossings?.length===1 && l.crossings[0].at===1);
  if(marked?.points?.length>=4){
    const a=city.stops[marked.stopId], b=city.stops[a?.pair], edge=city.edges[a?.edge],
      link=marked.crossings[0], cw=city.crosswalks.find(x=>x.node===link.node&&x.edge===link.edge);
    if(a?.airportTransferPlatform && b?.airportTransferPlatform && b.pair===a.id &&
        a.edge===b.edge && edge?.name==='机场路' && cw && !cw.closed && !cw.blocked &&
        link.node===a.airportAccessFrom && link.node===b.airportAccessFrom && link.edge===edge.id &&
        dist(marked.points[0],a)<.05 && dist(marked.points[3],b)<.05) {
      const base=city.nodes[edge.a], side=Math.sign((marked.points[1].z-base.z)*edge.dir.x-
                                                     (marked.points[1].x-base.x)*edge.dir.z);
      const hw=city.edgeHalfWidth(edge), width=hw+(city.sidewalk||6)*.45;
      const x=-edge.dir.z*width*side,z=edge.dir.x*width*side;
      // Extend the waiting pad toward the curb. Its 1.5 m radius cap is
      // tangent to (not painted over) the existing motor-road boundary.
      const ux=-edge.dir.z*(hw+1.5)*side,uz=edge.dir.x*(hw+1.5)*side;
      if(side)A.brtZebraApproaches=[
        [{x:a.x,z:a.z},{x:cw.x+x,z:cw.z+z},{x:cw.x+ux,z:cw.z+uz}],
        [{x:b.x,z:b.z},{x:cw.x-x,z:cw.z-z},{x:cw.x-ux,z:cw.z-uz}],
      ];
    }
  }
  if(A.brtBoardwalk) {
    const routes=[A.brtBoardwalk,...(A.brtMetroSpur?[A.brtMetroSpur]:[]),...(A.brtZebraApproaches||[])], p=routes.flat();
    A.brtPavement={minX:Math.min(...p.map(v=>v.x))-2,maxX:Math.max(...p.map(v=>v.x))+2,
      minZ:Math.min(...p.map(v=>v.z))-2,maxZ:Math.max(...p.map(v=>v.z))+2,
      segments:routes.flatMap(path=>path.slice(1).map((q,i)=>{const u=path[i],dx=q.x-u.x,dz=q.z-u.z;return {x:u.x,z:u.z,dx,dz,len2:dx*dx+dz*dz};}))};
  }
  // Separate public kerb on the terminal side of the feeder. It connects
  // to the existing terminal approach without crossing the BRT lane or gore.
  // The same footprint is used by rendering and on-foot surface queries.
  const curb=city.edges[13680],anchorWalk=A.brtBoardwalk?.at(-2);
  if(curb?.name==='机场地铁接驳路'&&city.canTraverse(curb,-1)&&!curb.busLane&&
     Math.abs(city.usableLength(curb)-336.06)<.5&&anchorWalk&&A.brtPavement){
    const pts=[272,288,304].map(s=>{
      const p=city.laneCenter(curb,-1,curb.lanes-1,s),r=curb.laneWidth/2+(curb.bikeW||0)+1.55;
      return {x:p.x-Math.cos(p.h)*r,z:p.z+Math.sin(p.h)*r};
    });
    const path=[pts[0],pts[2],anchorWalk];
    A.hireKerb={edge:curb.id,dir:-1,lo:275,hi:301,center:pts[1],path};
    const a=A.brtPavement;
    for(const p of pts){a.minX=Math.min(a.minX,p.x-2);a.maxX=Math.max(a.maxX,p.x+2);
      a.minZ=Math.min(a.minZ,p.z-2);a.maxZ=Math.max(a.maxZ,p.z+2);}
    for(let i=1;i<path.length;i++){
      const u=path[i-1],v=path[i],dx=v.x-u.x,dz=v.z-u.z;
      a.segments.push({x:u.x,z:u.z,dx,dz,len2:dx*dx+dz*dz});
    }
  }
  if(A.brtPavement){
    const selected=stops.filter(st=>st.airportTransferPlatform);
    const walks=[...h.access.filter(l=>l.stopId!=null),...(A.brtMetroTransfer?.routes || []),...(A.brtZebraApproaches||[]).map(points=>({points}))].flatMap(l=>l.points.slice(1).map((b,i)=>{
      const a=l.points[i],dx=b.x-a.x,dz=b.z-a.z;return {x:a.x,z:a.z,dx,dz,len2:dx*dx+dz*dz};
    }));
    A.blocksPier=(x,z,pad,y0=0)=>{
      for(const s of selected){
        const dx=x-s.x,dz=z-s.z,fx=Math.sin(s.h),fz=Math.cos(s.h);
        // 34 m platform, ramps, stop-name board, gutter and boarding margin.
        if(y0<4.8 && Math.abs(dx*fx+dz*fz)<=21.2+pad && Math.abs(-dx*fz+dz*fx)<=4.4+pad)return true;
      }
      if(y0<2.4)for(const v of walks){
        const dx=x-v.x,dz=z-v.z,t=Math.max(0,Math.min(1,(dx*v.dx+dz*v.dz)/(v.len2||1)));
        if((dx-v.dx*t)**2+(dz-v.dz*t)**2<=(1.55+pad)**2)return true;
      }
      return false;
    };
  }
  // 雨廊均留出超过 6m 净宽；不越过城市道路。
  A.walkways = [[-187,-73,-22,-73],[-20,-170,-20,-73]];
  for (const [a,b,x,z] of A.walkways) {
    const n=Math.ceil(Math.hypot(x-a,z-b)/17);
    for(let i=0;i<n;i++) for(const side of [-3.4,3.4])
      add('walkPost',a+(x-a)*i/n+(x===a?side:0),b+(z-b)*i/n+(b===z?side:0),.29,.29,4.25);
  }
}
