// 单张全城网格只需一次 draw call，但即使后视镜只看 120 m 也会提交全城的顶点。
// 不动顶点/材质/三角形顺序，对空间连续的原始三角形串做保守视锥裁剪。
// 每个 pass 用自己的相机（包括阴影相机），不按距离/屏幕尺寸猜测可见性。
import * as THREE from 'three';
import { VehicleBatches } from './vehicle_batches.js';
import { guardedLights } from './local_lights.js';

const projection = new THREE.Matrix4(), frustum = new THREE.Frustum();
export function localFrustum(camera, root) {
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(root.matrixWorld);
  return frustum.setFromProjectionMatrix(projection);
}

// 按生成顺序分组；相邻道路可能相隔很远，不能简单地每 N 个三角形分一组。
// 边界额外放宽 25 cm，保留高坐标下 GPU 单精度投影的擦边三角形。
function* spansOfSteps(position,size,limit,staged){
  const p = position.array, spans = [];
  let start = 0;
  while (start < p.length) {
    if(staged&&spans.length&&spans.length%512===0)yield;
    let end = start, x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const last = Math.min(p.length, start + 9 * limit);
    while (end < last) {
      const a = Math.min(x0, p[end], p[end + 3], p[end + 6]);
      const b = Math.max(x1, p[end], p[end + 3], p[end + 6]);
      const c = Math.min(z0, p[end + 2], p[end + 5], p[end + 8]);
      const d = Math.max(z1, p[end + 2], p[end + 5], p[end + 8]);
      // 一个跨区的三角形（长桥、大片平地等）必须完整保留。
      if (end > start && (b - a > size || d - c > size)) break;
      x0 = a; x1 = b; z0 = c; z1 = d;
      y0 = Math.min(y0, p[end + 1], p[end + 4], p[end + 7]);
      y1 = Math.max(y1, p[end + 1], p[end + 4], p[end + 7]);
      end += 9;
    }
    spans.push(start / 3, end / 3, x0 - .25, y0 - .25, z0 - .25, x1 + .25, y1 + .25, z1 + .25);
    start = end;
  }
  return new Float32Array(spans);
}

// AABB 与六个半空间：相机或太阳看不到整段时才可剔除。
function intersects(planes, spans, offset) {
  for (let j = 0; j < 6; j++) {
    const p = planes[j], n = p.normal;
    if (n.x * spans[offset + (n.x > 0 ? 5 : 2)] +
        n.y * spans[offset + (n.y > 0 ? 6 : 3)] +
        n.z * spans[offset + (n.z > 0 ? 7 : 4)] + p.constant < 0) return false;
  }
  return true;
}

