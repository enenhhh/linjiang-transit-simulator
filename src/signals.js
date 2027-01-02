import {getTurnExits} from './lane_rules.js';
import {approvedArrowExpansion} from './signal_arrow_expansion.js';
import {T1} from './tram/line.js';
import {makeRightOverlap} from './right_overlap.js';
import {restriction} from './tram/priority.js';
import { skewOpposite } from './signal_geometry.js';
// 信号灯系统：两相位（A 组 = 与节点第一条边近似平行的进口道，B 组 = 其余进口道）
// 周期：A 绿 → A 黄 → 全红 → B 绿 → B 黄 → 全红
// 黄灯、全红按路口最高限速取值；绿灯按道路等级拉开差别，并保证对向相位的行人有足够过街时间
const PED_SPEED = 1.0;     // 行人过街速度 m/s
const PED_MIN_WALK = 6;    // 行人绿灯最短放行（步行）时间 s
const PED_MIN_TAIL = 4;    // 行人绿灯末段最短清空时间 s
// Keep a small already-existing road green window at the one measured
// T1 junction. Do not stop a following train or freeze a full signal phase.
const RAIL_RECOVERY_NODE=1299, RAIL_MAX_HOLD_SECONDS=8, RAIL_MIN_ROAD_WINDOW=4;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 黄灯：30km/h → 3s，60km/h → 3.5s，上限 4s
const yellowFor = (v) => Math.max(3, Math.min(4, 3 + (v - 30) / 60));
// 全红：低速 1.5s，高速 2s
const allRedFor = (v) => (v >= 60 ? 2 : v >= 50 ? 1.75 : 1.5);

