import assert from 'node:assert/strict';
import { World } from '../src/world.js';
import { arrivalBoardAtlas } from '../src/city_tex.js';

// Stable tie order, a stationary frame without a second scan, camera movement
// before flush, supersession and streaming out while a snapshot is in flight.
{
  let reads = 0;
  const calls = [], xs = [30, -30, 100, 240, 450, 570, 675, 900, 1200, 1350];
  const atlases = xs.map(x => ({ stops: [{ get x() { reads++; return x; }, z: 0 }],
    update: s => calls.push([s, x]) }));
  const w = Object.assign(Object.create(World.prototype), {
    target: { x: 0, z: 0 }, arrivalBoardAtlases: new Set(atlases)
  });
  w.beginVisualFrame(); w.updateArrivalBoards(1); w.finishVisualFrame();
  assert.deepEqual(calls, [[1,-30],[1,30],[1,100]]);
  w.beginVisualFrame(); w.finishVisualFrame();
  assert.equal(reads, xs.length);
  w.beginVisualFrame(); w.updateArrivalBoards(2); w.target.x = 1300;
  w.arrivalBoardAtlases.delete(atlases[9]); w.finishVisualFrame();
  assert.deepEqual(calls.slice(-2), [[2,1200],[2,900]]);
  for (let n = 0; n < 4; ++n) { w.beginVisualFrame(); w.finishVisualFrame(); }
  assert.equal(w._boardQueue, null);
  assert.equal(calls.filter(([s]) => s === 1).length, 5);
  assert.deepEqual(calls.slice(5).map(([,x]) => x), [1200,900,675,570,450,240,100,30,-30]);
}

// The safety pass and the actual paint must use the very same fitted font.
// Simulate late font changes, missing bounds and partial/whole-cell repaints.
{
  const prior = globalThis.document, labels = [];
  let measured = 0, wide = false, safe = true;
  const ctx = {
    fillRect() {}, beginPath() {}, roundRect() {}, fill() {},
    createLinearGradient() { return { addColorStop() {} }; },
    measureText(text) {
      ++measured;
      const width = wide && text === 'L1' ? 100 : 1;
      return safe ? { width, actualBoundingBoxAscent: 3, actualBoundingBoxDescent: 2 } : { width };
    },
    fillText(text) { labels.push([text, this.font]); }
  };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try {
    const lines = [0,1,2,3].map(id => ({ id, name: 'L'+id, stops: [0,1] }));
    const st = { id: 0, name: '站', lines: [0,1,2,3] };
    const snap = { tod: 8, arrivals: new Map([[0, [65,15,15,75].map((eta,lineId) => ({ eta,lineId }))]]) };
    const atlas = arrivalBoardAtlas([st], lines, null, snap), texture = atlas.textures[0];
    const version = texture.version, names = () => labels.map(([s]) => s).filter(s => /^L/.test(s));
    assert.deepEqual(names(), ['L1','L2','L0']);
    assert.equal(measured, 12); // three headers, nine row labels, no repeated fit
    labels.length = measured = 0;
    snap.arrivals.get(0)[0].eta = 64;
    atlas.update(snap);
    assert.equal(measured, 0); assert.equal(texture.version, version);
    wide = true; snap.weather = 'rain'; atlas.update(snap);
    assert.equal(texture.version, version+1);
    assert(!labels.some(([s]) => s === '站'));
    assert.match(labels.find(([s]) => s === 'L1')[1], /^800 7px /);
    labels.length = 0; safe = false; snap.tod = 9; atlas.update(snap);
    assert(labels.some(([s]) => s === '站'));
    assert.deepEqual(names(), ['L1','L2','L0']);
    labels.length = 0; snap.arrivals.clear(); snap.tod = 1; atlas.update(snap);
    assert.deepEqual(names(), []);
    assert(labels.some(([s]) => s === '当前暂无班次'));
    atlas.dispose();
  } finally { globalThis.document = prior; }
}