// Exact AABB broad phase for the existing static-geometry spans and skyline
// instance boxes. A spatial median tree only skips whole subtrees whose box
// is already outside a frustum plane. Leaves use the same test as before.
// The final ordinal sort preserves triangle / instance order for depth ties.
// Build once; no geometry, shading or visibility-distance changes.
export function spanSelector(spans, cutoff = 192) {
  const gen=spanSelectorSteps(spans,cutoff,false);for(;;){const r=gen.next();if(r.done)return r.value;}
}
function* spanSelectorSteps(spans,cutoff,staged){
  const count = spans.length / 8;
  const selected = new Uint32Array(count);
  const order = count >= cutoff ? Uint32Array.from({length:count}, (_,i)=>i) : null;
  let root = null;
  if (order) {
    const build = function*(lo,hi){
      let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
      for(let i=lo;i<hi;i++){
        if(staged&&i>lo&&(i-lo)%2048===0)yield;
        const j=order[i]*8;
        if(spans[j+2]<x0)x0=spans[j+2]; if(spans[j+3]<y0)y0=spans[j+3]; if(spans[j+4]<z0)z0=spans[j+4];
        if(spans[j+5]>x1)x1=spans[j+5]; if(spans[j+6]>y1)y1=spans[j+6]; if(spans[j+7]>z1)z1=spans[j+7];
      }
      const box = [0,0,x0,y0,z0,x1,y1,z1], node={box,lo,hi,left:null,right:null};
      if(hi-lo>24){
        const ax = x1-x0 >= z1-z0 ? (x1-x0>=y1-y0?2:3) : (z1-z0>=y1-y0?4:3);
        order.subarray(lo,hi).sort((a,b)=>
          spans[a*8+ax]+spans[a*8+ax+3]-spans[b*8+ax]-spans[b*8+ax+3]||a-b);
        const mid=(lo+hi)>>1;if(staged&&hi-lo>512)yield;
        node.left=yield* build(lo,mid);node.right=yield* build(mid,hi);
      }
      return node;
    };
    root=yield* build(0,count);
  }
  // Fully-contained nodes can copy their ordinals directly; no leaf
  // plane tests are needed. This prevents a regression when the camera
  // sees a whole small block. Keep a sparse sort for distant city meshes
  // and use a linear ordinal bitmap for densely visible sets.
  const marks=order?new Uint8Array(count):null;
  let planes=null,n=0;
  const visit=node=>{
    if(!intersects(planes,node.box,0))return;
    if(node.left){
      let inside=true,b=node.box;
      for(let j=0;j<6;j++){
        const p=planes[j],v=p.normal;
        if(v.x*b[v.x>0?2:5]+v.y*b[v.y>0?3:6]+v.z*b[v.z>0?4:7]+p.constant<0){inside=false;break}
      }
      if(inside){
        selected.set(order.subarray(node.lo,node.hi),n);n+=node.hi-node.lo;return;
      }
      visit(node.left);visit(node.right);return
    }
    for(let i=node.lo;i<node.hi;i++){
      const id=order[i];
      if(intersects(planes,spans,id*8))selected[n++]=id;
    }
  };
  return viewPlanes=>{
    planes=viewPlanes;n=0;
    if(root)visit(root);
    else for(let i=0;i<count;i++)if(intersects(planes,spans,i*8))selected[n++]=i;
    const result=selected.subarray(0,n);
    if(root&&n>1){
      if(n>count*.25){
        for(let i=0;i<n;i++)marks[selected[i]]=1;
        let j=0;
        for(let i=0;i<count;i++)if(marks[i]){selected[j++]=i;marks[i]=0}
      }else result.sort();
    }
    return result;
  };
}

export function uploadPrefix(attr, count) {
  if (!count) return;
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, count);
  attr.needsUpdate = true;
}

// GeoBuilder / MB 的四边形以 ABC ACD 或 ACB ADC 写入，两个角完全重复。
// 只复用位置、法线、颜色、UV、发光类别等所有属性相等的角，绝不合并接缝。
// 整体仍以原始三角形序号做视锥裁剪，映射只在建区块时生成一次。
function compactCorners(geo, exactBits=false) {
  const gen=compactCornersSteps(geo,exactBits,false);for(;;){const r=gen.next();if(r.done)return r.value;}
}
function* compactCornersSteps(geo,exactBits,staged){
  const attrs = Object.values(geo.attributes), count = geo.attributes.position.count;
  if (!geo.attributes.normal || Object.keys(geo.morphAttributes).length ||
      attrs.some(a => a.isInterleavedBufferAttribute || a.count !== count || !(a.array instanceof Float32Array))) return null;
  const order = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
  const cmp=exactBits ? attrs.map(x=>({itemSize:x.itemSize,array:new Uint32Array(x.array.buffer,x.array.byteOffset,x.array.length)})) : attrs;
  const same = (a,b) => {
    for (let j = 0; j < attrs.length; j++) {
      const { array, itemSize } = cmp[j];
      for (let k = 0; k < itemSize; k++) if (array[a * itemSize + k] !== array[b * itemSize + k]) return false;
    }
    return true;
  };
  let n=0,last=0;
  for (let i=0;i<count;){
    if(staged&&i-last>=4096){yield;last=i;}
    order[i++] = n++; order[i++] = n++; order[i++] = n++;
    if (i < count && same(i - 3, i)) {
      order[i] = order[i - 3];
      order[i + 1] = same(i - 1, i + 1) ? order[i - 1] : n++;
      order[i + 2] = same(i - 2, i + 2) ? order[i - 2] : n++;
      i += 3;
    }
  }
  if (n > count * .95) return null;
  for (const a of attrs) {
    const { array, itemSize } = a, result = new Float32Array(n * itemSize);
    for (let i=0,dst=0;i<count;i++){
      if(staged&&i&&i%4096===0)yield;
      if(order[i]===dst){
      for (let k = 0; k < itemSize; k++) result[dst * itemSize + k] = array[i * itemSize + k];
      dst++;
    }}
    a.array = result; a.count = n;
  }
  return order;
}

