// 离线步行与 ATO 回归共用同一套真实碰撞、闸机和运营断言。
import assert from 'node:assert/strict';
import { MetroRide } from '../src/explore/metro_ride.js';
import { MetroOps } from '../src/metro/ops.js';
import { headwayAt, metroDriveCap } from '../src/metro/headway.js';

export function checkTransfers(city, LA, id, stops, origin) {
  const end = stops.at(-1);
  // 实际控制角色沿两条线站台之间的换乘井双向行走，不能绕出闸机或重刷票。
  const p = {x:0,y:0,z:0,h:0,v:0,phase:0};
  const G = {city,player:p,metroOps:{trains:[]},tod:8,xcam:{yaw:0,blend(){}},hud:{},avatar:{userData:{}},states:{metroPassenger:{leave(){}}}};
  const m = new MetroRide(G);
  function move(goal, nGates) {
    const dt = 1/30;
    let done = false, stairs = false;
    assert(m.autoTo(goal, {done:r=>{done=r;}}), m.S.name + ' 找不到路线');
    assert.equal(m.auto.pts.filter(q => q.gate).length, nGates);
    for (let k=0; m.auto && !m._left && k<6000; k++) {
      const y = p.y;
      m._stationStep(dt,m._autoInput()); m._gateTick(dt); m._autoTick(dt);
      assert(Math.abs(p.y-y) < .12, m.S.name + ' 高度突变');
      stairs ||= m.cur?.kind === 'stairs';
    }
    assert(stairs && (done || m._left), m.S.name + ' 走行中断');
    if (goal.kind === 'platform') {
      // 不能在最后一级楼梯上结束自动步行；必须已经能识别站台和候车列车。
      assert.equal(m.cur?.level, 'platform', m.S.name);
      assert.equal(m.cur?.lineId, goal.lineId, m.S.name);
      assert.equal(m.cur?.area, 'platform', m.S.name);
    } else assert(m._left);
  }
  for (const s of stops.filter(s => s.lines.length > 1)) {
    for (const from of s.lines) {
      const to = s.lines.find(l => l !== from), ticket = {sid:origin.id};
      console.log(s.name,from,'→',to);
      m._setStation(s.id); m.ticket=ticket; m._left=false; m.auto=null;
      const pt = m.sw.st.waitPoints.find(q => q.lineId===from && q.track==='+' && q.car===2 && q.door===2);
      Object.assign(p,{x:pt.x,y:pt.y,z:pt.z,v:0}); m.cur=m.sw.stand(pt.x,pt.z,pt.y)?.cell;
      assert(m.cur);
      move({kind:'platform',lineId:to,dir:to===id && s===end ? -1 : 1},0);
      assert.equal(m.ticket,ticket);
      const target = m.sw.st.waitPoints.find(q => q.lineId===to && q.track==='+');
      const route = LA.graph.findPath(pt.node,target.node,{stepFree:true});
      assert(route && route.edges.filter(i => LA.graph.edges[i].type==='elevator').length===2);
      assert(!route.edges.some(i => LA.graph.edges[i].type==='gate'));
    }
  }

  return {m,p,G,move};
}

export function checkService(city,LA,id,stops) {
  return checkNetworkService(city,LA,[id],stops);
}

// 每个时段只跑一次全网，不为新增线路反复初始化同一个 119 列车的仿真。
export function checkNetworkService(city,LA,ids,singleLineStops) {
  for (const h of [8,11,18,22.8]) {
    const sim = new MetroOps(city,{layout:LA,timeOfDay:h,maxTrains:metroDriveCap(h===22.8?'night':'peak')});
    const state = new Map(ids.map(id => {
      const stops = singleLineStops || sim.lines.get(id).LL.stations.map(q => city.metro.stations[q.id]);
      const first = stops[0].id, last = stops.at(-1).id;
      return [id, {stops,first,last,turns:new Map([[first,0],[last,0]]),departures:{1:[],[-1]:[]},arrivals:new Set()}];
    }));
    sim.onEvent = (type,evt) => {
      const data=state.get(evt.line);
      if (!data) return;
      const {stops,first,turns,departures,arrivals}=data;
      const train = sim.trainById(evt.train);
      assert.notEqual(type,'skip',evt.line+' 号线越站，时段 '+h);
      if (type==='arrive') arrivals.add(train.dir+':'+evt.station);
      if (type==='turnback') {
        assert(turns.has(evt.station) && train.doors.closedLocked && !train.rider);
        assert.equal(train.dir,evt.station===first?1:-1);
        turns.set(evt.station,turns.get(evt.station)+1);
      }
      if (type==='depart' && evt.station===stops[Math.floor(stops.length/2)].id && sim.time>1200) departures[train.dir].push(sim.time);
    };
    for (let i=0;i<(h===8?102:92)*60*4;i++) sim.update(.25,{timeOfDay:h});
    for (const [id,{stops,turns,departures,arrivals}] of state) {
      const tag=h+' 时 '+id+' 号线';
      assert.equal(arrivals.size,2*(stops.length-1),tag+' 未完成全程双向停车');
      assert(Math.min(...turns.values())>=8,tag+' 折返不足：'+[...turns.values()]);
      const gaps = Object.values(departures).map(times => {
        const mean = (times.at(-1)-times[0])/(times.length-1);
        assert(times.length>=6 && Math.abs(mean/headwayAt(h,id)-1)<.12,tag+' 班距偏离：'+times);
        return Math.round(mean);
      });
      console.log(tag+' 两端折返次数 '+[...turns.values()].join('/')+'，双向中段平均班距 '+gaps.join('/')+' 秒。');
    }
  }
}
