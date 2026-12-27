import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { visitSites } from '../src/explore/visit_sites.js';
import { buildFloor, disposeModel } from '../src/explore/visit_interior.js';
import { buildLift } from '../src/explore/visit_lift_model.js';

// 逐层生成并释放模型。Node 没有浏览器画布，文字面板另由浏览器测试覆盖。
const sites = visitSites(buildCity());
assert.equal(sites.length, 17);
assert.equal(sites.find((s) => s.id === 'spire').levels.length, 108);
let floors = 0,
  lifts = 0,
  vertices = 0;
function check(root, label) {
  let count = 0;
  root.traverse((node) => {
    const positions = node.geometry?.getAttribute('position');
    if (!positions) return;
    count += positions.count;
    assert(positions.array.every(Number.isFinite), label);
  });
  assert(count > 0, label);
  vertices += count;
  disposeModel(root);
}
for (const site of sites) {
  const point = site.local(site.point(2, 3));
  assert(Math.abs(point.x - 2) < 1e-6 && Math.abs(point.z - 3) < 1e-6, site.name);
  if (!site.wood) {
    const car = buildLift(site, 0);
    car.userData.setOpen(1);
    car.userData.setOpen(0);
    check(car, site.name);
    lifts++;
  }
  let last = -Infinity;
  for (const [index, [label, height]] of site.levels.entries()) {
    assert(height > last, site.name);
    last = height;
    const plan = buildFloor(site, index);
    assert.equal(plan.h, height);
    assert.equal(!!plan.doors, !site.wood);
    check(plan.root, site.name + ' ' + label);
    floors++;
  }
}
console.log('逐层模型检查通过', { sites: sites.length, floors, lifts, vertices });