// 不用材质法线（可能平滑过），在原始 Float32 坐标上求面朝向。只省去本来就会被
// WebGL 剔除的背面；相机距平面不足 4 m 的擦边面全部保留，可复用 3 m 内的结果。
function backFacing(p, a, b, c, eye) {
  a *= 3; b *= 3; c *= 3;
  const ux = p[b] - p[a], uy = p[b+1] - p[a+1], uz = p[b+2] - p[a+2];
  const vx = p[c] - p[a], vy = p[c+1] - p[a+1], vz = p[c+2] - p[a+2];
  const x = uy*vz - uz*vy, y = uz*vx - ux*vz, z = ux*vy - uy*vx;
  const d = x*(eye.x - p[a]) + y*(eye.y - p[a+1]) + z*(eye.z - p[a+2]);
  return d < 0 && d*d > 16*(x*x + y*y + z*z);
}

// Persistent immutable mesh: identical positions/normals/UV/colour/emit/tint
// may share a transformed vertex; the triangle stream and all seams stay put.
// Never apply to dynamic gangways, per-vertex-ID shaders or an existing index.
export function indexImmutableQuads(geo){
  if(!geo?.isBufferGeometry || geo.index || geo.groups.length || geo.drawRange.count!==Infinity ||
     !geo.attributes.position || geo.attributes.position.count%3) return geo;
  const order=compactCorners(geo,true);
  if(order){
    const index=geo.attributes.position.count<=65535 && order.BYTES_PER_ELEMENT===4 ? new Uint16Array(order):order;
    geo.setIndex(new THREE.BufferAttribute(index,1));
  }
  return geo;
}

// buildFarRoads assigns the same texel centre to all three corners of a road
// triangle. Only those constant samples can be rejected before rasterization.
// Keep the shader as the fallback for mixed UVs, small meshes and other passes.
function roadMaskOffsets(geo, mask) {
  const uv = geo.attributes.farChunk;
  if (!uv || uv.itemSize !== 2 || uv.count !== geo.attributes.position.count) return null;
  const {width, height} = mask.image;
  const offsets = new Int32Array(uv.count / 3).fill(-1);
  for (let i = 0; i < uv.count; i += 3) {
    const u = uv.getX(i), v = uv.getY(i), x = u * width - .5, y = v * height - .5;
    if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < width && y < height &&
        u === uv.getX(i + 1) && u === uv.getX(i + 2) && v === uv.getY(i + 1) && v === uv.getY(i + 2)) {
      offsets[i / 3] = (y * width + x) * 4;
    }
  }
  return offsets;
}

