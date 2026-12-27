import { checkPlan } from './startup_checks.js';
import { TERMINAL_SITES } from './bus_terminal_sites.js';
// Physical garage locations and bus parking/egress coordinates. No renderer or clock dependency.
// A depot is a fleet/maintenance base, not the passenger stop called 公交总站.
const AREAS = [
  ['rail-north', '站前公交场站', 920, -4800],
  ['university', '学府公交场站', -6400, -4800],
  ['west', '西城公交场站', -6900, -1210],
  ['central', '城中公交场站', 0, -950],
  ['east', '东城公交场站', 7000, -1510],
  ['industry', '科创公交场站', 6600, -5600],
  ['southwest', '南湖公交场站', -5900, 4100],
  ['south', '南苑公交场站', 0, 7200],
  ['expo', '新区公交场站', 3300, 4200],
  ['port', '空港公交场站', 7600, 6200],
];
// Parking satellites are not new companies: each has a local access, apron and shift
// room, but remains part of an existing dispatch base / nearby terminal cluster.
const SATELLITES = [
  ['rail-night','站北夜间停车场','rail-north',1440,-6750],
  ['rail-jade','玉带停车场','rail-north',-3270,-8070],
  ['uni-north','学苑北停车场','university',-7700,-6440],
  ['uni-west','大学城西停车场','university',-8820,-4770],
  ['west-ridge','西岭停车场','west',-10850,-2940],
  ['central-riverside','滨江停车场','central',-2350,1450],
  ['east-lake','东湖停车场','east',8740,-3650],
  ['industry-north','科创北停车场','industry',7400,-6740],
  ['southwest-logistics','物流园停车场','southwest',-8520,6450],
  ['southwest-li','李庄停车场','southwest',-8500,3550],
  ['southwest-outer','西南新城停车场','southwest',-5200,7760],
  ['southwest-market','南湖西停车场','southwest',-7180,4830],
  ['south-garden','南苑新村停车场','south',900,9350],
  ['expo-south','南郊新城停车场','expo',4930,7910],
  ['expo-east','会展南停车场','expo',5050,2530],
  ['port-air','空港南停车场','port',8830,8640],
  ['port-east','东港东停车场','port',9810,4600],
];
const COLS = 14, ROWS = 5, PITCH = 4.4, ROW_PITCH = 30;
const WIDTH = 91, DEPTH = 166, CENTER_X = -10, CENTER_Z = -51, CELL = 180;
const depotCache = new WeakMap();
export const DEPOT_BAY_WIDTH = PITCH;
export const DEPOT_PARKING_LENGTH = 19.2;
export const DEPOT_SPINE_X = 32;

/** x positive is left of a vehicle heading in the local +z direction. */
export function depotPoint(site, x, z, y = 0) {
  const c = Math.cos(site.h), s = Math.sin(site.h);
  return { x: site.x + x*c + z*s, z: site.z - x*s + z*c, y: (site.y || 0) + y };
}
export function depotLocal(site, pt) {
  const dx = pt.x - site.x, dz = pt.z - site.z;
  return { x: dx*Math.cos(site.h) - dz*Math.sin(site.h), z: dx*Math.sin(site.h) + dz*Math.cos(site.h) };
}
const cap = (x,a,b) => Math.max(a,Math.min(b,x));
const boxKey = (x,z) => x * 100003 + z;