export class SignalSystem {
  constructor(city, seed = 7331) {
    this.city = city;
    this.time = 0;
    this.timeScale = 1;           // 快速模式：整个信号相位和倒计时同步加速
    // nodeId -> {groups: Map(edgeId->'A'|'B'), gA, gB, Y, R, cycle, offset}
    this.nodes = new Map();
    const cityRng = mulberry32(seed);
    // 开启实验绿波时也不能让新增灯改写旧走廊图；桥头成对配时，协调完成后再接入。
    const bridgePair = SignalSystem.disableCoord ? null : new Map();
    const edgeById = new Map();
    for (const e of city.edges) edgeById.set(e.id, e);
    const rank = { highway: 3, expressway: 3, arterial: 3, secondary: 2, branch: 1 };
    // 行人过街末段清空时间：走完整个横断面需要 width/1.0 秒，其中黄灯+全红可以算作清空时间
    const crossWidth = (e) => (city.edgeHalfWidth ? city.edgeHalfWidth(e) * 2 : (e.lanes * e.laneWidth * 2 + (e.median || 0)));
    for (const n of city.nodes) {
      if (!n.signal || !n.edges || n.edges.length < 2) continue;
      // 桥头两端同相位起步，且不消耗原先城区的随机序列，其他路口的周期和偏移保持不变。
      const rnd = n.bridgeHeadSignal ? mulberry32(seed) : cityRng;
      const away = (e) => {
        const s = e.a === n.id ? 1 : -1;
        return { x: e.dir.x * s, z: e.dir.z * s };
      };
      const e0 = edgeById.get(n.edges[0]);
      if (!e0) continue;
      const d0 = away(e0);
      const groups = new Map();
      let clsA = 0, clsB = 0, vmax = 30;
      const wA = [], wB = [];      // 各组进口道对应斑马线的横断面宽度
      for (const eid of n.edges) {
        const e = edgeById.get(eid);
        if (!e) continue;
        const d = away(e);
        const g = Math.abs(d.x * d0.x + d.z * d0.z) > 0.7 ? 'A' : 'B';
        groups.set(eid, g);
        const r = rank[e.cls] || 1;
        vmax = Math.max(vmax, e.speedLimit || 30);
        if (g === 'A') { clsA = Math.max(clsA, r); wA.push(crossWidth(e)); }
        else { clsB = Math.max(clsB, r); wB.push(crossWidth(e)); }
      }
      // A direction vector can be near-parallel to two different legs at a skewed
      // four-arm junction. Pair the two genuinely opposite approaches instead of
      // allowing a third oblique approach to run across both streams' green.
      const pair=skewOpposite(n,city.edges), rePaired=pair>=0;
      const Y = yellowFor(vmax), R = allRedFor(vmax);
      // 绿灯基础时长：主干道 40~48，次干道 28~33，支路 18~22
      const green = (r) => (r >= 3 ? 40 + rnd() * 8 : r === 2 ? 28 + rnd() * 5 : 18 + rnd() * 4);
      // 某组绿灯期间，另一组的行人要横穿“本组”的路：本组绿灯必须覆盖 末段清空 + 最短放行
      const tailFor = (w) => Math.max(PED_MIN_TAIL, w / PED_SPEED - (Y + R));
      const needFor = (widths) => (widths.length ? tailFor(Math.max(...widths)) + PED_MIN_WALK : 0);
      // gA 绿灯期间，行人横穿的是 B 组道路；反之亦然
      let gA = Math.round(Math.max(green(clsA), needFor(wB)));
      // 斜交路口可能所有进口都归到 A；原来 B 时长为零，行人将永远等红灯。
      // 复用空的 B 相位作全车道红灯的行人保护期，保留两侧黄灯/全红清空。
      // 不抽取空组的随机绿时，避免改变后续正常路口的确定性配时。
      const pedOnlyB = !clsB && wA.length > 0;
      let gB = clsB ? Math.round(Math.max(green(clsB), needFor(wA))) : Math.ceil(needFor(wA));
      // Re-pair only if every crossing retains its old duration and at least its
      // previous WALK seconds per minute. An absolute/relative upper bound on
      // extra waiting prevents an arbitrarily long cycle from satisfying that test.
      let switched=false;
      if(rePaired) {
        const cold=gA+gB+2*(Y+R);
        const legs=n.edges.map((id,i)=>{
          const g=groups.get(id),ng=i===0||i===pair?'A':'B',tail=tailFor(crossWidth(edgeById.get(id)));
          const walk=(g==='A'?gB:gA)-tail, wait=cold-walk;
          return {id,ng,tail,walk,wait};
        });
        for(let step=0;step<=Math.min(100,Math.floor(cold*.10*10));step++) {
          const cycle=cold+step/10;
          let A=gA,B=gB;
          for(const l of legs) {
            const W=Math.max(PED_MIN_WALK,l.walk,l.walk*cycle/cold,cycle-l.wait-Math.min(8,.10*l.wait));
            if(l.ng==='A') B=Math.max(B,W+l.tail);else A=Math.max(A,W+l.tail);
          }
          const extra=cycle-2*(Y+R)-A-B;
          if(extra< -1e-9) continue;
          gA=A+Math.max(0,extra)*.5;gB=B+Math.max(0,extra)*.5;
          for(const l of legs)groups.set(l.id,l.ng);
          switched=true;break;
        }
      }
      const cycle = gA + gB + 2 * (Y + R);
      const target = bridgePair && n.bridgeHeadSignal ? bridgePair : this.nodes;
      target.set(n.id, { groups, rePaired, switched, gA, gB, pedOnlyB, Y, R, cycle, offset: rnd() * cycle });
    }
    this.coordInfo = new Map();
    this.stats = { coordNodes: 0, chains: 0 };
    this.tsp = { grants: 0, extSum: 0 };
    if (bridgePair) {
      this._coordinate(edgeById);
      for (const [id, info] of bridgePair) this.nodes.set(id, info);
    }
    const p=makeRightOverlap(city,this.nodes.get(2426));if(p)this.nodes.get(2426).overlap=p;
    // Existing rail direction permissions get permanently installed
    // supplemental heads. A dark rail panel is NOT a red arrow; ordinary
    // circular permissions (including safe red right) remain as before.
    this.railArrowNodes=new Set(city.seed===20261029?T1.gates.filter(g=>{
      const n=city.nodes[g.node];return n?.edges?.length>=3&&!n.grade&&!n.roundaboutId&&!n.outer;
    }).map(g=>g.node):[]);
    // At an ordinary T stem, a sole incoming phase has no lawful straight
    // movement. Its existing left permission is already protected from
    // opposing straight streams. A dedicated left indication is accurate;
    // right retains the ordinary circular permission and yield rule.
    this.naturalLeftHeads=new Map();
    for(const [id,info] of this.nodes){
      if(id===2426||this.railArrowNodes.has(id)||info.pedOnlyB||info.rePaired)continue;
      const n=city.nodes[id],es=n.edges.map(i=>city.edges[i]);
      if(n.grade||n.roundaboutId||n.bridgeHeadSignal||n.outer||es.length!==3||
        es.some(e=>e.oneway||e.brt||e.bridge||e.closed||e.removed||e.ramp||e.gradeSep||city.usableLength(e)<35))continue;
      for(const e of es){
        const dir=e.b===id?1:-1,ex=getTurnExits(city,e,dir),g=info.groups.get(e.id);
        if(e.lanes<2||ex.some(q=>q.turn==='straight')||!ex.some(q=>q.turn==='left')||!ex.some(q=>q.turn==='right'))continue;
        const other=es.filter(q=>q!==e);
        if(other.some(q=>info.groups.get(q.id)===g))continue;
        const toward=q=>q.b===id?1:-1, dot=(other[0].dir.x*other[1].dir.x+other[0].dir.z*other[1].dir.z)*toward(other[0])*toward(other[1]);
        if(dot>-.93||!other.every((q,i)=>{const x=getTurnExits(city,q,toward(q)).filter(t=>t.turn==='straight');return x.length===1&&x[0].edgeId===other[1-i].id;}))continue;
        this.naturalLeftHeads.set(id,e.id);break;
      }
    }
    this.visualArrowHeads=approvedArrowExpansion(city,this);
  }