// Bounded per-pass index prefixes, with the same single GPU index resource.
// The four camera slots below avoid BVH and index reconstruction on alternating
// passes; eviction discards only CPU caches, never visible geometry.
const prefixLimit = 12 * 1024 * 1024;
const prefixStore = new Map();
let prefixBytes = 0;
// Retain the existing API/scope for callers and fixtures. The memory-limited
// cache can safely run for moving, exterior and other render modes as well.
let prefixMemoEnabled = false;
export function setStaticPrefixMemo(enabled) {
  const old=prefixMemoEnabled;prefixMemoEnabled=!!enabled;return old;
}
function dropPrefix(slot) {
  if (!prefixStore.delete(slot)) return;
  prefixBytes-=slot.packed.byteLength;slot.packed=null;
}
function touchPrefix(slot) { if(slot.packed){prefixStore.delete(slot);prefixStore.set(slot,true);} }
function storePrefix(slot,indices,n) {
  const bytes=n*indices.BYTES_PER_ELEMENT;
  if (bytes>prefixLimit/4) {dropPrefix(slot);return;}
  if (!slot.packed || slot.packed.length<n) {
    const oldLength = slot.packed?.length || 0;
    dropPrefix(slot);
    while(prefixBytes+bytes>prefixLimit)dropPrefix(prefixStore.keys().next().value);
    // Grow in small steps where space permits, never evict just for slack.
    const room = Math.min(prefixLimit / 4, prefixLimit - prefixBytes);
    const capacity = Math.min(indices.length, Math.floor(room / indices.BYTES_PER_ELEMENT),
      Math.max(n, Math.ceil(oldLength * 1.25)));
    slot.packed=new indices.constructor(capacity);prefixBytes+=slot.packed.byteLength;
  }
  slot.packed.set(indices.subarray(0,n));touchPrefix(slot);
}
const cameraPoint = new THREE.Vector3(), local = new THREE.Matrix4();
// 仅用于 GeoBuilder 生成的静态、独占、非索引 Mesh。单次提交，变化时只上传可见索引。
// Three r170 在 onBeforeRender / onBeforeShadow 后绑定并更新 index buffer。
export function cullStaticMesh(mesh, size = 220, fine = false, farMask = null) {
  const gen=cullStaticMeshSteps(mesh,size,fine,false,farMask);for(;;)if(gen.next().done)return;
}
export function* cullStaticMeshSteps(mesh,size=220,fine=false,staged=true,farMask=null){
  if (!mesh.isMesh || mesh.isInstancedMesh || Array.isArray(mesh.material)) return;
  const geo = mesh.geometry, position = geo.attributes.position;
  if (geo.index || !position || position.count < (fine ? 480 : 2400) || position.count % 3 || position.itemSize !== 3 || position.isInterleavedBufferAttribute ||
      geo.groups.length || geo.drawRange.count !== Infinity || mesh.material.wireframe || mesh.material.displacementMap) return;

  // Smaller runs for detailed city furniture, roads and facades. Keep
  // the large global geometry on the coarse path to bound CPU / memory.
  const spans=yield* spansOfSteps(position,fine?Math.min(size,28):size,fine?48:160,staged);
  if (spans.length <= 8) return;
  const visible=yield* spanSelectorSteps(spans,192,staged);
  // Slot 0 belongs exclusively to shadow passes (screen=false); slots 1..3 are bound
  // to screen cameras via WeakMap so main, mirror and shadow never overwrite each
  // other's previous / lastView / eye cache state. Keep original `previous` diff check.
  const slots = Array.from({ length: 4 }, (_, k) => ({
    cached: false, previous: null, previousN: 0,
    lastMaskVersion: -1, lastView: new THREE.Matrix4(), eye: new THREE.Vector3(),
    packed: null, n: 0, filter: k !== 0,
  }));
  const screenSlotMap = new WeakMap();
  let nextScreenSlot = 1, activeSlot = null, needsBackup = false;
  // Streaming can reveal or replace roads even with a stationary camera.
  const maskOffsets = farMask && roadMaskOffsets(geo, farMask);
  const count=position.count,order=geo.attributes.emit?null:yield* compactCornersSteps(geo,false,staged);
  const Index = position.count > 65535 ? Uint32Array : Uint16Array;
  geo.setIndex(new THREE.BufferAttribute(new Index(count), 1).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  geo.addEventListener('dispose',()=>{
    activeSlot = null; needsBackup = false;
    for(const slot of slots)dropPrefix(slot);
  });
  // The live index is authoritative for the active pass. Do not duplicate it
  // as the camera moves; save only its final prefix before another pass writes.
  const backupActive = () => {
    if (needsBackup) storePrefix(activeSlot, geo.index.array, activeSlot.n);
    needsBackup = false;
  };
  const applySlot = s => {
    if (activeSlot === s) return;
    // Protect the incoming prefix from eviction while saving the outgoing
    // one: both together fit (each <= 1/4 of the LRU budget).
    touchPrefix(s);
    backupActive();
    if (s.n) geo.index.array.set(s.packed.subarray(0, s.n));
    geo.setDrawRange(0, s.n);
    uploadPrefix(geo.index, s.n);
    activeSlot = s;
  };
  const select = (camera, screen) => {
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    // 阴影通常剔除的是正面，正交、双面、顶点变形材质也必须回到原有保守路径。
    let filter = !!(screen && camera.isPerspectiveCamera && mesh.material.side === THREE.FrontSide &&
      mesh.material.isMeshStandardMaterial && !mesh.material.transparent &&
      (mesh.material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile || mesh.material.onBeforeCompile === guardedLights));
    let slot;
    if (screen) {
      // An evicted camera can return. Match the binding, not just its recycled slot.
      const binding = screenSlotMap.get(camera);
      if (binding && slots[binding.idx].binding === binding) slot = slots[binding.idx];
      else {
        const idx = nextScreenSlot; nextScreenSlot = nextScreenSlot >= 3 ? 1 : nextScreenSlot + 1;
        slot = slots[idx];
        slot.binding = {idx}; screenSlotMap.set(camera, slot.binding);
        if (activeSlot === slot) { activeSlot = null; needsBackup = false; }
        dropPrefix(slot);
        slot.cached = false; slot.previousN = 0; slot.lastMaskVersion = -1; slot.n = 0;
      }
    } else slot = slots[0];
    const mask = screen && maskOffsets ? farMask.image.data : null;
    const maskVersion = mask ? farMask.version : -1;
    // Only a finite local camera point qualifies for face filtering. A
    // singular world matrix cannot provide one: conservatively retain faces.
    const viewFinite=projection.elements.every(Number.isFinite);
    let eyeFinite=true;
    if(filter){
      local.copy(mesh.matrixWorld);
      const det=local.determinant();
      cameraPoint.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(local.invert());
      eyeFinite=Number.isFinite(det)&&det!==0&&Number.isFinite(cameraPoint.x)&&Number.isFinite(cameraPoint.y)&&Number.isFinite(cameraPoint.z);
      if(!eyeFinite)filter=false;
    }
    let dirty = !viewFinite || !eyeFinite || !slot.cached || maskVersion !== slot.lastMaskVersion || filter !== slot.filter;
    slot.filter = filter;
    // backFacing excludes only faces whose signed distance at the cached eye
    // is < -4m. For any local movement <=3m the signed-distance change is
    // <=3m (Cauchy-Schwarz), so every omitted face stays strictly behind
    // its plane by >1m and GPU FrontSide would cull it. This proof is in
    // mesh-local coordinates and holds even with non-uniform transforms.
    if(filter && (!Number.isFinite(slot.eye.x)||!Number.isFinite(slot.eye.y)||!Number.isFinite(slot.eye.z)||cameraPoint.distanceToSquared(slot.eye)>9))dirty=true;
    const available = activeSlot === slot || slot.n === 0 || slot.packed;
    if (slot.cached && !dirty && slot.lastView.equals(projection) && available) { applySlot(slot); return; }
    slot.lastView.copy(projection); slot.cached = true; slot.lastMaskVersion = maskVersion;
    const planes = frustum.setFromProjectionMatrix(projection).planes;
    const selected = visible(planes); // shared spanSelector view: copy/compare immediately, never retain reference
    if (selected.length !== slot.previousN) dirty = true;
    else if (!dirty) for (let j = 0; j < selected.length; j++) if (selected[j] !== slot.previous[j]) { dirty = true; break; }
    if (!dirty && available) { applySlot(slot); return; }
    if(!slot.previous || slot.previous.length < selected.length)slot.previous=new Uint32Array(selected.length);
    slot.previous.set(selected); slot.previousN = selected.length;
    if (filter && dirty) slot.eye.copy(cameraPoint);
    const indices = geo.index.array;
    if (activeSlot !== slot) backupActive();
    let n = 0;
    for (let j = 0; j < selected.length; j++) {
      const i = selected[j]*8;
      // The shadow pass uses the original winding. Copy each contiguous
      // range without re-reading every corner through a JavaScript loop.
      if (!filter && order && !mask) {
        const begin = spans[i], end = spans[i+1];
        indices.set(order.subarray(begin,end), n); n += end-begin;
        continue;
      }
      for (let v = spans[i], last = spans[i + 1]; v < last; v += 3) {
        if (mask && mask[maskOffsets[v / 3]] > 127) continue;
        const a = order ? order[v] : v, b = order ? order[v + 1] : v + 1, c = order ? order[v + 2] : v + 2;
        if (filter && backFacing(position.array, a, b, c, slot.eye)) continue;
        indices[n++] = a; indices[n++] = b; indices[n++] = c;
      }
    }
    slot.n = n;
    geo.setDrawRange(0,n);uploadPrefix(geo.index,n);activeSlot=slot;
    needsBackup = n > 0;
    if (!n && slot.packed) dropPrefix(slot);
  };
  mesh.onBeforeRender = (renderer, scene, camera) => select(camera, true);
  mesh.onBeforeShadow = (renderer, object, camera, shadowCamera) => select(shadowCamera, false);
}

// 把同一实例批次中本次可见的矩阵紧排到前缀。位置与旋转直接拷贝原有 Float32，
// 仅在视锥/区块变化造成槽位变化时上传。调用时机必须在 Three 收集场景之前。
export function instanceStream(mesh, stride = 1, colors = false) {
  const matrices = mesh.instanceMatrix.array.slice();
  const rgb = colors ? mesh.instanceColor.array.slice() : null;
  const slots = new Int32Array(mesh.count / stride).fill(-1);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
  let dirty = false;
  return {
    put(src, dst) {
      if (slots[dst] === src) return false;
      slots[dst] = src;
      const n = stride * 16;
      mesh.instanceMatrix.array.set(matrices.subarray(src * n, src * n + n), dst * n);
      if (rgb) mesh.instanceColor.array.set(rgb.subarray(src * 3, src * 3 + 3), dst * 3);
      dirty = true;
      return true;
    },
    finish(count) {
      mesh.count = count * stride;
      if (!dirty) return;
      uploadPrefix(mesh.instanceMatrix, mesh.count * 16);
      if (rgb) uploadPrefix(mesh.instanceColor, mesh.count * 3);
      dirty = false;
    },
  };
}

// Exact two-view memo for the static skyline and signal pole AABBs. No
// approximation or quantization, and no caching of changing signal colors or
// enabled-building masks. Main/rear views alternate; moving cameras simply
// miss. Return ordinals in the same order as the original selector.
export function exactStaticSelector(spans) {
  const select=spanSelector(spans),slots=[{},{}];let next=0;
  return planes=>{
    let hit=-1;
    for(let k=0;k<2;k++){
      const e=slots[k];if(!e.key)continue;
      let match=true;
      for(let i=0;i<6;i++){
        const p=planes[i],j=i*4,n=p.normal;
        if(e.key[j]!==n.x||e.key[j+1]!==n.y||e.key[j+2]!==n.z||e.key[j+3]!==p.constant){match=false;break;}
      }
      if(match){hit=k;break;}
    }
    if(hit>=0){next=1-hit;return slots[hit].result;}
    const a=select(planes),e=slots[next];next=1-next;
    const key=e.key ||= new Float64Array(24);
    for(let i=0;i<6;i++){const p=planes[i],n=p.normal,j=i*4;key[j]=n.x;key[j+1]=n.y;key[j+2]=n.z;key[j+3]=p.constant;}
    if(!e.ids||e.ids.length<a.length)e.ids=new Uint32Array(a.length);
    e.ids.set(a);e.result=e.ids.subarray(0,a.length);
    return e.result;
  };
}

const skyCornerCache = {
  vp: new THREE.Matrix4(), inv: new THREE.Matrix4(),
  corners: Array.from({ length: 8 }, () => new THREE.Vector3()), ready: false,
};
function skyCornersForVp(vp) {
  if (skyCornerCache.ready && skyCornerCache.vp.equals(vp)) return skyCornerCache.corners;
  skyCornerCache.vp.copy(vp);
  skyCornerCache.inv.copy(vp).invert();
  let k = 0;
  for (const z of [-1, 1]) for (const y of [-1, 1]) for (const x of [-1, 1]) {
    skyCornerCache.corners[k++].set(x, y, z).applyMatrix4(skyCornerCache.inv);
  }
  skyCornerCache.ready = true;
  return skyCornerCache.corners;
}
const SKY_STREAM_MARGIN = 4, SKY_STREAM_CACHE_MAX = 8;

export function skyStream(mesh) {
  const count = mesh.count, matrix = mesh.instanceMatrix.array;
  const bounds = new Float32Array(count * 8);
  for (let i = 0; i < count; i++) {
    const t = i * 16, b = i * 8;
    const x = matrix[t + 12], z = matrix[t + 14];
    const dx = (Math.abs(matrix[t]) + Math.abs(matrix[t + 8])) / 2 + .25;
    const dz = (Math.abs(matrix[t + 2]) + Math.abs(matrix[t + 10])) / 2 + .25;
    bounds[b + 2] = x - dx; bounds[b + 3] = -.25; bounds[b + 4] = z - dz;
    bounds[b + 5] = x + dx; bounds[b + 6] = matrix[t + 5] + .25; bounds[b + 7] = z + dz;
  }
  const stream = instanceStream(mesh, 1, true);
  const enabled = new Uint8Array(count).fill(1);
  const visible = exactStaticSelector(bounds);
  const vpMat = new THREE.Matrix4();
  // Per-camera cache entries; bounded Map so replaced cameras never leak.
  const camCache = new Map();
  return {
    enabled,
    select(view, camera) {
      if (!mesh.visible || !view.intersectsSphere(mesh.boundingSphere)) return;
      // Legacy / test path: exact single-call behavior, byte-for-byte original logic.
      if (!camera) {
        let n = 0;
        for (const i of visible(view.planes)) if (enabled[i]) stream.put(i, n++);
        stream.finish(n);
        return;
      }
      // Compute vp in the exact same space as view.planes (localFrustum(camera, mesh.parent || root)).
      vpMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (mesh.parent) vpMat.multiply(mesh.parent.matrixWorld);
      let entry = camCache.get(camera);
      if (!entry) {
        if (camCache.size >= SKY_STREAM_CACHE_MAX) camCache.delete(camCache.keys().next().value);
        entry = {
          padded: Array.from({ length: 6 }, () => new THREE.Plane()),
          active: null, n: 0, valid: false,
        };
        camCache.set(camera, entry);
      }
      const corners = skyCornersForVp(vpMat);
      let reuse = entry.valid;
      if (reuse) {
        outer: for (let c = 0; c < 8; c++) {
          const pt = corners[c];
          for (let p = 0; p < 6; p++) {
            if (!(entry.padded[p].distanceToPoint(pt) >= 0)) { reuse = false; break outer; }
          }
        }
      }
      if (!reuse) {
        for (let p = 0; p < 6; p++) {
          entry.padded[p].copy(view.planes[p]);
          entry.padded[p].constant += SKY_STREAM_MARGIN; // outward shift: inward normals => +constant enlarges interior
        }
        const ordinals = visible(entry.padded); // shared selector view: copy out immediately
        // A block can unload while the camera stays still. Cache geometry, not the enabled mask.
        if(!entry.active || entry.active.length<ordinals.length)entry.active=new Uint32Array(ordinals.length);
        entry.active.set(ordinals);
        entry.n = ordinals.length;
        entry.valid = true;
      }
      // Re-emit through instanceStream's slot dedup so main/mirror interleaving restores exact GPU prefix.
      let n = 0;
      for (let k = 0; k < entry.n; k++) {
        const i = entry.active[k];
        // Padded BVH candidates accelerate discovery only: never submit an
        // extra edge building. Test the actual frame's six planes here.
        if (enabled[i] && intersects(view.planes,bounds,i*8)) stream.put(i, n++);
      }
      stream.finish(n);
    },
  };
}

// 专供位置/颜色由业务填充、几何顶点不变的非投影实例。只压缩送入 GPU 的那一份，
// 不在取还车、车库分配、乘客随机排位用的原始数组上换位。不要注册使用
// gl_InstanceID、其他逐实例属性、顶点位移、阴影投射的批次。
const instanceSets = new WeakMap();
export function cullInstances(mesh, proof = null) {
  if (!mesh.isInstancedMesh || mesh.castShadow || mesh.receiveShadow ||
      Array.isArray(mesh.material) || mesh.material.transparent || mesh.material.displacementMap ||
      Object.values(mesh.geometry.attributes).some(a => a.isInstancedBufferAttribute)) return;
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  instanceSets.set(mesh, { mesh, proof, version: -1, colorVersion: -1, uploaded: 0 });
}

const probeSphere = new THREE.Sphere(), instMatrix = new THREE.Matrix4();
function selectInstances(state, camera) {
  const mesh = state.mesh, matrix = mesh.instanceMatrix, color = mesh.instanceColor;
  if (!mesh.count || !camera.layers.test(mesh.layers)) return false;
  if (camera.isArrayCamera || mesh.castShadow || mesh.receiveShadow || mesh.children.length ||
      mesh.material.transparent || mesh.material.displacementMap || Array.isArray(mesh.material)) {
    // 从本镜头的可见前缀退回完整批次时也要刷新 GPU，不能拿上个镜头的槽位画阴影。
    if (state.version >= 0) {
      matrix.clearUpdateRanges(); matrix.needsUpdate = true;
      if (color) { color.clearUpdateRanges(); color.needsUpdate = true; }
      state.version = -1;
    }
    return false;
  }
  // 原始整批边界还用来确定 Three 的绘制排序，不要让首帧镜头决定后续排序。
  if (!mesh.boundingSphere) mesh.computeBoundingSphere();
  const data = matrix.array, rgb = color?.array, base = mesh.geometry.boundingSphere;
  if (!state.slots) {
    state.slots = new Int32Array(matrix.count).fill(-1);
    state.matrices = new Float32Array(data.length);
    state.view = new THREE.Matrix4();
    state.bounds = new THREE.Sphere();
  }
  if (rgb && !state.rgb) state.rgb = new Float32Array(rgb.length);
  const fresh = state.version !== matrix.version || state.colorVersion !== color?.version ||
    state.original !== data || state.originalRgb !== rgb;
  // Explicit opt-in only. For a shader whose sole instance-index use is a
  // binary prefix predicate, retain ALL of a mixed prefix at original IDs.
  // The suffix stays a suffix; all-same classification needs no fixed slots.
  const threshold=state.proof?.indexClassBoundary?.() ?? 0;
  const fixed=threshold>0 && threshold<mesh.count ? Math.ceil(threshold) : 0;
  const pad=state.proof?.localVertexRadius ?? 0;
  // A single exact hit reuses the prefix already in the buffers. A different
  // camera (including a mirror), parent transform or rider boundary must miss.
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
  if (!fresh && state.count === mesh.count && state.fixed === fixed && state.pad === pad &&
      state.view.equals(projection) && state.bounds.equals(base)) return useInstancePrefix(state);
  state.view.copy(projection); state.bounds.copy(base);
  state.fixed = fixed; state.pad = pad;
  const view = frustum.setFromProjectionMatrix(projection);
  if (fresh) state.slots.fill(-1);
  let dirty = false, n = 0;
  for (let i = 0; i < mesh.count; i++) {
    if(i>=fixed){
      instMatrix.fromArray(data, 16 * i);
      probeSphere.copy(base); probeSphere.radius += pad;
      probeSphere.applyMatrix4(instMatrix);
      probeSphere.radius += .1;  // 同时覆盖远离原点的浮点误差和画面边缘
      if (!view.intersectsSphere(probeSphere)) continue;
    }
    if (state.slots[n] !== i) {
      state.slots[n] = i;
      for (let j = 0; j < 16; j++) state.matrices[16 * n + j] = data[16 * i + j];
      if (rgb) for (let j = 0; j < 3; j++) state.rgb[3 * n + j] = rgb[3 * i + j];
      dirty = true;
    }
    n++;
  }
  state.count = mesh.count;
  state.original = data; state.originalRgb = rgb;
  state.selected = n;
  // 即使扩大前缀时槽位恰与缓存相同，也要把新露出的尾部送给 GPU。
  // 上一个镜头可能在实际上传前就被 Three 的整批边界判定为不可见。
  if (dirty || n > state.uploaded) {
    state.uploaded = n;
    uploadPrefix(matrix, n * 16);
    if (rgb) uploadPrefix(color, n * 3);
  }
  state.version = matrix.version;
  state.colorVersion = color?.version;
  return useInstancePrefix(state);
}

function useInstancePrefix(state) {
  const mesh = state.mesh;
  mesh.count = state.selected;
  if (!mesh.count) mesh.visible = false;
  else {
    mesh.instanceMatrix.array = state.matrices;
    if (state.originalRgb) mesh.instanceColor.array = state.rgb;
  }
  return true;
}

// 实例属性在 Three 收集队列时就已上传，因此要在 scene.onBeforeRender 而非
// mesh.onBeforeRender 筛选；每次镜面和主镜头都单独执行，并在绘制后归还。
export function instanceCullPass(batchVehicles=false) {
  const batches=batchVehicles?new VehicleBatches():null;
  const active = [];
  let camera;
  const visit = mesh => {
    if (!mesh.isInstancedMesh) { if(batches && mesh.isMesh)batches.visit(mesh);return; }
    const state = instanceSets.get(mesh);
    if (state && selectInstances(state, camera)) active.push(state);
  };
  const restore = () => {
    batches?.restore();
    for (const s of active) {
      const m = s.mesh;
      m.visible = true; m.count = s.count;
      m.instanceMatrix.array = s.original;
      if (s.originalRgb) m.instanceColor.array = s.originalRgb;
    }
    active.length = 0;
  };
  return {
    select(scene, cam) {
      if (active.length) restore();
      camera = cam;
      batches?.begin(cam);
      scene.traverseVisible(visit);
      batches?.submit(scene);
    },
    dispose(){restore();batches?.dispose();},
    restore,
  };
}
