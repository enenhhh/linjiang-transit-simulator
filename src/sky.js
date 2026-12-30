// 天空穹顶 + 环境反射（第 10 轮）。
// 以前背景是一块纯色；现在是渐变天空（天顶深、地平线亮、太阳光晕、云、夜里有星），
// 同一个着色器再渲染成一张小的环境贴图给 scene.environment，车身漆面、玻璃、积水路面才有东西可以反射。
import { MOBILE_BOOST } from './settings.js';
import * as THREE from 'three';

const VERT = `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; }`;
const FRAG = `
uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunCol, uCloudCol;
uniform float uCloud, uTime, uNight, uSunK, uDetail;
varying vec3 vDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
  col = mix(col, uGround, smoothstep(0.0, -0.18, h));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunCol * uSunK * (pow(sd, 1400.0) * 9.0 + pow(sd, 60.0) * 0.45 + pow(sd, 7.0) * 0.14) * step(-0.02, h);
  if (uDetail > 0.5 && h > 0.0) {
    vec2 uv = d.xz / (h + 0.16) * 0.55 + vec2(uTime * 0.006, uTime * 0.002);
    float n = fbm(uv);
    float c = smoothstep(0.78 - uCloud * 0.62, 1.02 - uCloud * 0.5, n + 0.18);
    if (c > 0.0) {
      float shade = fbm(uv * 2.3 + 5.0);
      vec3 cc = mix(uCloudCol * 0.72, uCloudCol, shade) + uSunCol * uSunK * pow(sd, 10.0) * 0.25;
      col = mix(col, cc, c * smoothstep(0.0, 0.14, h) * (0.55 + 0.4 * uCloud));
    }
    if (uNight > 0.05) { vec2 sp = floor(d.xz / (h + 0.3) * 160.0); float st = step(0.9975, hash(sp)) * uNight * (1.0 - c) * smoothstep(0.05, 0.4, h); col += vec3(st) * (0.5 + 0.5 * hash(sp + 3.0)); }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  constructor() {
    this.u = {
      uZenith: { value: new THREE.Color(0x3f7fd0) }, uHorizon: { value: new THREE.Color(0xbfd4e6) }, uGround: { value: new THREE.Color(0x6b6a62) },
      uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.4) }, uSunCol: { value: new THREE.Color(0xfff2d8) }, uCloudCol: { value: new THREE.Color(0xffffff) },
      uCloud: { value: 0.2 }, uTime: { value: 0 }, uNight: { value: 0 }, uSunK: { value: 1 }, uDetail: { value: 1 },
    };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: MOBILE_BOOST ? VERT.replace('projectionMatrix * p;', 'projectionMatrix * p; gl_Position.z=gl_Position.w;') : VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: MOBILE_BOOST, fog: false });
    this.geo = new THREE.SphereGeometry(1, 32, 16);
    this.mesh = new THREE.Mesh(this.geo, this.mat); this.mesh.name = 'skyDome';
    // Draw the opaque sky at far depth after solid surfaces and before glass.
    // Early depth rejection avoids all cloud noise behind dashboard and buildings.
    this.mesh.renderOrder = MOBILE_BOOST ? 1000 : -1000; this.mesh.frustumCulled = false; this.mesh.scale.setScalar(900);
    this.mesh.matrixAutoUpdate = true;
    // 环境贴图用的独立场景（同一材质）
    this.envScene = new THREE.Scene(); this.envMesh = new THREE.Mesh(this.geo, this.mat); this.envMesh.scale.setScalar(50); this.envMesh.frustumCulled = false; this.envScene.add(this.envMesh);
    this.envRT = null; this.pmrem = null; this._envT = 1e9; this._envKey = '';
  }
  /** fog：地平线颜色（与雾同色，远处建筑才能融进天空）；day 0..1，cloud 0..1，dusk 0..1 */
  set(fog, sunDir, day, cloud, dusk, isMoon, time, detail) {
    const u = this.u, night = 1 - day;
    u.uHorizon.value.copy(fog).lerp(WHITE, 0.18 * day);
    u.uZenith.value.copy(fog).multiply(ZEN).lerp(GREY, cloud * 0.75).multiplyScalar(0.55 + 0.45 * day);
    u.uGround.value.copy(fog).multiplyScalar(0.55);
    u.uSunDir.value.copy(sunDir);
    u.uSunCol.value.set(isMoon ? 0xaec4ff : 0xfff0d0).lerp(DUSK, dusk * 0.8);
    u.uSunK.value = (isMoon ? 0.35 : 1) * (1 - cloud * 0.85);
    u.uCloudCol.value.set(0xffffff).lerp(DUSKC, dusk * 0.6).multiplyScalar((0.12 + 0.88 * day) * (1 - cloud * 0.35));
    u.uCloud.value = 0.22 + cloud * 0.9; u.uTime.value = time; u.uNight.value = night > 0.6 ? (night - 0.6) / 0.4 * (1 - cloud) : 0; u.uDetail.value = detail ? 1 : 0;
  }
  _releaseCube() {
    this._cube?.dispose();this._cube=null;this._capture=null;
  }
  _environmentSignature(renderer,size) {
    const u=this.u;
    // Exact shader inputs. uTime is sampled only inside the active
    // procedural cloud branch; with uDetail <= .5 the environment is
    // genuinely static even though the simulation's time accumulator runs.
    const signature=[size,renderer.toneMapping,renderer.toneMappingExposure,renderer.outputColorSpace,
      u.uCloud.value,u.uNight.value,u.uSunK.value,u.uDetail.value,u.uDetail.value>.5?u.uTime.value:0];
    for(const k of ['uZenith','uHorizon','uGround','uSunDir','uSunCol','uCloudCol'])u[k].value.toArray(signature,signature.length);
    return signature;
  }
  _bindEnvRenderer(renderer) {
    if(this._envRenderer===renderer)return;
    this._envRenderer?.domElement?.removeEventListener('webglcontextrestored',this._restoreEnv);
    this._envRenderer=renderer;this._envSignature=null;this._envT=1e9;
    this._restoreEnv=()=>{this._envSignature=null;this._envT=1e9;};
    renderer.domElement?.addEventListener('webglcontextrestored',this._restoreEnv);
    if(this.pmrem&&this._pmSize!=null)this._pmSize=null;
  }
  /** 需要时重新生成环境贴图；返回是否刷新了 */
  updateEnv(renderer, scene, dt, every, size, key) {
    if (!renderer || !every) { this._releaseCube(); if (scene.environment) { scene.environment = null; } if (this.envRT) { this.envRT.dispose(); this.envRT = null; } this._envSignature=null; return false; }
    this._bindEnvRenderer(renderer);
    this._envT += dt;
    if (this.envRT && this._envT < every && key === this._envKey) return false;
    if (this.envRT && this._envT < 2.5) return false;      // 再怎么变，最快 2.5 s 一次
    const sameKey=key===this._envKey,signature=this._environmentSignature(renderer,size);
    this._envT = 0; this._envKey = key;
    // Keep explicit weather/refresh keys, context restoration, changed
    // render settings, and animated clouds on the original refresh path.
    // Rebuilding a byte-identical static PMREM wastes time and memory.
    if(sameKey&&this.envRT&&scene.environment===this.envRT.texture&&this._pmSize===size&&
       this._envSignature&&signature.every((v,i)=>Object.is(v,this._envSignature[i]))) {
      this._envCacheHits=(this._envCacheHits||0)+1;return false;
    }
    if (!this.pmrem || this._pmSize !== size) { this._releaseCube(); this.pmrem?.dispose(); this.pmrem = new THREE.PMREMGenerator(renderer); this._pmSize = size; }
    const sk = this.u.uSunK.value; this.u.uSunK.value = sk * 0.35;      // 太阳的高光由平行光给，环境图里压低，免得亮两次
    let rt;
    try {
      // Three r170 fromScene() hardcodes 256 even for our static 128
      // preset. Capture the actual requested cubemap with public APIs,
      // reuse both textures across refreshes, keep HDR and all six faces.
      if(MOBILE_BOOST && size===128) {
        const reuse=this._cube ? this.envRT : null;
        if(!this._cube){
          this._cube=new THREE.WebGLCubeRenderTarget(size,{type:THREE.HalfFloatType,depthBuffer:false,generateMipmaps:false});
          this._capture=new THREE.CubeCamera(1,200,this._cube);
        }
        this._capture.update(renderer,this.envScene);
        rt=this.pmrem.fromCubemap(this._cube.texture,reuse);
      } else rt=this.pmrem.fromScene(this.envScene,0,1,200);
    } finally { this.u.uSunK.value = sk; }
    scene.environment = rt.texture;
    if (this.envRT && this.envRT!==rt) this.envRT.dispose();
    this.envRT = rt;
    this._envSignature=signature;
    return true;
  }
  dispose(scene) {
    this._envRenderer?.domElement?.removeEventListener('webglcontextrestored',this._restoreEnv);
    this._envRenderer=null;this._envSignature=null;
    this._releaseCube();
    if (scene && this.envRT && scene.environment === this.envRT.texture) scene.environment = null;
    this.envRT?.dispose(); this.pmrem?.dispose(); this.geo.dispose(); this.mat.dispose(); this.envRT = null; this.pmrem = null;
  }
}
const WHITE = new THREE.Color(0xffffff), GREY = new THREE.Color(0x8f979e), ZEN = new THREE.Color(0.42, 0.62, 1.0), DUSK = new THREE.Color(0xff8a40), DUSKC = new THREE.Color(0xffb890);
