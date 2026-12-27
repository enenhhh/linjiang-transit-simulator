// 合并车辆并线策略之后运行，也可指定独立策略模块：
// node tests/road-network-joint.mjs [--traffic=/path/to/road-policy/src/traffic.js]
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { buildCity } from '../src/city.js';
import { SignalSystem } from '../src/signals.js';
import { defaults } from '../src/settings.js';

const override = process.argv.find(a => a.startsWith('--traffic='))?.slice('--traffic='.length);
const { Traffic } = await import(override ? pathToFileURL(resolve(override)) : new URL('../src/traffic.js', import.meta.url));
const city = buildCity(), signals = new SignalSystem(city);
const init = { ...signals.nodes.get(90) };
let complete = 0, latest = 0;
for (const name of ['1路', '23路', '70路']) {
  const line = city.lines.find(o => o.name === name), rev = line.stopsBack.includes(39);
  for (const delay of [0, 8, 20]) for (const setback of [0, 2, 3]) for (let phase = 0; phase < 8; phase++) {
    const label = [name, delay, setback, phase].join('/');
    signals.nodes.set(90, { ...init }); // 不继承上一组的公交优先延时
    signals.time = init.cycle * phase / 8;
    const t = new Traffic(null, city, signals, { ...defaults });
    const g = t._routeGeo(line.id, rev), k = g.stopAt.findIndex(v => v.stopId === 39);
    const J = g.lines.find(v => v.node === 90 && v.edge === 453), e = city.edges[J.edge];
    const b = t._addBus(line, rev, g.stopAt[k].s - setback);
    b.stopIdx = k; b.curStop = 39; b.state = 'closing'; b.doorT = 0;
    // 车门关闭时，相邻车道有一辆静止出租车，比公交前移 2 m。
    if (delay) t.extraObstacles.push({ kind: 'taxi', len: 4.6, wid: 1.8,
      ...city.laneCenter(e, J.dirIn, 1, city.usableLength(e) - (J.s - b.s) + 2) });
    const dt = 1 / 30;
    let entered = false, done = false;
    for (let i = 1; i <= 240 * 30; i++) {
      t.time += dt; t._dt = dt; signals.update(dt);
      if (t.time >= delay) t.extraObstacles.length = 0;
      t._rebuildHash(null);
      const offset = b.laneOffset, v = b.v;
      t._updateBus(b, dt, {});
      if (v <= 0.05 && b.v <= 0.05) assert(Math.abs(offset - b.laneOffset) <= 0.002, '停车横移 ' + label);
      if (t.time < delay) assert(b.laneOffset >= -1.5, '邻车尚未离开 ' + label);
      if (!entered && b.s + b.len / 2 >= J.s) {
        entered = true;
        assert.notEqual(signals.rawState(J.node, J.edge).color, 'red', '闯红灯 ' + label);
        assert(Math.abs(b.laneOffset - J.offIn) <= 1, '未完成并线 ' + label);
      }
      if (b.s - b.len / 2 >= J.sExit) {
        assert(entered);
        done = true; latest = Math.max(latest, i * dt); complete++;
        break;
      }
    }
    assert(done, '未清空出口 ' + label);
  }
}
assert.equal(complete, 216);
console.log('road/network + lane policy:', { complete, latestSeconds: +latest.toFixed(2) });
