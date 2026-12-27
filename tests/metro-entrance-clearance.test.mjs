// node tests/metro-entrance-clearance.test.mjs
// 实际烘焙线网、三角面、步行和刷卡逻辑。只有贴图的 Canvas 画笔在 Node 中替代。
import assert from 'node:assert/strict';
import { Ray, Vector3 } from 'three';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { MetroRide } from '../src/explore/metro_ride.js';
import { stationWalk } from '../src/metro/walk.js';
import { CONC_Y } from '../src/metro/layout.js';
import { buildUndergroundStation } from '../src/metro/render_station.js';
import { ENT, entranceProfile, entranceGateGeom } from '../src/metro/entrance_clearance.js';

const city = buildCity(), ops = new MetroOps(city, { timeOfDay: 8, trains: false }), la = ops.layout;
const pr = entranceProfile(), G = entranceGateGeom();
const nanmen = city.metro.stations.find(s => s.name === '南门' && s.lines.includes(2));
for (const [i, v] of G.lanes.entries()) {
  const player = { phase: 0, v: 0 }, xcam = {}, game = { city, metroOps: ops, player, tod: 8, xcam,
    hud: {}, states: { metroPassenger: { leave() {} } } };
  const m = new MetroRide(game);
  m._setStation(nanmen.id);
  m.ticket = { sid: nanmen.id, time: 0, tod: 8 };
  const k = m.sw.kiosks.find(k => k.label === 'A口'), F = k.F, [x,z] = F.P(G.a - 1.3, v);
  Object.assign(player, { x, z, y: CONC_Y, h: F.h });
  xcam.yaw = F.h;
  m.cur = m.sw.stand(x, z, CONC_Y)?.cell;
  assert(m.cur);
  assert(!m.sw.stand(...F.P(G.a, v), CONC_Y), '未刷卡不能穿过扇门');
  assert(m.tapGate() && !k.gates[i].flap.on, '刷开当前通道');
  const dt = 1 / 30, inp = { x: F.fx, z: F.fz, mag: 1 };
  let climbed = false;
  for (let n = 0; n < 850 && !m._left; ++n) {
    m._stationStep(dt, inp);
    m._gateTick(dt);
    if (m.cur === (i === 3 ? k.esc : k.stairs)) climbed = true;
  }
  assert(m._left && climbed, '南门 A口第 ' + (i+1) + ' 道未沿楼梯/扶梯走到地面');
  assert(k.gates[i].flap.on && !m.ticket && m.trips.length === 1 && m.balance === 98, '单次扣费并关闸');
}
console.log('南门站 A口 4 个闸机通道：刷卡 → 步梯/扶梯 → 街面，通过');

const ctx = new Proxy({ measureText: s => ({ width: s.length * 14 }), createLinearGradient: () => ({ addColorStop() {} }) },
  { get: (o,k) => o[k] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
let count = 0, rays = 0, paths = 0, minHeadroom = Infinity;
const up = new Ray(new Vector3(), new Vector3(0,1,0)), hit = new Vector3();
const a = new Vector3(), b = new Vector3(), c = new Vector3();
for (const st of la.stations) {
  if (st.kind === 'elevated') continue;
  const sw = stationWalk(la, st.id, city), { B, info, atlas } = buildUndergroundStation(la, sw.st);
  const { p, nv } = B.ceil;
  for (const k of sw.kiosks) {
    if (k.closed || k.tower) continue;
    const where = st.name + k.label, F = k.F;
    ++count;
    // 直落站厅的斜井还要避开常规闸机、客服台、售票机和安检设备，不能只测楼梯中段。
    if (k.E.joins.inside) for (const [i,v] of G.lanes.entries()) {
      const gate = k.gates?.[i];
      if (gate) gate.flap.on = false;
      let y = CONC_Y, cur;
      for (let u = pr.aB - 2.2; u < 4.6; u += .08) {
        const s = sw.stand(...F.P(u,v), y, cur);
        assert(s, where + ' 第 ' + (i+1) + ' 道不通 @ ' + u);
        cur = s.cell; y = s.y;
      }
      if (gate) gate.flap.on = true;
      assert(y > 0, where + ' 未到地面');
      paths++;
    }
    // 有脚下地面不等于存在净空。向上射线检测真实顶板，防止大厅吊顶又封住楼梯。
    for (const [v, yAt] of [[-.7, pr.stairY], [1.35, pr.escY]]) {
      for (let u = pr.aB + .12; u < ENT.landA; u += .24) {
        const [x,z] = F.P(u,v), y = yAt(u);
        up.origin.set(x, y, z);
        let d = Infinity;
        for (let j = 0; j < nv * 3; j += 9) {
          if (x < Math.min(p[j], p[j+3], p[j+6]) || x > Math.max(p[j], p[j+3], p[j+6]) ||
              z < Math.min(p[j+2], p[j+5], p[j+8]) || z > Math.max(p[j+2], p[j+5], p[j+8])) continue;
          if (up.intersectTriangle(a.fromArray(p,j), b.fromArray(p,j+3), c.fromArray(p,j+6), false, hit)) d = Math.min(d, hit.y - y);
        }
        assert(d >= 2.4 && Math.abs(y + d - pr.ceilY(u)) < .16, where + ' 斜井顶板净空异常 ' + d + 'm @ ' + u + ', ' + v);
        minHeadroom = Math.min(minHeadroom,d); ++rays;
      }
    }
    for (const sd of [-1, 1]) {
      const [x,z] = F.P(pr.aB + 3, sd * (ENT.w + .09));
      assert(!sw.inside(x, CONC_Y + 1.6, z), where + ' 相机穿入侧墙');
      assert(!sw.stand(x,z,CONC_Y), where + ' 玩家穿入侧墙');
    }
    for (const g of k.gates || []) {
      const model = info.gates[g.idx];
      assert(model && model.u === g.u && model.v === g.v, where + ' 闸机碰撞与模型不符');
    }
  }
  for (const mb of Object.values(B)) mb.free();
  atlas.tex.dispose();
}
assert(count >= 230 && rays > 19000 && paths >= 176);
console.log(paths + ' 条站厅直通楼梯和扶梯路径可达地面');
console.log(count + ' 座斜井，' + rays + ' 个楼梯/扶梯采样，最小实测顶板净空 ' + minHeadroom.toFixed(2) + 'm；侧墙与闸机对齐');
