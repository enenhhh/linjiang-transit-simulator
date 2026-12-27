// node tests/perf-metro-visibility.mjs
// 站体与四线区真实网格。逐面复查：视锥接触三角形 AABB 时，绝不能省去该面。
// 这里只统计指定静态组的提交量，不含车、人、门扇和其它区间，不代表整帧 FPS。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildCity } from '../src/city.js';
import { getMetroLayout } from '../src/metro/layout.js';
import { buildUndergroundStation } from '../src/metro/render_station.js';
import { buildSegment, prepLine, SEG } from '../src/metro/render_track.js';
import { emitMat } from '../src/metro/render_util.js';
import { MetroView } from '../src/metro/render.js';
import { cullStaticMesh } from '../src/visible_geometry.js';

const city = buildCity(), LA = getMetroLayout(city);
const ctx = new Proxy({measureText: () => ({ width: 10 })}, { get: (t,k) => t[k] ?? (() => ctx) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const LL = LA.lines.get(10), P = prepLine(LA, LL);
const camera = new THREE.PerspectiveCamera(62, 900/406, .08, 2150);
const box = new THREE.Box3(), p = new THREE.Vector3(), proj = new THREE.Matrix4();
const frame = o => MetroView.prototype.debugView.call({ LA, city }, { lineId:10, ...o });

function meshesOf(group, size) {
  const meshes = [];
  for (const mb of Object.values(group)) {
    if (!mb?.count || !mb.build) continue;
    const mesh = new THREE.Mesh(mb.build(), emitMat()); mb.free();
    cullStaticMesh(mesh, size);
    meshes.push(mesh);
  }
  return meshes;
}
function check(meshes, { pos, look }, label) {
  camera.position.copy(pos); camera.lookAt(look); camera.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  let before = 0, after = 0;
  for (const m of meshes) {
    if (!frustum.intersectsObject(m)) continue;
    const g = m.geometry, attr = g.attributes.position;
    before += attr.count / 3;
    m.onBeforeRender(null, null, camera, g);
    if (!g.index) { after += attr.count / 3; continue; }
    const n = g.drawRange.count, ids = g.index.array;
    after += n / 3;
    let j = 0;
    for (let i = 0; i < attr.count; i += 3) {
      if (j < n && ids[j] === i) {
        assert(ids[j + 1] === i + 1 && ids[j + 2] === i + 2, '三角形顺序改变');
        j += 3; continue;
      }
      box.makeEmpty();
      for (let k = 0; k < 3; k++) box.expandByPoint(p.fromBufferAttribute(attr, i+k));
      assert(!frustum.intersectsBox(box), label + ': 视锥内漏面 ' + i);
    }
    assert.equal(j, n);
  }
  assert(before >= after && after > 0, label);
  console.log(label + ': ' + before + ' → ' + after + ', 漏面 0');
}
for (const name of ['西江','晨光南']) {
  const stationId = city.metro.stations.find(s => s.name === name).id;
  const station = buildUndergroundStation(LA, LA.stationLayout(stationId));
  const meshes = meshesOf(station.B, 12);
  for (const where of ['platform','concourse','stairsTop','stairsBottom']) {
    const view = frame({ stationId, where });
    if (view) check(meshes, view, name + ' ' + where);
  }
  for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); }
  station.atlas.tex.dispose();
}
assert(LL.bypass.length, '10 号线没有越行区');
for (const r of LL.bypass) {
  const s = (r.a+r.b)/2, k = Math.floor(s/SEG);
  const meshes = meshesOf(buildSegment(LA,P,k,{glyphUV:()=>[0,0,1,1]}).G, 18);
  for (const back of [false,true]) {
    const view = frame({ stationId: LL.stations[0].id, where:'tunnel', s, back });
    check(meshes, view, '四线区 ' + k + (back ? ' 反向' : ' 正向'));
  }
  for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); }
}
