// node tests/metro-ramp-clearance.test.mjs
// 用真实建模器吐出的斜板顶点独立验算梯底碰撞，不把踏步锯齿面当作底板。
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ load(url, ctx, next) { return url.endsWith('.css') ?
  { format:'module', source:'export default 0', shortCircuit:true } : next(url, ctx); } });
const { ExploreGame } = await import('../src/explore.js');
const { buildCity, mulberry32 } = await import('../src/city.js');
const { MetroOps } = await import('../src/metro/ops.js');
const { MetroRide } = await import('../src/explore/metro_ride.js');
const { MetroPassengerState } = await import('../src/explore/state_metro.js');
const { stationWalk, WALK } = await import('../src/metro/walk.js');
const { buildStairs, buildEscalator } = await import('../src/metro/render_station.js');
const { getMetroLayout } = await import('../src/metro/layout.js');
Math.random = mulberry32(1606);
const city = buildCity(), LA = getMetroLayout(city);
const location = city.metro.stations.find(s => s.name === '科教园');
const ops = new MetroOps(city, { timeOfDay:8, atoSeed:1606 });
let cam;
const G = new ExploreGame({
  city, metroOps:ops, tod:8, player:{x:0,y:0,z:0,v:0,phase:0},
  xcam:{dist:3.6, pitch:.25, blend(){}, _apply(t,x,y,z){cam={x,y,z}}, firstPerson(t,p){cam=p}},
  hud:{releaseHold(){}}, avatar:{userData:{}}, traffic:{setPlayerCrosswalk(){}},
  input:{touchPedal:{},held:()=>false}, state:{name:'onFoot',exit(){}}
},true);
G.states = {metroPassenger:new MetroPassengerState(G)};
const m = G.metroHook = new MetroRide(G);
G._setupRide({mode:'metro',lineId:10,dir:1,stationId:location.id});
const {player:p} = G, P = m.sw.per[10];
assert.equal(m.ticket?.sid, location.id);
console.log('科教园·10号线 实际出生点', P.F.L(p.x,p.z), p.y);
const baseline = process.argv.includes('--baseline');
let frames=0, success=0, stopped=0, safety=0;
for (const view of ['first','third']) for (const run of [false,true]) for (const dt of [1/60,1/30,.1]) {
  for (const sd of [-1,1]) for (const u of [-46,-30,-10,10,30,46]) {
    const F = P.F, [x,z] = F.P(u, -sd*4.5);
    const h = Math.atan2(sd*F.rx,sd*F.rz), v = run ? 7 : 5;
    Object.assign(p,{x,y:P.yP,z,h,v}); m.view=view; G.xcam.yaw=h; m._cd=3.6;
    m.cur=m.sw.stand(x,z,p.y).cell;
    assert(m.cur===P.platCell);
    for(let i=0;i<Math.ceil(9/(dt*v)-.0001);i++) {
      const {x,z}=p;
      m._stationStep(dt,{x:F.rx*sd,z:F.rz*sd,run,mag:1});
      m.updateCamera(G,dt);
      assert(m.cur===P.platCell);
      assert.equal(p.y,P.yP);
      assert(Math.hypot(x-p.x,z-p.z)<=v*dt+1e-6, '不可借解除卡死瞬移');
      if (!baseline) assert(m._camFree(cam.x,cam.y,cam.z), '相机穿越梯板');
      frames++;
    }
    const l=F.L(p.x,p.z);
    if (l.v*sd >=4.49 && Math.abs(l.u-u)<.001) success++;
    else {stopped++; if (!baseline) assert.fail(JSON.stringify({view,run,dt,sd,u,l})); }
    assert.equal(m.ticket?.sid,location.id);
  }
}
console.log('18/25.2 km/h · 双向 · 第一/三人称 · 10/30/60 Hz', {success,stopped,frames});
if (baseline) { verifyNan(); process.exit(0); }
assert.equal(success,144);
assert.equal(WALK.head,2);
const totals={stations:0,stairs:0,esc:0,transfer:0,elevated:0,vertices:0,boundaries:0,open:0,other:0,upper:0,walk:0};
const fail=[], others={}, checks=[];
function check(ok,...why) {if(!ok&&fail.length<25)fail.push(why)}
for(const st of LA.stations) {
  totals.stations++;
  const sw=stationWalk(LA,st.id,city);
  for (const c of sw.ramps.filter(c=>c.purpose==='platform'||c.purpose==='transfer')) {
    const y=c.yTop-c.H, tag=[st.name,c.lineId,c.purpose,c.kind,c.dir].join('/');
    const elevated=sw.S.kind==='elevated';
    totals[c.kind]++;
    if(c.purpose==='transfer') totals.transfer++;
    if(elevated) totals.elevated++;
    const top={x:c.F.x,y:c.yTop,z:c.F.z},[x,z]=c.F.P(c.Lr,0),bot={x,z,y};
    const verts=[];
    const mb={quad(a,b,d,e,C,n) { if(n[1]===-1) verts.push(...[a,b,d,e].map(([x,y,z])=>[c.F.L(x,z).u,y])); },beam(){},obox(){}};
    const B={misc:mb,floor:mb,glass:mb,stepsUp:mb,stepsDown:mb};
    if(c.esc) buildEscalator(B,top,bot,1.2,c.dir); else buildStairs(B,top,bot,(c.v1-.02)*2,c.landing);
    assert(verts.length>0,tag);
    verts.sort((a,b)=>a[0]-b[0]);
    let threshold=null;
    for(let i=0;i<verts.length;i++) {
      const [u,h]=verts[i], [u1,h1]=verts[i+1]||verts[i];
      totals.vertices++;
      check(Math.abs(c.soffit(u)-h)<1e-7,tag,'梯底与建模器不同',u,h,c.soffit(u));
      if(u1-u<1e-6)continue;
      const mid=(u+u1)/2;
      check(Math.abs(c.soffit(mid)-(h+h1)/2)<1e-7,tag,'梯底插值不同',mid);
      if (h>y+2 && h1<=y+2) threshold=u+(u1-u)*(h-y-2)/(h-h1);
    }
    assert.notEqual(threshold,null,tag);
    const b=sw.blockers.find(b=>b.foot&&b.F===c.F);
    check(b && Math.abs(b.u0-threshold)<.0001,tag,'低净空边界漂移',b?.u0,threshold);
    totals.boundaries++;
    for(const t of [threshold+.01, threshold+.25, (threshold+b.u1)/2]){
      const [x,z]=c.F.P(t,0);
      check(sw.blocked(x,z,y),tag,'头顶不足 2 m 却能通过',t);
      check(!sw.inside(x,c.soffit(t)+.035,z),tag,'镜头可进斜板',t);
    }
    const pt = c.F.P(threshold-.3,0), it = sw.stand(...pt,y);
    if(it?.cell.kind==='floor'&&Math.abs(it.y-y)<.001) totals.open++;
    else {
      totals.other++;
      const obstacle = sw.blocked(...pt,y);
      const k=obstacle?.lift?'lift':obstacle?.foot?'foot':obstacle?.column?'column':'other';
      others[k]=(others[k]||0)+1;
      if(checks.length<10)checks.push([tag,k,threshold]);
    }
    const upper = c.F.P(Math.min(c.Lr*.4,4),0);
    check(sw.blocked(...upper,c.yTop)?.well || sw.blocked(...upper,c.yTop)?.lift,tag,'上层楼板开孔保护失效');
    totals.upper++;
    for(const offset of [-.32,.32]) {
      const yy=c.soffit(threshold+offset)-y;
      check((yy>2)===(offset<0),tag,'净高边界单调性',yy);
    }
    // 沿每组梯底横穿，起点、终点均在站台/站厅平面，仍然走公共的 move()。
    if(!c.esc && c.purpose==='platform'){
      const a=elevated?-1.6:-3.25, b=3.25;
      const d=Math.min(2.25,.33*threshold);
      const [x,z]=c.F.P(d,a);
      let r=sw.stand(x,z,y), pos={x,z,y,cell:r?.cell};
      if(!r || r.cell.kind!=='floor') {check(false,tag,'穿越起点无效');continue;}
      for(let n=1;n<=50;n++) {
        const target=c.F.P(d,a+(b-a)*n/50);
        pos=sw.move(pos.x,pos.z,pos.y,...target,pos.cell);
        if(pos.blocked||pos.cell.kind!=='floor'||Math.abs(pos.y-y)>.001) {check(false,tag,'横穿遇阻/误上梯',n,d,sw.blocked(...target,y)?.foot);break}
        if(n===50)totals.walk++;
      }
    }
    if(st.id===location.id&&c.lineId===10){
      for(const view of ['first','third'])for(const dt of [.1,1/30]) {
        const [x,z]=c.F.P(threshold-2,0);
        Object.assign(p,{x,y,z,h:c.F.h,v:7}); G.xcam.yaw=c.F.h; m.view=view;
        m.cur=m.sw.stand(x,z,y).cell;
        for(let i=0;i<60;i++) {
          m._stationStep(dt,{x:c.F.fx,z:c.F.fz,run:true,mag:1}); m.updateCamera(G,dt);
          check(m.cur===P.platCell&&p.y===y&&c.soffit(c.F.L(p.x,p.z).u)-y>=2, tag,'越过低矮梯脚');
        }
        safety++;
      }
    }
  }
}
console.log({totals,others,checks,safety,fail});
assert.deepEqual(fail,[]);
assert.equal(totals.open,totals.boundaries);
assert.equal(totals.upper,totals.boundaries);
assert.equal(totals.stairs+totals.esc,totals.boundaries);
assert(totals.walk>=298 && safety===24);
verifyNan();