function connectedRoad(e, city) {
  return e && !e.removed && !e.closed && !e.ramp && !e.bridge && !e.gradeSep
    && !e.roundaboutRole && !e.oneway && e.cls !== 'branch' && e.length > 72
    && Math.abs(e.grade || 0) <= .014
    && Math.max(Math.abs(city.edgeHeight(e,0)), Math.abs(city.edgeHeight(e,1))) < .5;
}
function readRoads(city) {
  const grid = new Map(), main = [], {edges,nodes} = city;
  for (const e of edges) {
    if (e.removed) continue;
    const a = nodes[e.a], b = nodes[e.b], pad = city.edgeHalfWidth(e) + (e.sw || 0) + 3.5;
    for (let gx=Math.floor((Math.min(a.x,b.x)-pad)/CELL);gx<=Math.floor((Math.max(a.x,b.x)+pad)/CELL);gx++)
      for (let gz=Math.floor((Math.min(a.z,b.z)-pad)/CELL);gz<=Math.floor((Math.max(a.z,b.z)+pad)/CELL);gz++) {
        const key=boxKey(gx,gz); let row=grid.get(key); if(!row) grid.set(key,row=[]);
        row.push({e,a,b,pad});
      }
    if (connectedRoad(e,city)) main.push(e);
  }
  return {grid,main};
}
function hitSegment(a,b,w,d) {
  let lo=0, hi=1;
  for (const [u,v,r] of [[a.x,b.x,w],[a.z,b.z,d]]) {
    const dv=v-u;
    if (Math.abs(dv)<1e-6) { if(Math.abs(u)>r)return false; continue; }
    const t0=(-r-u)/dv,t1=(r-u)/dv;
    lo=Math.max(lo,Math.min(t0,t1)); hi=Math.min(hi,Math.max(t0,t1));
    if(lo>hi)return false;
  }
  return true;
}
function driveOut(city, e, s, dir, sideZ, width) {
  const road = city.laneCenter(e,dir,e.lanes-1,s);
  const leftX = Math.cos(road.h), leftZ = -Math.sin(road.h);
  // A bus entering the road turns into the adjacent travel direction, never across the median.
  const fromLane = city.edgeHalfWidth(e) + (e.sw || 0) + 2.8 - (e.median/2+(e.lanes-.5)*e.laneWidth);
  return {
    x: road.x - leftX*(width/2+fromLane) - Math.sin(road.h)*sideZ,
    y: road.y, z: road.z - leftZ*(width/2+fromLane) - Math.cos(road.h)*sideZ, h: road.h,
    gate: {...road, edge:e.id, dirSign:dir, s, lane:e.lanes-1, name:e.name},
  };
}
export function depotFootprint(site) {
  return { l:site.l??-site.w/2, r:site.w/2, a:-site.d/2, b:site.b??site.d/2 };
}
export function depotSurfaceDistance(site,x,z) {
  const q=depotFootprint(site), broad=Math.max(-q.l,q.r)+Math.max(-q.a,q.b), dx=x-site.x,dz=z-site.z;
  if(Math.abs(dx)>broad+600 || Math.abs(dz)>broad+600)return Math.hypot(dx,dz)-broad;
  const p=depotLocal(site,{x,z});
  return Math.hypot(Math.max(0,q.l-p.x,p.x-q.r),Math.max(0,q.a-p.z,p.z-q.b));
}
function nearCircle(site, x, z, radius) {
  const q=depotFootprint(site), r=Math.max(-q.l,q.r)+Math.max(-q.a,q.b)+radius;
  return Math.abs(x-site.x)<r && Math.abs(z-site.z)<r && depotSurfaceDistance(site,x,z) < radius;
}
function yardOverlap(a,b,pad=0) {
  if (Math.abs(a.x-b.x)>760 || Math.abs(a.z-b.z)>760) return false;
  const qb=depotFootprint(b),qa=depotFootprint(a);
  const A=depotPoint(a,(qa.l+qa.r)/2,(qa.a+qa.b)/2),B=depotPoint(b,(qb.l+qb.r)/2,(qb.a+qb.b)/2);
  const Aw=(qa.r-qa.l)/2+pad,Ad=(qa.b-qa.a)/2+pad,Bw=(qb.r-qb.l)/2,Bd=(qb.b-qb.a)/2;
  const theta=a.h-b.h, c=Math.abs(Math.cos(theta)), s=Math.abs(Math.sin(theta));
  const inA=depotLocal({...A,h:a.h},B),inB=depotLocal({...B,h:b.h},A);
  return Math.abs(inA.x)<Aw+Bw*c+Bd*s && Math.abs(inA.z)<Ad+Bw*s+Bd*c
    && Math.abs(inB.x)<Bw+Aw*c+Ad*s && Math.abs(inB.z)<Bd+Aw*s+Ad*c;
}
function isFree(city, grid, yards, site) {
  const range=depotFootprint(site);
  const r=Math.hypot(Math.max(-range.l,range.r),Math.max(-range.a,range.b));
  const cx=(range.l+range.r)/2,cz=(range.a+range.b)/2;
  if (yards.some(q => Math.abs(site.x-q.x)<760 && Math.abs(site.z-q.z)<760 &&
    (Math.hypot(site.x-q.x,site.z-q.z)<(site.parentId?500:750) || yardOverlap(q,site,18)))) return false;
  const W=range.r-range.l,D=range.b-range.a;
  const seen=new Set();
  for(let gx=Math.floor((site.x-r)/CELL);gx<=Math.floor((site.x+r)/CELL);gx++)
    for(let gz=Math.floor((site.z-r)/CELL);gz<=Math.floor((site.z+r)/CELL);gz++)
      for(const {e,a,b,pad} of grid.get(boxKey(gx,gz)) || []) {
        if (seen.has(e.id)) continue; seen.add(e.id);
        const p=depotLocal(site,a),q=depotLocal(site,b);
        if(e.id===site.gate.edge)continue;
        p.x-=cx;p.z-=cz;q.x-=cx;q.z-=cz;
        if(hitSegment(p,q,W/2+pad,D/2+pad))return false;
      }
  if (city.parks?.some(p=>nearCircle(site,p.x,p.z,p.r+16))) return false;
  if (city.metro?.reserves?.some(p=>nearCircle(site,p.x,p.z,p.r+9))) return false;
  if (city.landmarks?.some(p=>p.res && nearCircle(site,p.x,p.z,Math.max(26,Math.min(180,Math.hypot(...p.res.map(([a,b])=>Math.max(Math.abs(a),Math.abs(b))))))))) return false;
  const nx=Math.ceil(W/25),nz=Math.ceil(D/25);
  for(let ix=0;ix<=nx;ix++)for(let iz=0;iz<=nz;iz++){
    const p=depotPoint(site,range.l+ix*W/nx,range.a+iz*D/nz);
    if(p.x<city.bounds.minX+26 || p.x>city.bounds.maxX-26 || p.z<city.bounds.minZ+26 || p.z>city.bounds.maxZ-26
      || city.water?.inWater(p.x,p.z,18))return false;
  }
  const gapWidth=12;
  for(const stop of city.stops || []) {
    if(stop.edge!==site.gate.edge || stop.dirSign!==site.gate.dirSign)continue;
    if(Math.abs(stop.s-site.gate.s) < gapWidth+20)return false;
  }
  return true;
}
function detail(site) {
  const {w,d,gateZ,h}=site;
  const gateAim = depotLocal(site,site.gate);
  const approachZ = gateZ - 6, returnZ = gateZ + 9, roomZ = -d/2+11;
  const room = {...depotPoint(site,DEPOT_SPINE_X-13,roomZ),h,name:'司机休息室'};
  const entry = {...depotPoint(site,w/2-1.2,approachZ),h:h+Math.PI/2};
  const ingress = {...depotPoint(site,w/2-1.2,returnZ),h:h-Math.PI/2};
  const localBox=(x,z,w,d,hgt)=>({...depotPoint(site,x,z),w,d,h:hgt,rot:h});
  const shed={x:-24,z:-73.8,w:37,d:14,h:5.8,mouth:-5.5};
  const solids=[localBox(19,roomZ-5.1,16,.4,3.6),localBox(11.2,roomZ,.4,10.4,3.6),
    localBox(19,roomZ+5.1,16,.4,3.6),localBox(26.8,roomZ-3.7,.45,3.1,3.6),localBox(26.8,roomZ+3.7,.45,3.1,3.6),
    localBox(shed.x,shed.z-shed.d/2,shed.w,.28,shed.h),
    localBox(shed.x,shed.z+shed.d/2,shed.w,.28,shed.h),
    localBox(shed.x-shed.w/2,shed.z,.28,shed.d,shed.h),
    localBox(shed.mouth,shed.z-5.1,.28,3.8,shed.h),localBox(shed.mouth,shed.z+5.1,.28,3.8,shed.h),
    localBox(w/2-1.85,approachZ-7,4,4,3.2)];
  const box=depotFootprint(site), low=box.a,high=box.b,gl=approachZ-5.9,gh=returnZ+6.0;
  const lx=(box.l+box.r)/2,lz=(low+high)/2;
  solids.push(localBox(box.l+1,lz,.42,high-low-2,2.3),
    localBox(lx,low+1,box.r-box.l-2,.42,2.3),localBox(lx,high-1,box.r-box.l-2,.42,2.3),
    localBox(w/2-1,(low+gl)/2,.42,gl-low,2.3),localBox(w/2-1,(gh+high)/2,.42,high-gh,2.3));
  const bays=[], available=[];
  // Keep the first 70 physical slots where they were. Annex slots append; they never replace identities.
  for(let row=0;row<ROWS;row++)for(let col=0;col<COLS;col++)available.push([row,col]);
  for(let row=0;row<ROWS+(site.extraRows||0);row++)for(let col=-(site.extraCols||0);col<COLS;col++)
    if(row>=ROWS||col<0)available.push([row,col]);
  for(const [row,col] of available) {
    const x=CENTER_X+(col-(COLS-1)/2)*PITCH,z=CENTER_Z+row*ROW_PITCH;
    const y=0.055, aisle=z+15.3, index=bays.length;
    const departSign=Math.sign(approachZ-aisle), departCorner=Math.min(4.5,Math.abs(approachZ-aisle)/2);
    const leaveSpine=departCorner<.8 ? [] : [
      depotPoint(site,DEPOT_SPINE_X,aisle+departSign*departCorner,y),
      depotPoint(site,DEPOT_SPINE_X,approachZ-departSign*departCorner,y),
    ];
    bays.push({ ...depotPoint(site,x,z,y), h, index, row, col, localX:x, localZ:z,
      walkTo:depotPoint(site,x-1.75,z+4.15,y),
      walkVia:[depotPoint(site,28.5,roomZ,y),depotPoint(site,28.5,aisle+2,y),depotPoint(site,x-1.75,aisle+2,y)],
      exit:[
        depotPoint(site,x,z+7,y), depotPoint(site,x+2.5,aisle-3,y), depotPoint(site,x+6,aisle,y),
        depotPoint(site,DEPOT_SPINE_X-4,aisle,y), ...leaveSpine,
        depotPoint(site,DEPOT_SPINE_X+4,approachZ,y), entry,
        depotPoint(site,gateAim.x-3.6,gateAim.z-5.7,0.025), depotPoint(site,gateAim.x-.7,gateAim.z-2.7,.01), site.gate,
      ],
      ingress:[
        site.gate, depotPoint(site,gateAim.x-.7,gateAim.z+2.7,.01),
        depotPoint(site,gateAim.x-4,gateAim.z+6.3,.025), ingress,
        depotPoint(site,DEPOT_SPINE_X+4,returnZ,y),
        depotPoint(site,DEPOT_SPINE_X,returnZ+Math.sign(aisle-returnZ)*Math.min(4,Math.abs(aisle-returnZ)/2),y),
        depotPoint(site,DEPOT_SPINE_X,aisle-Math.sign(aisle-returnZ)*Math.min(4,Math.abs(aisle-returnZ)/2),y),
        depotPoint(site,DEPOT_SPINE_X-4,aisle,y),depotPoint(site,x+5.8,aisle,y),
        {...depotPoint(site,x+2.2,aisle+1.3,y),h:h-.65},
        {...depotPoint(site,x,aisle+3,y),h},
        {...depotPoint(site,x,z+8.9,y),h,reverse:true},
        {...depotPoint(site,x,z,y),h,reverse:true},
      ],
    });
  }
  const sy=.059, sh=h+Math.PI/2, sx=shed.x-4, sz=shed.z;
  const indoor=[depotPoint(site,shed.mouth-2,sz,sy),depotPoint(site,-2,sz+.3,sy),depotPoint(site,4,-69.5,sy),
    depotPoint(site,8.5,-64.1,sy),depotPoint(site,23,-63.9,sy),depotPoint(site,DEPOT_SPINE_X-3,-63.9,sy)];
  // One dispatch lane goes into the opaque indoor storage. Outdoor bays remain permanent, never swap parked models.
  const storage = {...depotPoint(site,sx,sz,sy), h:sh,index:-1,
    walkTo:depotPoint(site,sx+4.15,sz+1.75,sy),
    walkVia:[depotPoint(site,28.3,roomZ,sy),depotPoint(site,29,-63.9,sy),depotPoint(site,8,-63.9,sy),depotPoint(site,-5,sz+2.6,sy)],
    exit:[...indoor,depotPoint(site,DEPOT_SPINE_X,-60,sy),depotPoint(site,DEPOT_SPINE_X,approachZ-5,sy),
      depotPoint(site,DEPOT_SPINE_X+4,approachZ,sy),entry,
      depotPoint(site,gateAim.x-3.6,gateAim.z-5.7,.025),depotPoint(site,gateAim.x-.7,gateAim.z-2.7,.01),site.gate],
    ingress:[site.gate,depotPoint(site,gateAim.x-.7,gateAim.z+2.7,.01),depotPoint(site,gateAim.x-4,gateAim.z+6.3,.025),ingress,
      depotPoint(site,DEPOT_SPINE_X+4,returnZ,sy),depotPoint(site,DEPOT_SPINE_X,returnZ-4,sy),depotPoint(site,DEPOT_SPINE_X,-60,sy),
      ...[...indoor].reverse(), {...depotPoint(site,sx,sz,sy),h:h-Math.PI/2}],
  };
  // Probe/ride sessions require their own marked space, even on a day
  // when every registered bus is home. Choose the shortest legal ingress.
  let guestBayIndex=-1, short=Infinity;
  for (const b of bays) {
    let length=0;
    for(let i=1;i<b.ingress.length;i++) length+=Math.hypot(b.ingress[i].x-b.ingress[i-1].x,b.ingress[i].z-b.ingress[i-1].z);
    if (length<short) { guestBayIndex=b.index; short=length; }
  }
  // The passenger island occupies the broad strip between the exit and
  // returning lane, accessed directly from the public-side walkway.
  // Do not open satellite parking lots or the rear parking rows to riders.
  const bx=w/2-5.4, bz=approachZ, bH=h+Math.PI/2;
  const boarding=!site.parentId && gateAim.x>w/2+4 && gh-bz>17
    ? {...depotPoint(site,bx,bz,.055), h:bH, localX:bx, localZ:bz,
       wait:{...depotPoint(site,bx+3,bz+4.5,.055),h:bH-Math.PI/2},
       entry:{...depotPoint(site,w/2+.9,bz+5.2,.055),h:h-Math.PI/2}} : null;
  return {...site,room,entry,ingress,bays,guestBayIndex,storage,shed,solids,boarding,roomZ,approachZ,returnZ,gateLow:gl,gateHigh:gh};
}

