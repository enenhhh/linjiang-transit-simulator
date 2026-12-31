import * as THREE from 'three';

// Warm ordinary road and vehicle variants after the initial draw has installed
// material hooks and lighting. This key only selects examples for compileAsync;
// the renderer still computes its own exact keys for compilation and drawing.
const MAX_EXAMPLES = 40;
function examples(scene, camera) {
  const group = new THREE.Group(), seen = new Map(), variants = new Set();
  scene.traverse(o => {
    if (variants.size >= MAX_EXAMPLES) return;
    const m = o.material;
    if (!o.isMesh || o.children.length || !m?.visible || !camera.layers.test(o.layers) ||
        o.isSkinnedMesh || o.isBatchedMesh || o.morphTargetInfluences ||
        !(m.isMeshStandardMaterial || m.isMeshBasicMaterial || m.isMeshLambertMaterial)) return;
    // Pooled vehicles are intentionally invisible at startup. Ignore their pose.
    const shape = o.isInstancedMesh ? (o.instanceColor ? 4 : 2) : 1;
    const mask = seen.get(m) || 0;
    if (mask & shape) return;
    seen.set(m, mask | shape);
    const key = [m.type,shape,m.side,m.transparent,m.forceSinglePass,m.toneMapped,m.fog,
      m.vertexColors,m.flatShading,!!m.alphaTest,!!m.map,m.map?.colorSpace,!!m.alphaMap,
      !!m.emissiveMap,!!m.normalMap,!!m.roughnessMap,!!m.metalnessMap,m.customProgramCacheKey()].join('|');
    if (variants.has(key)) return;
    variants.add(key);
    // A temporary traversal list of leaves. Do not reparent, clone, run draw
    // callbacks or gather duplicate lights from the target scene.
    group.children.push(o);
  });
  return group;
}

export async function warmRoadPrograms({renderer, scene, camera, mirrorCam, mirrorRT}) {
  if (typeof renderer.compileAsync !== 'function' || renderer.xr?.isPresenting || renderer.getRenderTarget()) return;
  const before = renderer.info?.programs?.length, started = performance.now();
  let timer, timedOut = false;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => { timedOut = true; resolve(); }, 900);
  });
  const compile = async (cam, target) => {
    const batch = examples(scene, cam);
    const n = batch.children.length;
    if (!n) return 0;
    try {
      // r170 captures lights, output space and tone mapping synchronously.
      // Never leave the mirror bound while waiting for the driver.
      let pending;
      try {
        if (target) renderer.setRenderTarget(target);
        pending = renderer.compileAsync(batch, cam, scene);
      } finally { if (target) renderer.setRenderTarget(null); }
      await Promise.race([pending, deadline]);
      return n;
    } finally { batch.children.length = 0; }
  };
  try {
    const main = await compile(camera, null);
    const mirror = !timedOut && mirrorRT && mirrorCam && performance.now() - started < 900
      ? await compile(mirrorCam, mirrorRT) : 0;
    return {main, mirror, timedOut, ms:Math.round(performance.now()-started),
      programs:(renderer.info?.programs?.length ?? 0) - (before ?? 0)};
  } finally { clearTimeout(timer); }
}