  // 绿波协调：纯静态、确定性，不使用 rnd，只在构造时调整 gA/gB/cycle/offset
  _coordinate(edgeById) {
    const city = this.city;
    const nodeById = new Map();
    for (const n of city.nodes) nodeById.set(n.id, n);
    const trav = (e, from) => { const s = e.a === from ? 1 : -1; return { x: e.dir.x * s, z: e.dir.z * s }; };
    const classes = ['arterial', 'secondary'];
    const linksBy = { arterial: [], secondary: [] };
    const seenKey = new Set();
    for (const [u] of this.nodes) {
      const nu = nodeById.get(u);
      for (const eid of nu.edges) {
        const e0 = edgeById.get(eid);
        if (!e0 || !linksBy[e0.cls]) continue;
        let cur = u, e = e0, d = 0, ok = false, v = -1, ev = null;
        for (let k = 0; k < 20; k++) {
          d += e.length;
          const nxt = e.a === cur ? e.b : e.a;
          if (this.nodes.has(nxt)) { v = nxt; ev = e; ok = true; break; }
          const n2 = nodeById.get(nxt);
          if (!n2 || !n2.edges) break;
          const dir = trav(e, cur);
          let best = null, bd = 0.7;
          for (const id2 of n2.edges) {
            if (id2 === e.id) continue;
            const e2 = edgeById.get(id2);
            if (!e2 || e2.cls !== e0.cls) continue;
            const d2 = trav(e2, nxt);
            const dp = d2.x * dir.x + d2.z * dir.z;
            if (dp > bd) { bd = dp; best = e2; }
          }
          if (!best) break;
          cur = nxt; e = best;
        }
        if (!ok || v === u) continue;
        const key = (u < v ? u + '_' + v : v + '_' + u) + e0.cls;
        if (seenKey.has(key)) continue;
        seenKey.add(key);
        linksBy[e0.cls].push({ u, v, d, eu: eid, ev: ev.id, vlim: e0.speedLimit || 40 });
      }
    }
    const busVote = new Map();
    for (const ln of (city.lines || [])) for (const lg of (ln.legs || [])) busVote.set(lg.edge, (busVote.get(lg.edge) || 0) + lg.dirSign);
    const fixed = new Set();
    let chainId = 0;
    for (const cls of classes) {
      const adj = new Map();
      const add = (a, l) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(l); };
      for (const l of linksBy[cls]) { add(l.u, l); add(l.v, l); }
      const ids = [...adj.keys()].sort((a, b) => a - b);
      const done = new Set();
      for (const r of ids) {
        if (fixed.has(r) || done.has(r)) continue;
        // 洪泛出未固定的成员
        const members = [r]; done.add(r);
        const seeds = new Set();
        for (let i = 0; i < members.length; i++) {
          for (const l of adj.get(members[i])) {
            const o = l.u === members[i] ? l.v : l.u;
            if (fixed.has(o)) { seeds.add(o); continue; }
            if (!done.has(o)) { done.add(o); members.push(o); }
          }
        }
        if (members.length < 2 && seeds.size === 0) continue;
        let C = 0;
        for (const m of members) C = Math.max(C, this.nodes.get(m).cycle);
        let cyc = C;
        for (const s of seeds) cyc = Math.max(cyc, this.nodes.get(s).cycle);
        if (seeds.size) { let sc = 0; for (const s of seeds) sc = Math.max(sc, this.nodes.get(s).cycle); if (sc >= C) cyc = sc; }
        C = cyc;
        const cid = ++chainId;
        const start = new Map(); // nodeId -> A 组绿灯开始的全局时刻（mod cycle）
        const q = [];
        const tAof = (id) => { const i = this.nodes.get(id); return ((-i.offset % i.cycle) + i.cycle) % i.cycle; };
        const gstart = (id, g) => { const i = this.nodes.get(id); return (tAof(id) + (g === 'B' ? i.gA + i.Y + i.R : 0)) % i.cycle; };
        if (seeds.size) { for (const s of [...seeds].sort((a, b) => a - b)) q.push(s); }
        else {
          const ir = this.nodes.get(r), l0 = adj.get(r)[0];
          const gr = ir.groups.get(l0.u === r ? l0.eu : l0.ev), ex = C - ir.cycle;
          if (ex > 0) { if (gr === 'A') ir.gA += ex; else ir.gB += ex; ir.cycle = C; }
          q.push(r); fixed.add(r); this.coordInfo.set(r, { chain: cid, role: 'root' }); }
        // 注意：root 的 offset 保持原值
        const fold = (x) => { const m = ((x % C) + C) % C; return Math.min(m, C - m); };
        const visited = new Set(q);
        for (let qi = 0; qi < q.length; qi++) {
          const p = q[qi];
          const ls = adj.get(p).slice().sort((a, b) => (a.u === p ? a.v : a.u) - (b.u === p ? b.v : b.u));
          for (const l of ls) {
            const o = l.u === p ? l.v : l.u;
            if (fixed.has(o) || visited.has(o) || !done.has(o)) continue;
            visited.add(o);
            const ep = l.u === p ? l.eu : l.ev, eo = l.u === p ? l.ev : l.eu;
            const ip = this.nodes.get(p), io = this.nodes.get(o);
            const gp = ip.groups.get(ep), go = io.groups.get(eo);
            const K = SignalSystem.gwK || 0.85;
            const delta0 = l.d / (l.vlim / 3.6 * K) + (SignalSystem.gwDwell || 0);
            const vt = (busVote.get(l.eu) || 0) * (edgeById.get(l.eu).a === l.u ? 1 : -1);
            const dirP = (l.u === p ? 1 : -1) * (vt < 0 ? -1 : 1);
            const delta = dirP * delta0;
            // 候选偏移 s（下游相对上游走廊组绿灯起点的延迟）：正向误差 f，反向误差 r
            let bestS = delta, bestC = Infinity;
            for (let s = 0; s < C; s += 1) {
              const f = fold(s - delta), rr = fold(s + delta);
              const c = f * f + 0.35 * rr * rr + (s === 0 ? 0 : 0);
              if (c < bestC) { bestC = c; bestS = s; }
            }
            if (fold(delta + delta) < 0.25 * C) bestS = delta; // 反向本身也不差：正向精确
            // 统一周期：多出的时间加到走廊方向的组
            const extra = C - io.cycle;
            if (extra > 0) { if (go === 'A') io.gA += extra; else io.gB += extra; io.cycle = C; }
            const sp = gstart(p, gp);
            const go0 = (sp + bestS);
            const tA = go0 - (go === 'B' ? io.gA + io.Y + io.R : 0);
            io.offset = (((-tA) % io.cycle) + io.cycle) % io.cycle;
            fixed.add(o); this.coordInfo.set(o, { chain: cid, role: 'follow' });
            q.push(o);
          }
        }
        this.stats.chains++;
        if (!seeds.size) { /* 根节点保持原 offset */ }
      }
    }
    this.stats.coordNodes = this.coordInfo.size;
  }

  _railMovements(node,info) {
    if(info.railMovements)return info.railMovements;
    const rows={A:[],B:[]};
    for(const [eid,g] of info.groups) {
      const edge=this.city.edges[eid];
      for(const turn of new Set(getTurnExits(this.city,edge,edge.b===node?1:-1).map(x=>x.turn)))
        rows[g].push({edge:eid,turn,key:eid+':'+turn});
    }
    return info.railMovements=rows;
  }
  // Note the indication actually shown at the instant each new conflicting
  // train claims a movement. Red cannot switch back to yellow just because
  // another train arrived or the underlying timer would have reached green.
  tramClaimYellow(node,lock,claim) {
    const result=new Map(),info=this.nodes.get(node);
    if(!info)return result;
    for(const [g,rows] of Object.entries(this._railMovements(node,info))) {
      const base=this._groupState(info,g);
      if(base.color==='red')continue;
      for(const row of rows) {
        if(restriction(lock,row.edge,row.turn)||node===RAIL_RECOVERY_NODE&&base.color==='yellow'&&this._railRedMovements?.has(row.key))continue;
        const seconds=base.color==='green'?2.6:Math.min(2.6,base.remain/this.timeScale);
        if(seconds>0)result.set(row.key,seconds);
      }
    }
    return result;
  }
  _updateRailRoad(dt) {
    const node=RAIL_RECOVERY_NODE,lock=this.tramLocks?.get(node),info=this.nodes.get(node);
    if(!info||(!lock&&!this._railRoad?.size&&!this._railRedMovements?.size))return;
    const states=this._railRoad??=new Map(),reds=this._railRedMovements??=new Set();
    const rows=this._railMovements(node,info);
    for(const [g,turns] of Object.entries(rows)) {
      const base=this._groupState(info,g);
      for(const m of turns) {
        const q=restriction(lock,m.edge,m.turn);
        if(q) {
          const y=q.roadYellow?.get(m.key);
          if(!(q.roadYellow?y>q.age:q.age<2.6&&base.color!=='red'))reds.add(m.key);
        } else if(base.color!=='yellow')reds.delete(m.key);
      }
    }
    const group=this._groupState(info,'A').color==='green'?'A':this._groupState(info,'B').color==='green'?'B':null;
    let s=states.get(node);
    if(!group) {states.delete(node);return;}
    if(s&&s.group!==group){states.delete(node);s=null;}
    if(!lock||!rows[group].some(m=>restriction(lock,m.edge,m.turn))){
      if(s)s.paused=false;
      return;
    }
    if(!s){s={group,held:0};states.set(node,s);}
    const phaseGreen=group==='A'?info.gA:info.gB,ph=this._groupState(info,group);
    const reserve=Math.min(RAIL_MIN_ROAD_WINDOW*this.timeScale,phaseGreen*.20);
    const budget=Math.min(RAIL_MAX_HOLD_SECONDS,phaseGreen*.20/this.timeScale);
    const available=Math.max(0,(ph.remain-reserve)/this.timeScale);
    const pause=Math.min(Math.max(0,dt-available),Math.max(0,budget-s.held));
    s.held+=pause;s.paused=pause>0;
    const delta=pause*this.timeScale;
    if(delta>0)info.offset=((info.offset-delta)%info.cycle+info.cycle)%info.cycle;
  }
  update(dt) {
    this._updateRailRoad(dt);
    this.time += dt * this.timeScale;
    const info=this.nodes.get(2426),p=info?.overlap;
    if(p)p.step(dt*this.timeScale,this._groupState(info,p.group),this._groupState(info,p.stemGroup),this.tramLocks?.has(2426));
  }
  arrowBank(node,edge){
    const p=this.nodes.get(node)?.overlap;
    if(p){if(edge===12730)return 'right-main';if(edge===979)return 'stem-uturn';}
    if(this.railArrowNodes?.has(node))return this.nodes.has(node)?'rail-signal':'rail-only';
    if(this.naturalLeftHeads?.get(node)===edge)return 'natural-left';
    const extra=this.visualArrowHeads?.get(node);
    return extra?.edge===edge?extra.bank:null;
  }
  /** 快速模式：实际相位、倒计时、车辆通行一起同步加速 */
  setTimeScale(v) { this.timeScale = Math.max(0.5, Math.min(3, +v || 1)); }

  // 内部：返回某组在当前时刻的 {color, remain}
  _groupState(info, g, t = (this.time + info.offset) % info.cycle) {
    const { gA, gB, cycle, Y, R } = info;
    // A 时段: [0,gA) 绿, [gA, gA+Y) 黄, 之后到 B 绿之前为红
    const aEnd = gA + Y + R;
    if (g === 'A') {
      if (t < gA) return { color: 'green', remain: gA - t };
      if (t < gA + Y) return { color: 'yellow', remain: gA + Y - t };
      return { color: 'red', remain: cycle - t };
    }
    // B 组
    const bG0 = aEnd, bG1 = aEnd + gB;
    if (t >= bG0 && t < bG1) return { color: 'green', remain: bG1 - t };
    if (t >= bG1 && t < bG1 + Y) return { color: 'yellow', remain: bG1 + Y - t };
    // 红：直到下一次 B 绿
    return { color: 'red', remain: t < bG0 ? bG0 - t : cycle - t + bG0 };
  }

  // 精确状态（remain 为浮点秒），供 AI 车和公交使用
  rawState(nodeId, inEdgeId, turn='straight') {
    const lock=restriction(this.tramLocks?.get(nodeId),inEdgeId,turn);
    if(lock){
      const g=this.nodes.get(nodeId)?.groups.get(inEdgeId);
      const announced=lock.roadYellow?.get(inEdgeId+':'+turn);
      const yellow=lock.roadYellow?announced>lock.age:lock.age<2.6 && g && this._groupState(this.nodes.get(nodeId),g).color!=='red';
      return {color:yellow?'yellow':'red',remain:yellow?((announced??2.6)-lock.age)*this.timeScale:Infinity,tram:true,allowRedRight:false,uncertain:!yellow};
    }
    const info = this.nodes.get(nodeId);
    if (!info) return null;
    const g = info.groups.get(inEdgeId);
    if (!g) return null;
    const base=this._groupState(info,g);
    // A movement that was actually red through the tram and has not yet
    // actually received green must not show a fresh yellow after red.
    // Keep that exact movement red through the remaining ordinary yellow;
    // the original group's incoming all-red and opposing phase still run.
    if(nodeId===RAIL_RECOVERY_NODE&&base.color==='yellow'&&this._railRedMovements?.has(inEdgeId+':'+turn))
      return {color:'red',remain:base.remain+2*info.R+info.Y+(g==='A'?info.gB:info.gA),arrow:true,allowRedRight:false};
    // Any other direction still follows its ordinary permission. Its
    // transition time during a paused clock is not known, so do not promise
    // a countdown on the HUD or the physical timer either.
    const st=this._railRoad?.get(nodeId)?.paused?{...base,uncertain:true}:base;
    const blocked=turn==='right'&&(this.city.edges[inEdgeId]?.noRightOnRed||info.noRightOnRed?.has?.(inEdgeId)||this.tramLocks?.has(nodeId)||info.pedOnlyB);
    const ordinary=blocked?{...st,allowRedRight:false}:st;
    return info.overlap&&!blocked?info.overlap.state(inEdgeId,turn,ordinary):ordinary;
  }

  // Unified movement snapshot for bus and roaming drivers. A circular red
  // does not itself prohibit a safe right turn; an explicit arrow/ban/rail
  // restriction does. Physical yielding remains responsible for clearance.
  entryReds(node,edge) {
    return Object.fromEntries(['straight','left','right','uturn'].map(turn=>{
      const st=this.rawState(node,edge,turn);
      return [turn,st?.color==='red' && !(turn==='right' && st.allowRedRight!==false&&!st.tram&&!st.arrow)];
    }));
  }

  getState(nodeId, inEdgeId, turn='straight') {
    const s = this.rawState(nodeId, inEdgeId,turn);
    if (!s) return null;
    const st={color:s.color,remain:Number.isFinite(s.remain)?Math.max(0,Math.ceil(s.remain)):null,leftArrow:false};
    if(s.uncertain)st.uncertain=true;
    if(s.tram&&s.color==='red')st.tramWaiting=true;
    const extra=this.visualArrowHeads?.get(nodeId);
    const permissiveRight=turn==='right'&&s.color==='red'&&s.allowRedRight!==false&&!s.tram&&!s.arrow;
    const displayed=extra?.edge===inEdgeId&&extra.turns.has(turn)&&!permissiveRight;
    if(s.arrow||s.tram||this.railArrowNodes?.has(nodeId)&&this.tramLocks?.has(nodeId)||turn==='left'&&this.naturalLeftHeads?.get(nodeId)===inEdgeId||displayed)Object.assign(st,{arrow:true,turn,uncertain:!!s.uncertain,overlap:!!s.overlap});return st;
  }

  // 行人过街：横穿 edgeId 的斑马线，在该边所在组为红、另一组为绿时可走。
  // 返回 {walk:boolean, remain}，非信号路口返回 null
  pedState(nodeId, edgeId) {
    if(restriction(this.tramLocks?.get(nodeId),edgeId,"walk"))return {tram:true,walk:false,remain:0,displayRemain:null,uncertain:true};
    const info = this.nodes.get(nodeId);
    if (!info) return null;
    const g = info.groups.get(edgeId);
    if (!g) return null;
    const t = (this.time + info.offset) % info.cycle;
    const other = this._groupState(info, g === 'A' ? 'B' : 'A', t);
    // 末段清空：最后放行的行人必须能在黄灯+全红内走完整个横断面（宽度 / 1.0m/s）
    const e = this.city.edges[edgeId];
    const w = e ? (this.city.edgeHalfWidth ? this.city.edgeHalfWidth(e) * 2 : 12) : 12;
    const tail = Math.max(PED_MIN_TAIL, w / PED_SPEED - (info.Y + info.R));
    // remain 保持 AI 所用的相位余时；displayRemain 是实际还能起步/还需等待的时间。
    if (other.color === 'green' && other.remain > tail) {
      return {walk:true,remain:other.remain,displayRemain:other.remain-tail,...(this._railRoad?.get(nodeId)?.paused?{uncertain:true}:{})};
    }
    const start = g === 'A' ? info.gA + info.Y + info.R : 0;
    const wait = t < start ? start - t : info.cycle - t + start;
    return {walk:false,remain:0,displayRemain:wait,...(this._railRoad?.get(nodeId)?.paused?{uncertain:true}:{})};
  }

  isSignalized(nodeId) { return this.nodes.has(nodeId); }

  /**
   * 公交信号优先：当前绿灯结束前一次性延长绿灯 ext 个信号秒。
   * 实现是把本路口的相位时钟整体回拨 ext：绿灯剩余时间增加 ext，之后所有相位顺延，灯色顺序和黄灯、全红时长不变。
   * 限制：该组必须正处于绿灯；回拨不能超过该组绿灯已经走过的时间（不会回到上一相位）；
   * 每个路口每个周期最多一次。返回实际延长的秒数，拒绝时返回 0。
   */
  extendGreen(nodeId, inEdgeId, ext, maxExt = 12, demand = false) {
    const info = this.nodes.get(nodeId);
    if (!info || nodeId===RAIL_RECOVERY_NODE&&this._railRoad?.get(nodeId)?.paused) return 0;
    const g = info.groups.get(inEdgeId);
    if (!g) return 0;
    const t = (this.time + info.offset) % info.cycle;
    const st = this._groupState(info, g, t);
    if (st.color !== 'green') return 0;
    if (info.tspAt != null && this.time - info.tspAt < info.cycle) return 0;
    const start = g === 'A' ? 0 : info.gA + info.Y + info.R;
    const elapsed = t - start;
    const e = Math.min(ext, maxExt, elapsed);
    if (e < ext - 0.5 || e <= 0) return 0;
    info.offset = (((info.offset - e) % info.cycle) + info.cycle) % info.cycle;
    info.tspAt = this.time;
    if (!demand) { this.tsp.grants++; this.tsp.extSum += e; }
    return e;
  }
}

// 绿波协调默认关闭：固定速度系数在不同公交线路上效果不稳定（见交接记录）
SignalSystem.disableCoord = true;