/** Returns the established city garages in stable ID order, with legal lane attachment. */
export function getBusDepots(city, plan) {
  if (!city || !city.edges?.length || !city.laneCenter) return [];
  if (depotCache.has(city)) return depotCache.get(city);
  const {grid,main}=readRoads(city), yards=[];
  const shapes=(wide)=>wide
    ? [[13,6],[15,5],[12,5],[10,6],[11,5],[12,4],[10,4],[8,4],[9,3],[6,4],[8,3],[6,3],[4,3],[5,2],[4,2],[3,2],[0,2],[3,1],[0,0]]
    : [[5,2],[4,2],[6,1],[3,2],[0,3],[4,1],[3,1],[0,2],[3,0],[0,1],[0,0]];
  const size=(p,[extraCols,extraRows])=>({...p,extraCols,extraRows,l:-WIDTH/2-extraCols*PITCH,b:DEPTH/2+extraRows*ROW_PITCH});
  function find([id,name,ax,az,parentId], lookForBig) {
    if (plan) {
      const row = plan[yards.length];
      checkPlan(row?.[0] === id, '场站次序');
      const [, edge, road, dir, s, gateZ, extraCols, extraRows, score] = row;
      const e = city.edges[edge];
      checkPlan(connectedRoad(e, city) && e.name === road && city.canTraverse(e, dir) &&
        s >= 22 - 1e-7 && s <= city.usableLength(e) - 22 + 1e-7, '场站道路');
      const pose = driveOut(city, e, s, dir, gateZ, WIDTH);
      const site = size({id, name, parentId, ...pose, w: WIDTH, d: DEPTH, gateZ, score}, [extraCols, extraRows]);
      checkPlan(isFree(city, grid, yards, site), '场站地块');
      return site;
    }
    let chosen, fallback;
    const variants=shapes(lookForBig);
    const maxR=lookForBig?[1500,2300,3800]:[1600,2500,3500,5400];
    for(const radius of maxR) {
      const opts=[];
      for(const e of main) {
        if (!lookForBig && !(e.sw>0)) continue;
        const a=city.nodes[e.a], b=city.nodes[e.b];
        if(Math.min(a.x,b.x)>ax+radius || Math.max(a.x,b.x)<ax-radius || Math.min(a.z,b.z)>az+radius || Math.max(a.z,b.z)<az-radius)continue;
        const u=city.usableLength(e); if(u<45)continue;
        const proj=cap((ax-a.x)*e.dir.x+(az-a.z)*e.dir.z-city.nodeRadius(e.a),22,u-22);
        for(const dir of [1,-1]) {
          if(!city.canTraverse(e,dir))continue;
          for(const slide of [0,-27,27,-54,54]) {
            const s0=cap(proj+slide,22,u-22);
            const s=dir>0?s0:u-s0;
            for(const gateZ of [0,-39,38]) {
              const pose=driveOut(city,e,s,dir,gateZ,WIDTH);
              const score=Math.hypot(pose.x-ax,pose.z-az)+(e.cls==='arterial'?70:0)+Math.abs(gateZ)*.8+Math.abs(slide)*.1;
              if(score<radius)opts.push({id,name,parentId,...pose,w:WIDTH,d:DEPTH,gateZ,score});
            }
          }
        }
      }
      opts.sort((a,b)=>a.score-b.score || a.gate.edge-b.gate.edge || a.gate.dirSign-b.gate.dirSign);
      if (!lookForBig) {
        const fixed=opts.find(p=>isFree(city,grid,yards,p));
        if(fixed){chosen=variants.map(s=>size(fixed,s)).find(p=>isFree(city,grid,yards,p));break;}
      } else {
        // Search larger rural/industrial blocks before settling for compact satellite yards.
        // Check the shape first and look at only distinct frontage/offset combinations.
        const nodes=opts.slice(0,1700);
        for(const dims of variants) {
          let p;
          for (const v of nodes) {
            const candidate = size(v, dims);
            if (isFree(city, grid, yards, candidate)) { p = candidate; break; }
          }
          if(!p)continue;
          if((COLS+dims[0])*(ROWS+dims[1])>=154){chosen=p;break;}
          if(!fallback || (COLS+p.extraCols)*(ROWS+p.extraRows)>(COLS+fallback.extraCols)*(ROWS+fallback.extraRows))fallback=p;
          break;
        }
        if(chosen)break;
      }
    }
    return chosen??fallback;
  }
  for(const q of AREAS) {
    const chosen=find(q,false); if(chosen)yards.push(detail(chosen));
  }
  for(const [id,name,parent,ax,az] of SATELLITES) {
    const chosen=find([id,name,ax,az,parent],true); if(chosen)yards.push(detail(chosen));
  }
  if (plan) checkPlan(yards.length === plan.length, '场站数量');
  depotCache.set(city,yards);
  return yards;
}

