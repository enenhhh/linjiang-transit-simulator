// Compare the exact one-argument path and the padded camera path using independent buffers.
import assert from 'node:assert/strict';
import * as T from 'three';
import { localFrustum, skyStream } from '../src/visible_geometry.js';

const count = 200, root = new T.Group();
root.position.set(3300, 5, -2700); root.rotation.y = .19;
function tile() {
  const mesh = new T.InstancedMesh(new T.BoxGeometry().translate(0,.5,0), new T.MeshBasicMaterial(), count);
  for (let i=0; i<count; ++i) {
    const x = (i%20-9.5)*44, z = (Math.floor(i/20)-4.5)*58;
    mesh.setMatrixAt(i, new T.Matrix4().makeScale(9, 20+i%29, 11).setPosition(x,0,z));
    mesh.setColorAt(i, new T.Color(i+1,0,0));
  }
  mesh.computeBoundingSphere(); root.add(mesh);
  return {mesh, stream:skyStream(mesh)};
}
const a = tile(), b = tile(), original = b.mesh.instanceMatrix.array.slice();
root.updateMatrixWorld();
const main = new T.PerspectiveCamera(60,1.7,.2,440);
const rear = new T.PerspectiveCamera(45,2.5,.2,350);
function move(cam,i) {
  const sign = cam === main ? 1 : -1;
  cam.position.set((i-90)*.32, 5, sign*78).applyMatrix4(root.matrixWorld);
  cam.rotation.y = root.rotation.y + (sign===1 ? 0 : Math.PI) + .32*Math.sin(i*.012);
  cam.updateMatrixWorld();
}
function ids({mesh}) {
  return Array.from({length:mesh.count}, (_,k)=>Math.round(mesh.instanceColor.getX(k))-1);
}
let passes=0, exactCount=0, submitted=0;
function compare(cam) {
  const view = localFrustum(cam, root);
  assert.ok(view.intersectsSphere(a.mesh.boundingSphere));
  a.stream.select(view); b.stream.select(view,cam);
  const exact = ids(a), got = ids(b), visible = new Set(got);
  assert.ok(exact.length > 0);
  assert.deepEqual(got,exact,`current frustum exact candidates pass ${passes}`);
  for (let k=0;k<got.length;++k) {
    const i=got[k];
    assert.ok(!k || i>got[k-1]); assert.equal(b.stream.enabled[i],1);
    const matrix = b.mesh.instanceMatrix.array;
    assert.equal(matrix[k*16+12],original[i*16+12]);
    assert.equal(matrix[k*16+14],original[i*16+14]);
  }
  passes++; exactCount+=exact.length; submitted+=got.length; return got;
}

// Observe the real six copies, rather than independently assuming the sign of the margin.
move(main,0);
const view = localFrustum(main,root), padded=[], copy=T.Plane.prototype.copy;
try {
  T.Plane.prototype.copy = function(p) {
    const i=view.planes.indexOf(p); if (i>=0) padded[i]=this;
    return copy.call(this,p);
  };
  b.stream.select(view,main);
} finally { T.Plane.prototype.copy=copy; }
const inverse = new T.Matrix4().multiplyMatrices(main.projectionMatrix,main.matrixWorldInverse).multiply(root.matrixWorld).invert();
assert.equal(padded.length,6);
for (let i=0;i<6;++i) {
  const p=view.planes[i], q=padded[i];
  assert.ok(Math.abs(p.normal.dot(q.normal)-1)<1e-12);
  assert.equal(q.constant,p.constant+4);
  for (const x of [-.9,0,.9]) for (const y of [-.9,0,.9]) for (const z of [-.9,0,.9]) {
    const v=new T.Vector3(x,y,z).applyMatrix4(inverse);
    assert.ok(p.distanceToPoint(v)>=0 && q.distanceToPoint(v)>=p.distanceToPoint(v));
  }
}
for (let i=0; i<200; ++i) {
  if (i===103) { root.position.x+=22; root.rotation.y-=.13; root.updateMatrixWorld(); }
  const cam = i%2 ? rear : main; move(cam,i); compare(cam);
}
const stable = compare(main), version = b.mesh.instanceMatrix.version;
for (let k=0;k<10;++k) assert.deepEqual(compare(main),stable);
assert.equal(b.mesh.instanceMatrix.version,version);
const j = ids(a)[0];
for (const item of [a,b]) item.stream.enabled[j]=0;
assert.ok(!compare(main).includes(j));
// Also warm a new camera with the building already hidden. Unloading a block
// must re-enable it even if neither VP nor the padded frustum has changed.
const cold = main.clone(); cold.updateMatrixWorld();
assert.ok(!compare(cold).includes(j));
for (const item of [a,b]) item.stream.enabled[j]=1;
assert.ok(compare(cold).includes(j));
assert.deepEqual(compare(main),stable);
const ortho = new T.OrthographicCamera(-190,190,110,-110,.1,390);
move(ortho,56); compare(ortho);
for (let i=0;i<9;++i) compare(main.clone());
assert.ok(compare(main).includes(j));
console.log(JSON.stringify({instances:count,movingFrames:200,passes,exactCount,submitted,missed:0,maskRestored:true}));
