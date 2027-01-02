import { roadSearch } from './road_search.js';

// Road simulation policy. Times are physical simulation seconds, distances are metres.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
export function changeSignal(a,signal,scale,d,now) {
  const dc=a.decision;
  const remaining=signal.remain/Math.max(.5,scale||1);
  if(!dc)return false;
  if(signal.color!==dc.seenPhase||signal.remain>(dc.seenRemain??Infinity)+.1){
    // Undefined is the unresolved choice, not a red/yellow permission.
    dc.runRed=dc.yellowGo=undefined;
  }
  dc.seenPhase=signal.color;dc.seenRemain=signal.remain;
  if(signal.color!=='yellow')return false;
  const v=Math.max(.1,a.v),need=v*v/(2*Math.max(.1,d-.35));
  const canStop=need<3.5*(a._adhesion||1), enter=d/v;
  // Reassess while approaching. A fresh obstruction can cancel a previous go.
  dc.yellowGo=d<0 || a.v>.3 && (!canStop || a.P.yellow!=='stop'&&
      enter<remaining*(a.P.yellow==='go'?.96:.8));
  return dc.yellowGo;
}
export function berthCheck(b,nx,berth,stop) {
  const d=(berth?.s??nx.s)-b.s;
  const offset=Math.abs(b.laneOffset||0);
  const heading=Number.isFinite(stop?.h)?Math.cos(b.h-stop.h):1;
  const limit=berth?.zoned?1.25:8;
  const aligned=offset<=.48 && Math.abs(b._latV||0)<.22 && heading>.935;
  return {d,offset,aligned,heading,hold:!!berth?.hold,slot:berth?.berth??0,
    valid:aligned&&!berth?.hold&&d<=limit&&d>=-12};
}
export function resolveIndicators(b,turn,d,service) {
  // A merge that is physically underway takes precedence over a later turn.
  let side=!b._centering&&Math.abs(b._latV||0)>.06?Math.sign(b._latV):0;
  if(!side&&b._pass)side=({out:-1,signal:-1,returnSignal:1,return:1,abort:1})[b._pass.phase]||0;
  if(!side&&service)side=1;
  if(!side&&d<45&&d>-15)side=turn==='right'?1:['left','uturn'].includes(turn)?-1:0;
  if(!side)side=b.blinkR?1:b.blinkL?-1:0;
  b.blinkL=side<0;b.blinkR=side>0;
}
export function carSignal(a,U) {
  const m=a.lc||a.lcCarry?.lc, pos=a.lcCarry?.pos??a.lanePos;
  if(m&&Math.abs(m.target-pos)>.001)return m.target<pos?'left':'right';
  if(a.mode==='lane'&&a.hireStop?.edge===a.e?.id&&a.dir===a.hireStop?.dir&&
     a.hireStop.s-a.s<42&&a.hireStop.s-a.s>=-.25)return 'right';
  if(a.mode!=='turn'&&U-a.s>=50)return null;
  const tt=a.decision?.tt;
  return tt==='right'?'right':tt==='left'||tt==='uturn'?'left':null;
}
export function detectLine(tr,a,key,d,color,exempt=false) {
  if(!key||!Number.isFinite(d)){a._lastLine=null;return;}
  if(a._lastLine===key&&a._lineGap>=0&&d<0&&color==='red'&&!exempt&&!a._lineCounted) {
    a._lineCounted=true;a._ranRed=true;a._violationAt=tr.time;
    tr.stats.redRuns++;tr.stats.lastRed={id:a.id,at:tr.time,key};
  }
  if(a._lastLine!==key||d>2)a._lineCounted=false;
  a._lastLine=key;a._lineGap=d;
}
export function updateDriver(a,dt,weather) {
  if(!a.driver)return;
  const stopped=a.v<.25;
  a._stationary=stopped?(a._stationary||0)+dt:0;
  a._duty=(a._duty||0)+dt;
  const trafficStress=a._stationary>8&&a.state!=='dwell'?1:0;
  a._stress=(a._stress||0)+(trafficStress-(a._stress||0))*Math.min(1,dt/35);
  const fatigue=clamp((a._duty-2400)/7200,0,1);
  a._attention=1-.12*fatigue-.04*a._stress;
  const load=a.passengers?clamp(a.passengers.length/Math.max(1,a.capacity),0,1):0;
  a._adhesion=(weather==='rain'?.81:1)*(1-.09*load);
  if(a.type!=='bus')return;
  // Estimate DC energy from wheel work and auxiliaries. Never depend on mesh LOD.
  const pack=a._pack;
  if(!pack)return;
  const v=a.v,mass=pack.mass+65*a.passengers.length;
  const effort=mass*((a.acc||0)+9.81*Math.sin(a.pitch||0)+.091)+3.8*v*v;
  const kw=effort*v/1000;
  const demand=4.5+(kw>0?kw/.91:Math.max(-85,kw*.56));
  const supply=pack.wired?Math.max(0,demand)+22:a._yardParkedBay?90:0;
  pack.kwh=clamp(pack.kwh+(supply-demand)*dt/3600,0,pack.capacity);
  pack.kw=demand;pack.soc=pack.kwh/pack.capacity;
}
// A missed exit has a constrained incoming edge, but the destination node
// can be reached from any legal direction. Reuse the directed A* workspace,
// not a route or permission; test the first turn during the search itself.
const detourSearches = new WeakMap();
function motorwayDetour(city, incoming, from, dest) {
  let search = detourSearches.get(city);
  if (!search) detourSearches.set(city, search = roadSearch(city.nodes, city.edges));
  const target = city.nodes[dest];
  return search(from, dest, id => Math.hypot(city.nodes[id].x - target.x, city.nodes[id].z - target.z),
    (cost, edge, dir, node, prev) => {
      const before = prev < 0 ? incoming : city.edges[prev];
      if (!city.canTraverse(edge, dir) || !city.canTurn(node, before, edge)) return Infinity;
      return cost + edge.length;
    });
}

export function nearestDetour(city,a,options) {
  const last=a.route?.at(-1),end=city.edges[last?.edge];
  if(!end||!city.findPath||a.bike)return null;
  const dest=last.dirSign>0?end.b:end.a;
  const missedExit = a.e?.gradeSep && a.decision?.edge?.ramp && city.canTraverse && city.canTurn;
  let best=null;
  for(const o of options){
    const at=o.dir>0?o.edge.b:o.edge.a;
    const legs=at===dest?[]:missedExit?motorwayDetour(city,o.edge,at,dest):city.findPath(at,dest);
    if(!legs||legs[0]?.edge===o.edge.id||legs.length&&city.canTurn&&!city.canTurn(at,o.edge,city.edges[legs[0].edge]))continue;
    const length=legs.reduce((n,r)=>n+city.edges[r.edge].length,o.edge.length);
    if(!best||length<best.length)best={length,o,legs};
  }
  return best;
}