/** Reserve the whole footprint incl. turnout for building generation. */
export function depotReservesAt(depots,x,z,pad=0) {
  for(const q of depots)if (nearCircle(q,x,z,Math.max(1,pad+3)))return true;
  return false;
}

/** Clear street fixtures at the paved entrance and merge area, without touching road geometry. */
export function depotDrivewayAt(depots,x,z,pad=0) {
  for(const q of depots) {
    if(Math.abs(q.gate.x-x)>47+pad || Math.abs(q.gate.z-z)>47+pad)continue;
    const p=depotLocal(q,{x,z}), g=depotLocal(q,q.gate);
    if(p.x>=q.w/2-3-pad && p.x<=g.x+1 && p.z>=q.approachZ-5-pad && p.z<=q.returnZ+5+pad)return true;
  }
  return false;
}

/** Last steps through a chosen vehicle's actual front door and onto its cabin floor. */
export function depotDriverBoardingPath(bay,type) {
  if(!bay || !type) return bay?.walkTo ? [bay.walkTo] : [];
  const half=(type.width??2.55)/2, L=(type.length??12);
  const f=type.doorAt?.[0] ?? L/2-.95;
  const pos=(x,z,y)=>depotPoint(bay,x,z,y);
  if (bay.index===-1) return [bay.walkTo, pos(-half-.18,f,.13),pos(-half+.23,f,.34),pos(.32,Math.min(f,L/2-1.35),.36)];
  return [pos(-half-.49,f,0),pos(-half-.16,f,.12),pos(-half+.24,f,.35),
    pos(-.34,f-.16,.36),pos(.32,L/2-1.34,.36)];
}


