// node tests/metro-psd.test.mjs — 对照实际运行路径、站台 PIS、画到图集上的文字和箭头，以及最终网格的 UV。
// 不是用「岛式就左、侧式就右」反推期望值；终点站的两条始发股道会打破这条规则。
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { buildElevatedStation, buildUndergroundStation } from '../src/metro/render_station.js';
import { PY } from '../src/metro/render_util.js';

const city = buildCity(), ops = new MetroOps(city, { timeOfDay: 8, trains: false }), LA = ops.layout;
const camera = new PerspectiveCamera(55, 2, .05, 300);
// 以像素而非初始 UV 记录图集分块；大型换乘站可能在绘制后扩高图集并重排 V。
const key = (x, y) => Math.round(x) + ':' + Math.round(y);
const plates = new Map();
let tile, depth = 0;
const ctx = new Proxy({
  save() { depth++; }, restore() { depth--; },
  rect(x, y, w, h) {
    if (depth === 1) {
      tile = { words: [], rotations: [] };
      plates.set(key(x, y + h), tile);
    }
  },
  measureText: t => ({ width: t.length * 28 }),
  fillText: text => tile.words.push(text),
  rotate: angle => tile.rotations.push(angle),
  createLinearGradient: () => ({ addColorStop() {} }),
}, { get: (obj, k) => obj[k] ?? (() => {}) });
const prior = globalThis.document;
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const headers = new Map(), faces = new Map(), samples = new Map();
let tracks = 0, count = 0, suspended = 0;
try {
  for (const S of city.metro.stations) {
    assert([...S.name].every(c => PY[c]), S.name + ' 拼音缺字');
    plates.clear();
    const build = S.kind === 'elevated' ? buildElevatedStation : buildUndergroundStation;
    const { B, atlas, per, info } = build(LA, LA.stationLayout(S.id));
    const service = ops.stationPlatformInfo(S.id), mb = B.sign;
    for (let i = 0; i < mb.nv; i += 6) {
      // 从实际三角形找左下、右下顶点，检查正面看到的文字不是镜像。
      const verts = Array.from({ length: 6 }, (_, j) => i + j);
      const u = Math.min(...verts.map(j => mb.u[j * 2])), v = Math.min(...verts.map(j => mb.u[j * 2 + 1]));
      const art = plates.get(key(u * atlas.W, (1 - v) * atlas.H));
      if (!art?.words.some(t => t.startsWith('开往 '))) continue;
      assert(verts.every(j => mb.u[j * 2 + 1] >= 0 && mb.u[j * 2 + 1] <= 1), S.name + ' 方向牌超出图集');
      const point = j => new Vector3().fromArray(mb.p, j * 3);
      const a = point(verts.find(j => mb.u[j * 2] === u && mb.u[j * 2 + 1] === v));
      const b = point(verts.find(j => mb.u[j * 2] > u && mb.u[j * 2 + 1] === v));
      const mid = a.clone().lerp(b, .5), n = new Vector3().fromArray(mb.n, i * 3);
      const [badge, toward, , next] = art.words, line = Number(badge), F = per[line].F;
      const local = F.L(mid.x, mid.z), central = Math.abs(local.v) < 1;
      const tr = (central ? n.x * F.rx + n.z * F.rz : local.v) > 0 ? '+' : '-';
      const label = S.name + '/' + line + '/' + tr;
      const svc = service.find(o => o.lineId === line && o.track === tr);
      const path = LA.tripPath(line, svc.dir, tr, tr);
      const k = path.stops.findIndex(o => o.stationId === S.id && o.track === tr);
      assert(k >= 0 && path.stops[k + 1], label + ' 缺少实际发车路径');
      assert.equal(toward, '开往 ' + svc.toward, label);
      const localNext = city.metro.stations[path.stops[k + 1].stationId].name;
      if (line === 10 && LA.lines.get(line).fastStops.has(S.id)) {
        const express = LA.tripPath(line, svc.dir, tr, tr, {express:true});
        const ix = express.stops.findIndex(o => o.stationId === S.id);
        assert(ix >= 0 && express.stops[ix + 1],label);
        assert.equal(next, '普通车下一站  ' + localNext, label);
        assert.equal(art.words[5], '快车下一站  ' + city.metro.stations[express.stops[ix + 1].stationId].name,label);
      } else assert.equal(next, '下一站  ' + localNext, label);
      // 正面实际观察视角，沿列车行进路径推进 20 cm，再把两位置投到画面。
      const P = path.stops[k].platform, T = LA.lines.get(line).tracks[tr];
      const d = path.distOf(T.elem, P.s + local.u);
      assert.notEqual(d, null, label);
      const pos = offset => { const p = path.pointAt(d + offset); return new Vector3(p.x, P.y + 1.3, p.z); };
      camera.position.copy(mid).addScaledVector(n, 3.5); camera.position.y = P.y + 1.65;
      camera.lookAt(mid); camera.updateMatrixWorld();
      assert(a.clone().project(camera).x < b.clone().project(camera).x, label + ' 镜像文字');
      // 看中间吊牌时列车在相机背后。把实测的运行方向平移到牌面，再投影，避免背面透视倒置。
      const dx = central ? mid.clone().add(pos(.2).sub(pos(0))).project(camera).x - mid.clone().project(camera).x
        : pos(.2).project(camera).x - pos(0).project(camera).x;
      assert.deepEqual(art.rotations, [Math.sign(dx) * Math.PI / 2], label + (central ? ' 吊牌' : ' 门头') + ' 箭头和列车运动相反');
      if (central) {
        const pair = label.slice(0, -1) + Math.round(local.u);
        if (!faces.has(pair)) faces.set(pair, new Set());
        faces.get(pair).add(tr); suspended++;
      } else {
        const inward = n.x * F.rx + n.z * F.rz;
        assert(inward * P.side > .95, label + ' 方向牌背对候车区');
        if (!headers.has(label)) headers.set(label, []);
        headers.get(label).push([local.u, a.distanceTo(b)]);
        samples.set(label, Math.sign(dx) > 0 ? '→' : '←'); count++;
      }
    }
    for (const { lineId, track, leaves } of info.psd) {
      const label = S.name + '/' + lineId + '/' + track;
      const row = headers.get(label).sort((a, b) => a[0] - b[0]);
      assert.equal(row.length, leaves.length + 1, label + ' 固定扇应各有一块牌');
      row.forEach(([x, w], i) => {
        if (i) assert(x - row[i - 1][0] > (w + row[i - 1][1]) / 2, label + ' 相邻牌面相压');
      });
      tracks++;
    }
    for (const mb of Object.values(B)) mb.free();
    if (S.lines.includes(10)) {
      const displays = info.pis.filter(o => o.lineId === 10);
      assert.equal(displays.length,2,S.name+' 两股道应有独立的到站画面');
      for (const {track,quads} of displays) {
        assert(quads.count >= 24 && quads.count % 12 === 0,S.name+'/'+track+' 至少两块双面到站屏');
      }
    }
    for (const pis of info.pis) pis.quads.free();
    atlas.tex.dispose();
  }
  assert(suspended > 0);
  for (const [where, pair] of faces) assert.equal(pair.size, 2, where + ' 缺少背面');
  for (const name of ['南门/2', '空港新城/4', '机场/4', '北环/2']) console.log(name, samples.get(name + '/+'), samples.get(name + '/-'));
  console.log(city.metro.stations.length, 'stations,', tracks, 'tracks,', count, 'PSD signs,', suspended, 'hanging faces: OK');
} finally {
  globalThis.document = prior;
}
