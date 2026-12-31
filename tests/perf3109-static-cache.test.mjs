// Static pass contracts: stable GPU attribute, independent views, material invalidation and empty views.
import assert from 'node:assert/strict';
import * as T from 'three';
import {GeoBuilder} from '../src/city_geo.js';
import {cullStaticMesh} from '../src/visible_geometry.js';

const builder = new GeoBuilder();
for (let i=0; i<600; ++i) {
  builder.box((i%30-15)*12, 0, (Math.floor(i/30)-10)*12, 7, 9+i%18, 8, .05*(i%7), [1,.8,.7]);
}
const source = builder.build();
assert.equal(source.attributes.position.count, 6000*3);
const main = new T.PerspectiveCamera(66, 1.8, .1, 1600);
const mirror = new T.PerspectiveCamera(35, 3, .3, 160);
const shadow = new T.OrthographicCamera(-75,75,75,-75,1,1000);
function point(cam,x,y,z) { cam.position.set(x,y,z); cam.lookAt(0,8,0); cam.updateMatrixWorld(); }
point(shadow, 130,210,50); point(mirror, 15,4,-106);
function indices(mesh, camera) {
  if (camera === shadow) mesh.onBeforeShadow(null,mesh,main,shadow);
  else mesh.onBeforeRender(null,null,camera);
  const g = mesh.geometry;
  assert.equal(g.drawRange.start,0);
  assert.ok(g.drawRange.count <= g.index.count);
  return g.index.array.slice(0,g.drawRange.count);
}
for (const Material of [T.MeshStandardMaterial, T.MeshBasicMaterial]) {
  const make = side => {
    const mesh = new T.Mesh(source.clone(), new Material({side}));
    cullStaticMesh(mesh,20,true);
    return mesh;
  };
  const mesh = make(T.FrontSide), geo = mesh.geometry, index = geo.index, array = index.array;
  for (const pos of [[0,42,420], [0,44,36], [-125,55,40], [90,65,-185]]) {
    point(main,...pos);
    const front = indices(mesh,main), version = index.version;
    assert.ok(front.length > 0);
    assert.deepEqual(indices(mesh,main),front);
    assert.equal(index.version,version,'repeat view uploaded an unchanged prefix');
    assert.ok(indices(mesh,mirror).length > 0);
    assert.ok(indices(mesh,shadow).length > 0);
    assert.deepEqual(indices(mesh,main),front,'mirror/shadow polluted main');
    for (const side of [T.DoubleSide, T.FrontSide]) {
      mesh.material.side = side;
      const expected = indices(make(side),main);
      assert.deepEqual(indices(mesh,main),expected,'material side change at rest');
      if (Material === T.MeshStandardMaterial && side === T.DoubleSide) assert.ok(expected.length > front.length);
    }
    main.rotation.set(Math.PI/2,0,0); main.updateMatrixWorld();
    assert.equal(indices(mesh,main).length,0);
    // Exercise a newly allocated slot whose very first selection is empty.
    const empty = main.clone(); empty.updateMatrixWorld();
    assert.equal(indices(mesh,empty).length,0);
    point(main,...pos);
    assert.deepEqual(indices(mesh,main), front,'empty pass or eviction changed a fixed view');
    assert.equal(geo.index,index); assert.equal(geo.index.array,array);
  }
  // All boxes are in view. A sub-metre translation changes VP, not the span set.
  point(main,0,42,420);
  const first = indices(mesh,main), version = index.version;
  main.position.x += .25; main.updateMatrixWorld();
  assert.deepEqual(indices(mesh,main),first);
  assert.equal(index.version,version,'unchanged spans and sub-threshold eye motion should reuse');
}

console.log('Static cache: repeated views, camera slot restoration and eviction, 2 materials, 4 poses, empty views and 3m face guard passed');