// 选址时已排除水体、已有场站、道路、轨道站、地标和封闭院落。在既有街区生成
// 完成后才置换停车场占地，避免改一块地就打乱全城建筑的随机序列。
export function installTerminalSites(city) {
  const yards = city.busDepots;
  if (city.seed!==20261029 || !yards?.length) return;
  const {grid}=readRoads(city), added=[];
  const overlap=(lot,site)=>yardOverlap({...lot,h:lot.rot||0},site,3);
  const fixed=[...city.compounds,...city.plazas,...(city.airport?.solids||[])];
  for (const [id,name,parentId,edge,road,dir,s,gateZ,extraCols,extraRows] of TERMINAL_SITES) {
    const e=city.edges[edge];
    if (!connectedRoad(e,city) || e.name!==road || !city.canTraverse(e,dir) || 
        city.usableLength(e)-s<22 || s<22 || yards.some(d=>d.id===id) || !yards.some(d=>d.id===parentId)) continue;
    const site={id,name,parentId,...driveOut(city,e,s,dir,gateZ,WIDTH),w:WIDTH,d:DEPTH,gateZ,extraCols,extraRows,
      l:-WIDTH/2-extraCols*PITCH,b:DEPTH/2+extraRows*ROW_PITCH,terminalParking:true};
    if (!isFree(city,grid,yards,site) || fixed.some(lot=>overlap(lot,site))) continue;
    const yard=detail(site);
    yards.push(yard); added.push(yard);
  }
  const keep=lot=>!added.some(d=>Math.abs(lot.x-d.x)<380 && Math.abs(lot.z-d.z)<380 && overlap(lot,d));
  city.buildingLots=city.buildingLots.filter(keep);
  city.farms=city.farms.filter(keep);
  city.forests=city.forests.filter(f=>!added.some(d=>nearCircle(d,f.x,f.z,f.r+4)));
}
