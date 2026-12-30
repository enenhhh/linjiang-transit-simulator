import assert from 'node:assert/strict';
import * as T from 'three';
import { buildTrolleyWires } from '../src/trolley.js';
import { freezeStaticNetwork } from '../src/static_network.js';

const route = {points: [0, 125, 720].map(s => ({x: 80, z: 50+s, y: 0, s}))};
const wires = buildTrolleyWires({lines: [{trolley: true}], edges: [], routeGeometry: () => route});
const pole = wires.children.flatMap(g => g.children).find(m => m.castShadow && m.isInstancedMesh);
assert.ok(pole);
const attr = pole.instanceMatrix, data = attr.array.slice();
const metro = new T.Group(); metro.name = 'metroPermanent';
const tile = new T.Group(), detail = new T.Mesh();
metro.add(tile); tile.add(detail);
detail.matrixAutoUpdate = false; detail.matrix.makeTranslation(1, 2, 3);

for (const [root, leaf] of [[wires, pole], [metro, detail]]) {
  const scene = new T.Scene(), parent = new T.Group();
  scene.add(parent); parent.add(root); parent.position.set(2000, 6, -1000);
  const original = root.updateMatrixWorld, visit = leaf.updateMatrixWorld;
  let visits = 0;
  leaf.updateMatrixWorld = function(force) { visits++; visit.call(this, force); };
  const restore = freezeStaticNetwork(root);
  assert.equal(typeof restore, 'function');
  assert.equal(freezeStaticNetwork(root), undefined); // no stacked wrappers
  function frame(expected) {
    scene.updateMatrixWorld(true);
    assert.equal(visits, expected);
    root.traverse(o => assert.deepEqual(o.matrixWorld.elements,
      new T.Matrix4().multiplyMatrices(o.parent.matrixWorld, o.matrix).elements));
  }
  frame(1);
  leaf.parent.visible = false; frame(1);
  parent.rotation.y = .73; frame(2);
  leaf.parent.visible = true; frame(2);
  root.position.z = 9; frame(3);
  parent.position.x += 15;
  leaf.getWorldPosition(new T.Vector3()); // a partial query before the parent moves back
  parent.position.x -= 15; frame(4); frame(4);
  if (root === wires) {
    attr.needsUpdate = true; const version = attr.version;
    root.userData.update(1e5, 1e5); frame(4); assert.equal(pole.parent.visible, false);
    root.userData.update(80, 50); frame(4); assert.equal(pole.parent.visible, true);
    assert.equal(pole.castShadow, true); assert.equal(pole.instanceMatrix, attr);
    assert.equal(attr.version, version); assert.deepEqual(attr.array, data);
    restore(); assert.equal(root.updateMatrixWorld, original);
    leaf.position.y = 8; frame(5);
  } else {
    const replacement = new T.Mesh();
    tile.remove(leaf); tile.add(replacement); // same child count, nested change
    assert.equal(root.updateMatrixWorld, original);
    replacement.position.x = 10; frame(4);
    replacement.position.x = 20; frame(4);
    freezeStaticNetwork(root); replacement.add(new T.Group());
    assert.equal(root.updateMatrixWorld, original);
  }
}
assert.equal(freezeStaticNetwork(new T.Group()), undefined);
assert.equal(freezeStaticNetwork(null), undefined);
console.log('PASS static network matrices, visibility, instance data and structural fallback');
