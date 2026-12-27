// A real vehicle graph with a minimal Canvas2D fixture. Chromium A/B checks the actual glyph pixels.
import assert from 'node:assert/strict';
import { BUS_TYPES, createBusMesh, disposeObject3D } from '../src/vehicles.js';

const calls = { masks: new Set(), workImages: new Set(), reads: 0, writes: 0 };
let fontReady;
const noop = () => {};
const gradient = () => ({ addColorStop: noop });
const image = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
const isSign = c => c.height === 64 && (c.width === 512 || c.width === 256);
globalThis.document = {
  fonts: { load(){return this.ready},ready: new Promise(r => { fontReady = r; }) },
  createElement() {
    const canvas = { width: 0, height: 0, count: 0 };
    const ctx = new Proxy({
      canvas,
      createLinearGradient: gradient, createRadialGradient: gradient,
      measureText: t => ({ width: String(t).length * 12 }),
      createImageData: image,
      fillRect() { if (isSign(canvas)) assert.fail('不要逐点绘制 LED'); },
      getImageData(x, y, w, h) {
        const out = image(w, h);
        if (h === 32 && (w === 128 || w === 256)) {
          assert.equal(canvas.readCPU, true);
          calls.masks.add(canvas);
          calls.reads++;
          // Exercise both thresholds, transparent black, partial and full alpha.
          out.data.set([0,0,0,0, 90,30,5,90, 91,45,2,123, 92,46,40,255, 255,163,26,255]);
          out.data.set([255,66,69,255], out.data.length - 4);
        }
        return out;
      },
      putImageData(im, x, y) {
        if (!isSign(canvas)) return;
        assert.equal(canvas.readCPU, true);
        assert.equal(x, 0); assert.equal(y, 0);
        assert.equal(im.width, canvas.width); assert.equal(im.height, canvas.height);
        calls.workImages.add(im);
        calls.writes++;
        canvas.count++;
        const pix = (col,row) => Array.from(im.data.subarray(4*(row*im.width+col),4*(row*im.width+col+1)));
        assert.deepEqual(pix(0,0), [42,24,4,255]);
        assert.deepEqual(pix(2,0), [42,24,4,255]);
        assert.deepEqual(pix(4,0), [255,66,69,255]);
        assert.deepEqual(pix(6,0), [255,163,26,255]);
        assert.deepEqual(pix(8,0), [255,163,26,255]);
        assert.deepEqual(pix(im.width-2,62), [255,66,69,255]);
        for (const [u,v] of [[1,0],[0,1],[1,1],[im.width-1,63]]) assert.deepEqual(pix(u,v), [8,6,4,255]);
      },
    }, { get: (o,k) => o[k] ?? noop });
    canvas.getContext = (_, options) => { canvas.readCPU ??= !!options?.willReadFrequently; return ctx; };
    return canvas;
  }
};
const long = { lineName:'102路', origin:'市人民医院河畔路西口地铁东站', destination:'临江西站东广场第一公交枢纽' };
const buses = Object.keys(BUS_TYPES).map(k => createBusMesh(k, long));
fontReady();
await document.fonts.ready;
await (await import('../src/bus_display_fonts.js')).prepareBusDisplayFonts();
let parts = 0;
for (const bus of buses) {
  const u = bus.userData;
  const signMaps = [];
  bus.traverse(m => { const t=m.material?.map; if (t?.image && isSign(t.image)) signMaps.push(t); });
  const units = u.type.artic ? 2 : 1;
  parts += units;
  const entries = [...new Set(signMaps)];
  const headPair = entries.filter(t=>signMaps.filter(s=>s===t).length===2);
  const fullSize = entries.filter(t=>t.image.width===512);
  const rears = entries.filter(t=>t.image.width===256);
  assert.equal(headPair.length, 1, bus.name + ': 头侧共用');
  assert.equal(rears.length, 1, bus.name + ': 尾牌独立');
  assert.equal(entries.length, 2 + units, bus.name + ': 头侧/铰接后节侧/尾牌/内屏');
  for (const t of entries) assert.equal(t.image.count, 2, bus.name + ': 初次绘制 + 字体就绪重绘');
  const initialFull = fullSize.map(t=>t.version);
  u.setInnerDisplay('内屏独立');
  const heads = fullSize.filter((t,i)=>t.version===initialFull[i]);
  assert.equal(heads.length, units, bus.name + ': 头侧独立于内屏');
  const serial = heads.map(t=>t.version);
  const check = n => heads.forEach((t,i)=>assert.equal(t.version,serial[i]+n));
  u.updateDisplays(.08); check(0);
  u.updateDisplays(.06); check(1);
  u.updateDisplays(.01); check(1);
  u.setDisplay(long); check(1);
  const oldRear = rears.map(t=>t.version);
  u.setRearStatus('left'); check(1);
  rears.forEach((t,i)=>assert.equal(t.version, oldRear[i]+1));
  u.setRearStatus(null, true); check(1);
  u.setDisplay({off:true}); check(2);
  u.updateDisplays(.3); check(2);
  u.setDisplay(long); check(3);
  u.updateDisplays(.14); check(4);
  // 2003: entering and leaving the intermediate LOD must preserve the
  // live route displays (including both sections of the articulated bus).
  const collect=()=>{const nodes=[];bus.traverseVisible(n=>{if(n.isMesh)nodes.push(n)});return nodes};
  const full=new Set(collect()),parents=new Map([...full].map(n=>[n,n.parent]));
  for(const level of [1,2,1,0,2,0]){
    u.setRoadDetail(level);bus.updateMatrixWorld(true);
    const cur=collect(), signs=cur.filter(m=>isSign(m.material?.map?.image || {}));
    assert.equal(cur.filter(m=>m.name==='farLOD').length,level?units:0,bus.name);
    if(level===1){
      assert(cur.length<full.size,bus.name);
      assert(signs.length>=3,bus.name+': live destination and rear status retained');
    }
    if(level===2)assert.equal(signs.length,0);
    if(level===0){
      assert.equal(cur.length,full.size);
      for(const m of cur)assert(parents.get(m)===m.parent,bus.name+': restored parent');
    }
  }
  disposeObject3D(bus);
}
assert.equal(calls.masks.size, 2);
assert.equal(calls.workImages.size, 2);
assert(calls.reads>0); assert.equal(calls.reads, calls.writes);
console.log('LED mesh OK:', buses.length, 'models,',parts,'units,',calls.writes,'writes, 2 sizes, no per-dot draws.');