function verifyNan() {
  // 南城 10 号线扶梯经过 3 号线站台高程时，不能被其它线路楼面吸走。
  const nan=city.metro.stations.find(s=>s.name==='南城');
  m._setStation(nan.id);
  m.ticket.sid=nan.id;
  let passed=0, failed=[];
  for (const c of m.sw.ramps.filter(c=>c.lineId===10&&c.purpose==='platform'&&c.esc?.dirU===1)) {
    for (const view of ['first','third']) for (const rate of [10,30,60]) for (const ride of [true,false]) {
      const [x,z]=c.F.P(-.7,0);
      Object.assign(p,{x,y:c.yTop,z,h:c.F.h,v:0}); G.xcam.yaw=c.F.h; m.view=view;
      m.cur=m.sw.stand(x,z,p.y).cell; m._cd=3.6;
      const dt=1/rate;
      let wrong=null, at=0;
      for(let i=0;i<rate*100;i++) {
        const u=c.F.L(p.x,p.z).u;
        const moving=!ride||u<2.5||u>c.Lr-1.4;
        m._stationStep(dt,{x:c.F.fx,z:c.F.fz,run:false,mag:moving?1:0});
        at=c.F.L(p.x,p.z).u;
        if(at>2&&at<c.Lr-2&&m.cur!==c){wrong=[at,m.cur.lineId,m.cur.area];break;}
        if(at>c.Lr+.5)break;
      }
      if(!wrong&&m.cur===m.sw.per[10].platCell&&Math.abs(p.y-(c.yTop-c.H))<.01)passed++;
      else failed.push([rate,view,ride,wrong,at,m.cur.kind]);
    }
  }
  console.log('南城 10 号线，站定搭乘与主动走下，10/30/60 Hz', {passed,failed});
  if(!baseline){assert.deepEqual(failed,[]);assert.equal(passed,24);}
}
