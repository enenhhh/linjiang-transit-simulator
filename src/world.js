import { StreetFronts } from './street_fronts.js';
import { HallRenderer } from './hub_scene.js';
import { stopBoards } from './stop_zones.js';
// 城市渲染：常驻层（地面/江面/远景路面/天际线 InstancedMesh/地标/站台/信号灯/外围道路）
// + 流式区块层（400m 区块：路面标线、建筑、街道家具、行道树、路灯、农田；按相机距离构建/释放）
import * as THREE from 'three';
import { GeoBuilder, hex, prepGeo } from './city_geo.js';
import { MAIN_AREA } from './city_plan.js';
import { asphaltTexture, oldAsphaltTexture, pavingTexture, grassTexture, arrowAtlas, busLaneText, digitAtlas, stopSignAtlasSteps, arrivalBoardAtlas, glowTexture } from './city_tex.js';
import { buildRoadGeometry, buildRoadGeometrySteps, buildFarRoads, buildRoundaboutIslands } from './city_roads.js';
import { buildRoadSigns, buildRoadSignsSteps, createRoadSignIndex } from './road_signs.js';
import { FrameBuildBudget } from './frame_build_budget.js';
import { streetFurniture, streetFurnitureSteps, buildLampGeoSteps, buildSheltersSteps, signalPlacements, buildSignalPoles, mat } from './city_props.js';
import { SolidGround, groundHidesBox } from './ground_occlusion.js';
import { buildBuildings, buildBuildingsSteps, buildingMaterials } from './city_build.js';
import { buildFurnitureSteps, chunkKey, chunkCoords, chunkCenter, CHUNK } from './city_furniture.js';
import { transportSigns } from './transport_geometry.js';
import { railSigns } from './city_rail.js';
import { buildLandmarks } from './city_landmarks.js';
import { buildFacadeDetails, facadeVisible } from './city_facades.js';
import { commercialNightLighting } from './city_night.js';
import { signAtlas, nameAtlas, adAtlas, brickPaving, tactileTexture } from './city_tex2.js';
import { buildMetroGeometry } from './city_metro_geo.js';
import { entranceSignMesh } from './metro/entrance_sign.js';
import { getMetroLayout } from './metro/layout.js';
import { metroPermanent } from './metro/render.js';
import { polyMinusMany } from './metro/render_util.js';
import { buildTrolleyWires } from './trolley.js';
import { MOBILE_BOOST } from './settings.js';
import { GFX } from './gfx.js';
import { Sky } from './sky.js';
import { freezeStaticNetwork } from './static_network.js';
import { BusDepotScene } from './bus_depot_scene.js';
import { guardedLights, saveUnlitWork } from './local_lights.js';
import { cullStaticMesh, cullStaticMeshSteps, instanceCullPass, instanceStream, localFrustum, skyStream, exactStaticSelector, uploadPrefix } from './visible_geometry.js';

// Ground proof is valid only for the actual opaque depth-writing terrain.
const groundDepthSafe=m=>m.visible&&m.depthTest&&m.depthWrite&&m.colorWrite&&!m.transparent&&m.opacity===1&&
  !m.alphaTest&&!m.alphaHash&&!m.wireframe&&!m.displacementMap&&!m.clippingPlanes?.length&&
  (m.depthFunc===THREE.LessDepth||m.depthFunc===THREE.LessEqualDepth)&&m.polygonOffset&&
  m.polygonOffsetFactor===1&&m.polygonOffsetUnits===4;
const QUAL = GFX;   // 画质档位表在 gfx.js（low / medium / high / ultra）
const WATER_Y = -3.2;
function rnd32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v || 0));
const UG_WHITE = new THREE.Color(0xffffff), UG_SKY = new THREE.Color(0xfff6e8), UG_GROUND = new THREE.Color(0x9a9488), HEMI_GROUND = new THREE.Color(0x5a5546);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const GLOBAL_EDGE = (e) => e.outer && !e.gradeSep;
const GROUND_TINT = { O: '#8f8a80', C: '#a9a6a0', V: '#aaa69c', S: '#a6a29a', R: '#9c9a8c', N: '#9aa08e', I: '#8e8c86', U: '#98a08a', H: '#a8a69e', P: '#7e9a5a', A: '#a8a08a', M: '#aaa69c', E: '#a6a49c', T: '#9aa08c' };
const SKY_COL = { tower: '#9fb3c4', office: '#b5bec6', hotel: '#aebfcc', residential: '#d6cfc2', midrise: '#cfc4b4', oldres: '#a8988a', courtyard: '#8f8a84', arcade: '#c9b498', shop: '#cbc3b6', factory: '#bcc3c6', warehouse: '#b6bcc0', school: '#d8c8b0', hospital: '#e8e8e6', house: '#c8b8a4', mall: '#d8d4cc', station: '#a8c0d0' };

// A quality change only affects tree density and two shadow flags in a
// completed street block. Keep meshes carrying signs, arrivals and roads
// alive; the source records are shared only with that block's own lifetime.
const vegetation = new WeakMap();
// Match the streaming admission test, including the forward look-ahead.
function distanceToBlock(target, cx, cz, block, velocity, speed, ahead) {
  const dx = cx - target.x, dz = cz - target.z, length = Math.hypot(dx,dz);
  const forward = speed > 1 ? Math.max(0, (dx * velocity.vx + dz * velocity.vz) / ((length || 1) * speed)) * ahead : 0;
  return Math.max(0, length - CHUNK * .71 - (block?.ext || 0) * .5) - forward;
}

function prepareBlockMesh(o,cx,cz){
  const gen=prepareBlockMeshSteps(o,cx,cz,false);for(;;)if(gen.next().done)return;
}
function* prepareBlockMeshSteps(o,cx,cz,staged=true){
  // 独占静态几何使用区块局部坐标。让相机和大坐标先在 CPU 双精度矩阵中相减。
  if (o.isMesh && !o.isInstancedMesh && o.matrixAutoUpdate && !o.children.length &&
      o.position.lengthSq() === 0 && o.quaternion.w === 1 && o.scale.x === 1 && o.scale.y === 1 && o.scale.z === 1 &&
      !o.geometry.index && !o.userData.shared && !o.geometry.userData.localBlock) {
    const geo = o.geometry, xyz = geo.attributes.position;
    if (xyz?.count && !xyz.isInterleavedBufferAttribute &&
        Math.abs(xyz.getX(0) - cx) < CHUNK*2 && Math.abs(xyz.getZ(0) - cz) < CHUNK*2) {
      for (let i=0;i<xyz.count;i++){
        if(staged&&i&&i%8192===0)yield;
        xyz.setX(i, xyz.getX(i) - cx); xyz.setZ(i, xyz.getZ(i) - cz);
      }
      xyz.needsUpdate = true;
      o.position.set(cx, 0, cz);
      geo.boundingSphere?.center.sub(o.position);
      if (geo.boundingBox) { geo.boundingBox.min.sub(o.position); geo.boundingBox.max.sub(o.position); }
      geo.userData.localBlock = true;
    }
  }
  yield* cullStaticMeshSteps(o,60,MOBILE_BOOST,staged);
}

// Freeze only a completed static chunk. If an ancestor moves, recompute
// its descendants once and keep local bounds in chunk-root coordinates.
export function freezeCityBlock(group){
  // A tree swap changes both world matrices and aggregate bounds. Remove
  // the old fast path before computing the replacement (never chain wrappers).
  if(group._cityUpdate){
    group.updateMatrixWorld=group._cityUpdate;
    group._cityBox=null;group._cityUpdate=null;
  }
  group.updateWorldMatrix(true,true);
  const inverse=new THREE.Matrix4().copy(group.parent.matrixWorld).invert();
  const box=new THREE.Box3(),part=new THREE.Box3(),matrix=new THREE.Matrix4();
  let safe=true;
  group.traverse(o=>{
    if(o.isLight || o.isLOD || o.isSkinnedMesh || o.isInstancedMesh || o.frustumCulled===false || o.material?.displacementMap){safe=false;return;}
    if(!o.geometry)return;
    if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
    part.copy(o.geometry.boundingBox).applyMatrix4(matrix.multiplyMatrices(inverse,o.matrixWorld));
    if(!part.isEmpty())box.union(part);
  });
  if(!safe || box.isEmpty())return;
  group._cityBox=box.expandByScalar(.5);
  const update=group.updateMatrixWorld,last=group.parent.matrixWorld.clone();
  const count=group.children.length;
  group._cityUpdate=update;
  group.updateMatrixWorld=function(force){
    if(this.parent && this._cityBox && this.children.length===count && last.equals(this.parent.matrixWorld))return;
    this._cityBox=null;this._cityUpdate=null;this.updateMatrixWorld=update;update.call(this,true);
  };
}

// Three skips scene.onAfterRender if a material, upload or draw throws.
// Return borrowed instance arrays before another simulation tick can write to them.
export function renderWorld(host, camera) {
  try { host.renderer.render(host.scene, camera); }
  catch (error) {
    host.world?.restoreRenderState?.();
    throw error;
  }
}

// Skyline roofs face +Y and start at 12 m. Only a normal low perspective
// view can omit them: leave at least 8 m vertical clearance, and bound even
// the far corners of the frustum to avoid grazing views at extreme range.
const skyIdentity = new THREE.Matrix4(), skyCheck = new THREE.Matrix4(), skyUnit = new THREE.Vector3(1, 1, 1);
function belowSkyRoofs(camera) {
  if (!camera.isPerspectiveCamera || camera.isArrayCamera || camera.parent) return false;
  const {position, quaternion, near, far} = camera, p = camera.projectionMatrix.elements;
  if (!(position.y >= -200 && position.y <= 4 && Math.abs(position.x) <= 20000 && Math.abs(position.z) <= 20000 &&
        Math.abs(quaternion.lengthSq() - 1) < 1e-10 && camera.scale.equals(skyUnit) &&
        near >= .02 && far > near && p[0] >= .5 && p[0] <= 8 && p[5] >= .5 && p[5] <= 8 &&
        far * far * (1 + 1 / (p[0] * p[0]) + 1 / (p[5] * p[5])) <= 4096 * 4096)) return false;
  skyCheck.set(p[0],0,0,0, 0,p[5],0,0, 0,0,-(far+near)/(far-near),-2*far*near/(far-near), 0,0,-1,0);
  return camera.projectionMatrix.equals(skyCheck) && camera.matrixWorld.equals(skyCheck.compose(position, quaternion, skyUnit)) &&
    camera.matrixWorldInverse.equals(skyCheck.invert());
}

export class World {
  constructor(scene, city, quality = 'medium', staged = false) {
    this.scene = scene; this.city = city; this.q = QUAL[quality] ? quality : 'medium';
    this.root = new THREE.Group(); this.root.name = 'world'; scene.add(this.root);
    this.chunkRoot = new THREE.Group(); this.chunkRoot.name = 'chunks'; this.root.add(this.chunkRoot);
    this.target = new THREE.Vector3(); this._hasTarget = false;
    this.rnd = rnd32(city.seed || 1);
    this.time = 0; this.wet = 0;
    this.stats = { chunksBuilt: 0, buildMs: 0 };
    if (!staged) for (const _ of this.buildSteps()) { /* 兼容同步调用 */ }
  }

  // 按真实工序切开原本一次完成的场景构建。4–55 为全景，之后由各模式装配车辆和乘客。
  *buildSteps() {
    const { scene } = this;
    const T = this.stats.parts = {}, now = () => (typeof performance !== 'undefined' ? performance : Date).now();
    const stages = [
      [4, '路面与标线材质', '_materials'], [9, '天空与光照', '_lights'],
      [12, '地面与河流', '_ground'], [16, '道路分区', '_index'],
      [19, '高架与主干道', '_globalRoads'], [23, '城市天际线', '_skyline'],
      [27, '城市地标', '_landmarks'], [33, '地铁与车站', '_metro'],
      [40, '公交站台', '_shelters'], [42, '公交场站', '_depots'], [43, '路口信号灯', '_signals'],
      [46, '无轨电车线网', '_trolley'], [49, '天气效果', '_rain'],
    ];
    for (const [percent, title, fn] of stages) {
      yield [percent, '正在构建' + title + '…'];
      const start = now(); this[fn](); T[fn] = Math.round(now() - start);
    }
    yield [50, '正在整理场景分区…'];
    const start = now();
    // 常驻跨城的网格按三角形串裁剪，避免一个路口入画就提交整个城市。
    for (const o of this.root.children) if (o.isMesh && o !== this.sky.mesh) {
      cullStaticMesh(o, 320, false, o === this.farRoads ? this._farMask : null);
    }
    for (const o of this.globalGrp.children) cullStaticMesh(o);
    // 常驻出入口按 1600 m 格子合批，不能因为一座楼梯入镜就提交整格。
    // 只处理独占的出入口静态网格，不改共享的列车、区间或动态盖板。
    if (this.metroPerm) for (const tile of this.metroPerm.group.children) {
      if (tile.isGroup && !tile.userData.key) for (const obj of tile.children) cullStaticMesh(obj, 48, MOBILE_BOOST);
    }
    // These two networks change visibility and material state, never child poses.
    freezeStaticNetwork(this.trolley);
    freezeStaticNetwork(this.metroPerm?.group);
    this._beforeRender = scene.onBeforeRender;
    this._afterRender = scene.onAfterRender;
    const instances = this._instancePass = instanceCullPass(MOBILE_BOOST);
    const hidden=[];
    const restoreBlocks=()=>{for(const g of hidden)g.visible=true;hidden.length=0;};
    this.restoreRenderState = () => { instances.restore(); restoreBlocks(); this._restoreSkyRange?.(); };
    scene.onAfterRender = (renderer, sc, camera) => {
      this.restoreRenderState();
      this._afterRender.call(scene, renderer, sc, camera);
    };
    scene.onBeforeRender = (renderer, sc, camera, target) => {
      this._beforeRender.call(scene, renderer, sc, camera, target);
      // 仅在首帧为带有局部光源的驾驶场景安装，早于 Three 建立绘制队列。
      if (!this._lightCheck) {
        this._lightCheck = true;
        let local = false;
        scene.traverse(o => { if (o.isSpotLight || o.isPointLight) local = true; });
        if (local || MOBILE_BOOST) {
          for (const item of Object.values(this)) saveUnlitWork(item);
          for (const item of this.buildingMats) saveUnlitWork(item);
          scene.traverse(o => saveUnlitWork(o.material));
        }
      }
      // In a shadow-producing pass a building behind us can still cast
      // onto the road in front. Only skip off-camera blocks in other passes.
      restoreBlocks();
      const enclosed=this.halls?.forView(camera);
      this.metroPeople?.forView(camera);
      const safePass=!camera.isArrayCamera && this.root.visible &&
          (!renderer.shadowMap.enabled || !this.sun.castShadow ||
           (!this.sun.shadow.autoUpdate&&!this.sun.shadow.needsUpdate&&this.sun.shadow.map));
      if(enclosed && safePass){
        // This pass cannot see the outside. Preserve lights, the avatar and
        // the hall. restoreBlocks restores every hidden object after render.
        for (const o of this.root.children) if(o.visible && !o.isLight && o!==this.sun.target && o!==this.halls.current.root) {
          hidden.push(o);o.visible=false;
        }
      }else if(safePass){
        const view=localFrustum(camera,this.chunkRoot);
        for(const g of this.chunks.values())if(g.visible&&g._cityBox&&!view.intersectsBox(g._cityBox)){
          hidden.push(g);g.visible=false;
        }
      }
      // Only main canvas: preserve mirrors, environment maps, and all
      // non-ground camera paths. The original per-pass restore is reused.
      if(!target && this.stats)this.stats.buriedHidden=0;
      if(!target && !enclosed && this.solidGround && this.buriedLeaves?.size &&
          this.root.visible && this.groundMesh.visible && this.groundPave.visible &&
          this.groundMesh.matrixWorld.equals(this._groundIdentity ||= new THREE.Matrix4()) && this.groundPave.matrixWorld.equals(this._groundIdentity) &&
          groundDepthSafe(this.groundMesh.material) && groundDepthSafe(this.groundPave.material) &&
          (this._groundDepth ??= !!renderer.getContext().getContextAttributes()?.depth) &&
          camera.layers.test(this.groundMesh.layers) && camera.layers.test(this.groundPave.layers) &&
          !renderer.getScissorTest() && !renderer.clippingPlanes?.length && !renderer.capabilities.logarithmicDepthBuffer){
        const vp=renderer.getCurrentViewport(this._groundViewport ||= new THREE.Vector4());
        // Static station mesh and camera matrices are compared exactly. No
        // stale ground decision across perspective/viewport or station motion.
        const view=this._groundView ||= { world:new THREE.Matrix4(),proj:new THREE.Matrix4(),vp:new THREE.Vector4(),serial:0 };
        if(!view.world.equals(camera.matrixWorld)||!view.proj.equals(camera.projectionMatrix)||!view.vp.equals(vp)) {
          view.world.copy(camera.matrixWorld);view.proj.copy(camera.projectionMatrix);view.vp.copy(vp);view.serial++;
        }
        for(const [o,r] of this.buriedLeaves) {
          if((r.root && !r.root.visible) || !o.visible || o.castShadow || o.children.length || !o.material.depthTest || o.material.polygonOffset || o.material.displacementMap ||
             (o.material.depthFunc!==THREE.LessDepth&&o.material.depthFunc!==THREE.LessEqualDepth)||
             !o.parent?.visible || !camera.layers.test(o.layers))continue;
          const moved=!r.matrix.equals(o.matrixWorld);
          if(moved){r.matrix.copy(o.matrixWorld);r.box.copy(r.localBox).applyMatrix4(o.matrixWorld);}
          if(moved||r.serial!==view.serial){r.serial=view.serial;r.hidden=groundHidesBox(this.solidGround,r.box,camera,vp);}
          if(r.hidden){hidden.push(o);o.visible=false;this.stats.buriedHidden++;}
        }
      }
      instances.select(scene, camera);
      if (!this.root.visible || !camera.layers.test(this.sigLamps.layers)) return;
      const view = localFrustum(camera, this.root);
      this._updateSignals(view);
      for (const tile of this.skyTiles) tile.stream.select(view, camera);
    };
    this.chunks = new Map();
    this.setQuality(this.q);
    this.stats.initMs = Object.values(T).reduce((a,b) => a+b, 0) + now() - start;
  }

  // A shadow map carries its own world-to-shadow matrix. Reuse the pair,
  // not the camera projection. Force a refresh on teleports or mode change.
  updateMobileShadows(dt) {
    if (!MOBILE_BOOST || !this.sun.castShadow) return;
    this._paceShadows=true;
    const s=this.sun.shadow, under=this.isUnderground;
    if(under){this._shadowAge=1;return;}
    s.autoUpdate=false;
    this._shadowAge=(this._shadowAge??1)+dt;
    const p=this._shadowAt??=new THREE.Vector3();
    const period=1/15;
    if(!s.map || this._shadowAge>=period-1e-6 || p.distanceToSquared(this.target)>4){
      s.needsUpdate=true;
      this._shadowAge=this._shadowAge>=period*2?0:Math.max(0,this._shadowAge-period);
      p.copy(this.target);
    }
  }

  setCameraTarget(v) { this.target.copy(v); this._hasTarget = true; }
  _depots() { this.busDepots = new BusDepotScene(this.root, this.city, this.roadMat.map); }
  setDepotTraffic(traffic) { this.busDepots?.setTraffic(traffic); }
  syncDepotVisuals(dt) { if (this._hasTarget) this.busDepots?.update(dt,this.target,this.q,this.isUnderground); }
  // 无轨电车架空线网
  _trolley() { try { this.trolley = buildTrolleyWires(this.city); this.root.add(this.trolley); } catch (e) { console.warn('[trolley]', e); this.trolley = null; } }
  /**
   * 地下模式提示（由 MetroView 每帧调用）：null = 地面；{mode:'transition'|'under', k}
   * under：雾/背景改为地下、暂停地表区块流式加载（已加载区块保留）；地表对象的隐藏由相机层完成（见 src/metro/API.md）
   */
  setUnderground(info) { this.ug = info && info.mode ? info : null; this.isUnderground = !!(this.ug && this.ug.mode === 'under'); }

  // ---------- 材质 ----------
  _materials() {
    const asphalt = asphaltTexture(), oldA = oldAsphaltTexture();
    this.roadMat = new THREE.MeshStandardMaterial({ map: asphalt, vertexColors: true, roughness: 0.92, metalness: 0 });
    this.roadOldMat = new THREE.MeshStandardMaterial({ map: oldA, vertexColors: true, roughness: 1, metalness: 0 });
    this.markMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.walkMat = new THREE.MeshStandardMaterial({ map: brickPaving(), vertexColors: true, roughness: 0.9 });
    const decal = (tex, color) => new THREE.MeshStandardMaterial({ map: tex, color, transparent: true, alphaTest: 0.3, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    this.railMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 });
    this.arrowMat = decal(arrowAtlas(), 0xf0f0ea); this.busTextMat = decal(busLaneText(), 0xffffff);
    this.tactileMat = new THREE.MeshStandardMaterial({ map: tactileTexture(), roughness: 0.8 });
    this.A = adAtlas(); this.adMat = new THREE.MeshStandardMaterial({ map: this.A.texture, emissive: 0xffffff, emissiveMap: this.A.texture, emissiveIntensity: 0.1, roughness: 0.5 });
    this.bmats = buildingMaterials(); this.buildingMats = Object.values(this.bmats);
    this.signMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0 });
    this.detailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    const city = this.city;
    this.SA = signAtlas(); this.roadNames = [...new Set(city.edges.filter(e => !e.closed).map(e => e.name))].slice(0, 64); this.NA = nameAtlas(this.roadNames);
    this.tsignMat = new THREE.MeshStandardMaterial({ map: this.SA.texture, roughness: 0.5, emissive: 0xffffff, emissiveMap: this.SA.texture, emissiveIntensity: 0.03, alphaTest: 0.2 });
    this.nameMat = new THREE.MeshStandardMaterial({ map: this.NA.texture, roughness: 0.5, emissive: 0xffffff, emissiveMap: this.NA.texture, emissiveIntensity: 0.03 });
    this.furnMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 });
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
    this.poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 });
    this.lampHeadMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffd9a0, emissiveIntensity: 0 });
    this.spotMat = new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, fog: true });
    this.litMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.15 });
    this.glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.5 });
    // 树木原型（非索引）：树干 + 5 种树冠
    const tg = (geo) => prepGeo(geo);
    const trunk = new THREE.CylinderGeometry(0.12, 0.2, 3, 5); trunk.translate(0, 1.5, 0);
    const cA = new THREE.IcosahedronGeometry(2.2, 0); cA.scale(1, 1.15, 1); cA.translate(0, 4.4, 0);
    const cB = new THREE.ConeGeometry(1.6, 4.5, 6); cB.translate(0, 4.6, 0);
    const cC = new THREE.DodecahedronGeometry(1.7, 0); cC.translate(0, 4.0, 0);
    const cD = new THREE.IcosahedronGeometry(1.2, 0); cD.scale(1, 2.6, 1); cD.translate(0, 6.0, 0);
    const cE = new THREE.IcosahedronGeometry(2.8, 0); cE.scale(1.15, 0.8, 1.15); cE.translate(0, 5.6, 0);
    this.treeProto = { trunk: tg(trunk), crowns: [cA, cB, cC, cD, cE].map(tg) };
    this.treeHue = [[0.26, 0.45, 0.27], [0.33, 0.4, 0.2], [0.17, 0.6, 0.35], [0.24, 0.5, 0.3], [0.21, 0.42, 0.32]];
  }

  // ---------- 光照 ----------
  _lights() {
    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a5546, 0.7);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun.shadow.camera.left = -90; this.sun.shadow.camera.right = 90; this.sun.shadow.camera.top = 90; this.sun.shadow.camera.bottom = -90;
    this.sun.shadow.camera.near = 10; this.sun.shadow.camera.far = 600; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
    this.root.add(this.hemi, this.sun, this.sun.target);
    this.scene.fog = new THREE.Fog(0xbfd4e6, 150, 1200);
    this.scene.background = new THREE.Color(0xbfd4e6);
    this.sky = new Sky(); this.root.add(this.sky.mesh);
    this._sunDir = new THREE.Vector3(0.3, 0.8, 0.4);
  }

  // ---------- 地面 / 片区底色 / 江 / 公园湖 ----------
  _ground() {
    const city = this.city, b = city.bounds, W = city.water, M = 1500;
    const X0 = b.minX - M, X1 = b.maxX + M, Z0 = b.minZ - M, Z1 = b.maxZ + M;
    // 地面：四叉细分格网；水面处挖空（叶子格完全位于水外才保留），片区格用铺装底色
    const grassB = new GeoBuilder(), paveB = new GeoBuilder();
    const solid = this.solidGround = new SolidGround(X0,Z0,X1,Z1);
    this.buriedLeaves = new Map();
    // 只有主城区包络需要100m铺装细分；外围是草地，勿将整个24km地图都细分。
    const core = MAIN_AREA;
    // 地铁：敞口段与出入口楼梯开口处地面挖洞（精确凸多边形裁剪）
    if (city.metro) { try { this.metroPerm = metroPermanent(city, getMetroLayout(city)); } catch (e) { console.warn('[metro]', e); this.metroPerm = null; } }
    const HG = new Map(), hkey = (i, j) => i * 100003 + j;
    for (const h of this.metroPerm ? this.metroPerm.holes : []) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of h) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      h.bb = [x0, z0, x1, z1];
      for (let i = Math.floor(x0 / 100); i <= Math.floor(x1 / 100); i++) for (let j = Math.floor(z0 / 100); j <= Math.floor(z1 / 100); j++) { const k = hkey(i, j); if (!HG.has(k)) HG.set(k, []); HG.get(k).push(h); }
    }
    const holesIn = (x, z, s) => { const out = new Set(); for (let i = Math.floor(x / 100); i <= Math.floor((x + s) / 100); i++) for (let j = Math.floor(z / 100); j <= Math.floor((z + s) / 100); j++) for (const h of HG.get(hkey(i, j)) || []) if (h.bb[0] < x + s && h.bb[2] > x && h.bb[1] < z + s && h.bb[3] > z) out.add(h); return [...out]; };
    const emit = (x, z, s) => {
      const hs = HG.size ? holesIn(x, z, s) : [];
      if (hs.length && s > 12.6) { const h = s / 2; emit(x, z, h); emit(x + h, z, h); emit(x, z + h, h); emit(x + h, z + h, h); return; }
      const cx = x + s / 2, cz = z + s / 2, hd = s * 0.7072, d = W.dist(cx, cz);
      const nearCore = cx + s / 2 > core.minX && cx - s / 2 < core.maxX && cz + s / 2 > core.minZ && cz - s / 2 < core.maxZ;
      if (d < -hd) return;
      if (d < hd + 2 || (nearCore && s > 100)) {
        if (s > 12.6) { const h = s / 2; emit(x, z, h); emit(x + h, z, h); emit(x, z + h, h); emit(x + h, z + h, h); return; }
        if (d < hd) return;
      }
      const ch = city.districtAt(cx, cz), district = city.districtOf && city.districtOf(cx, cz);
      // 低密外围保留草地底色，不把稀疏组团整体变成大片硬铺装。
      const pave = !district?.suburb && ch !== 'X' && ch !== 'W' && GROUND_TINT[ch] && ch !== 'P';
      const gb = pave ? paveB : grassB, k = pave ? 4 : 14;
      const tint = pave ? hex(GROUND_TINT[ch]) : (ch === 'P' ? [0.82, 0.95, 0.75] : [1, 1, 1]);
      const y = -0.06;
      if (hs.length) {
        for (const P of polyMinusMany([[x, z], [x + s, z], [x + s, z + s], [x, z + s]], hs)) for (let i = 1; i + 1 < P.length; i++) gb.tri([P[0][0], y, P[0][1]], [P[i][0], y, P[i][1]], [P[i + 1][0], y, P[i + 1][1]], [P[0][0] / k, P[0][1] / k], [P[i][0] / k, P[i][1] / k], [P[i + 1][0] / k, P[i + 1][1] / k], tint, [0, 1, 0]);
        return;
      }
      solid.mark(x,z,s);
      gb.quad([x, y, z], [x + s, y, z], [x + s, y, z + s], [x, y, z + s], [x / k, z / k], [(x + s) / k, z / k], [(x + s) / k, (z + s) / k], [x / k, (z + s) / k], tint, [0, 1, 0]);
    };
    for (let x = X0; x < X1; x += 400) for (let z = Z0; z < Z1; z += 400) emit(x, z, 400);
    const off = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 };
    const gt = grassTexture(); gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
    const pv = pavingTexture(); pv.wrapS = pv.wrapT = THREE.RepeatWrapping;
    this.groundMesh = new THREE.Mesh(grassB.build(), new THREE.MeshStandardMaterial({ map: gt, color: 0x9a9a8a, vertexColors: true, roughness: 1, ...off }));
    const paveMesh = this.groundPave = new THREE.Mesh(paveB.build(), new THREE.MeshStandardMaterial({ map: pv, vertexColors: true, roughness: 0.95, ...off }));
    this.groundMesh.receiveShadow = true; paveMesh.receiveShadow = true;
    // 江面 + 石砌护岸 + 滨江步道（桥下断开，避免与桥面共面）
    const wg = new GeoBuilder(), bank = new GeoBuilder();
    const bridges = city.edges.filter(e => e.bridge);
    const BG = new Map(); for (const e of bridges) { const A = city.nodes[e.a], B = city.nodes[e.b]; for (let t = 0; t <= 1; t += 0.05) { const k = Math.floor((A.x + (B.x - A.x) * t) / 100) * 100003 + Math.floor((A.z + (B.z - A.z) * t) / 100); if (!BG.has(k)) BG.set(k, new Set()); BG.get(k).add(e); } }
    const underBridge = (x, z, pad) => { const l = BG.get(Math.floor(x / 100) * 100003 + Math.floor(z / 100)); if (!l) return false; for (const e of l) { const A = city.nodes[e.a], dx = x - A.x, dz = z - A.z, al = dx * e.dir.x + dz * e.dir.z, lat = Math.abs(-dx * e.dir.z + dz * e.dir.x); if (al > -pad && al < e.length + pad && lat < city.edgeHalfWidth(e) + pad) return true; } return false; };
    for (const r of W.rivers) {
      const P = r.pts, hw = r.half, wy = WATER_Y - (r.id === 'main' ? 0 : 0.03);
      const nrm = (i) => { const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], dx = c.x - a.x, dz = c.z - a.z, L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L]; };
      for (let i = 0; i + 1 < P.length; i++) {
        const a = P[i], c = P[i + 1], na = nrm(i), nc = nrm(i + 1);
        wg.quad([a.x - na[0] * (hw + 4), wy, a.z - na[1] * (hw + 4)], [c.x - nc[0] * (hw + 4), wy, c.z - nc[1] * (hw + 4)], [c.x + nc[0] * (hw + 4), wy, c.z + nc[1] * (hw + 4)], [a.x + na[0] * (hw + 4), wy, a.z + na[1] * (hw + 4)], [0, 0], [0, 0], [0, 0], [0, 0], [1, 1, 1], [0, 1, 0]);
        for (const sd of [-1, 1]) {
          const A = [a.x + na[0] * hw * sd, a.z + na[1] * hw * sd], C = [c.x + nc[0] * hw * sd, c.z + nc[1] * hw * sd];
          const An = [na[0] * sd, na[1] * sd], Cn = [nc[0] * sd, nc[1] * sd];
          // 汇流处：护岸落在另一条河的水面内则不画
          if (W.dist((A[0] + C[0]) / 2 + An[0] * 3, (A[1] + C[1]) / 2 + An[1] * 3) < 0) continue;
          bank.quad([A[0], -0.05, A[1]], [C[0], -0.05, C[1]], [C[0] - Cn[0] * 3, WATER_Y - 0.5, C[1] - Cn[1] * 3], [A[0] - An[0] * 3, WATER_Y - 0.5, A[1] - An[1] * 3], [0, 0], [0, 0], [0, 0], [0, 0], hex('#8d8576'), [-An[0], 0.3, -An[1]]);
          const mx = (A[0] + C[0]) / 2, mz = (A[1] + C[1]) / 2;
          if (underBridge(mx, mz, 6)) continue;
          bank.quad([A[0], 0.0, A[1]], [C[0], 0.0, C[1]], [C[0] + Cn[0] * 18, 0.0, C[1] + Cn[1] * 18], [A[0] + An[0] * 18, 0.0, A[1] + An[1] * 18], [0, 0], [0, 0], [0, 0], [0, 0], hex('#b6ae9c'), [0, 1, 0]);
          bank.quad([A[0], 0.0, A[1]], [C[0], 0.0, C[1]], [C[0], 1.0, C[1]], [A[0], 1.0, A[1]], [0, 0], [0, 0], [0, 0], [0, 0], hex('#cfcac0'), [-An[0], 0, -An[1]]);
          bank.quad([A[0] + An[0] * 0.4, 0.0, A[1] + An[1] * 0.4], [C[0] + Cn[0] * 0.4, 0.0, C[1] + Cn[1] * 0.4], [C[0] + Cn[0] * 0.4, 1.0, C[1] + Cn[1] * 0.4], [A[0] + An[0] * 0.4, 1.0, A[1] + An[1] * 0.4], [0, 0], [0, 0], [0, 0], [0, 0], hex('#cfcac0'), [An[0], 0, An[1]]);
          bank.strip(A[0] + An[0] * 0.2, A[1] + An[1] * 0.2, C[0] + Cn[0] * 0.2, C[1] + Cn[1] * 0.2, 0.4, 1.0, hex('#d8d3c8'));
        }
      }
    }
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x3d6a80, roughness: 0.08, metalness: 0.35 });
    this.root.add(this.groundMesh, paveMesh, new THREE.Mesh(wg.build(), this.waterMat), Object.assign(new THREE.Mesh(bank.build(), this.vcMat), { receiveShadow: true }));
    // 公园：草坪 + 湖 + 园路（避开地标广场）
    const pk = new GeoBuilder(), lake = new GeoBuilder(), path = new GeoBuilder();
    for (const p of city.parks) {
      const ring = []; for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2; ring.push([p.x + Math.cos(a) * p.r, p.z + Math.sin(a) * p.r]); }
      pk.fan(p.x, p.z, ring, -0.03, [1, 1, 1], 12);
      if (p.lake) {
        const lr = [], cx = p.x + p.r * 0.2; for (let k = 0; k < 40; k++) { const a = k / 40 * Math.PI * 2; lr.push([cx + Math.cos(a) * p.r * 0.4 * (1 + 0.15 * Math.sin(a * 3)), p.z + Math.sin(a) * p.r * 0.34 * (1 + 0.1 * Math.cos(a * 2))]); }
        lake.fan(cx, p.z, lr, 0.02, [1, 1, 1]);
        const isl = []; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; isl.push([cx + 20 + Math.cos(a) * 26, p.z - 8 + Math.sin(a) * 18]); }
        pk.fan(cx + 20, p.z - 8, isl, 0.03, [1, 1, 1], 12);
      }
      for (let k = 0; k < 4; k++) {
        const a = k * 1.7 + 0.4, x0 = p.x - Math.cos(a) * p.r, z0 = p.z - Math.sin(a) * p.r, x1 = p.x + Math.cos(a) * p.r * 0.9, z1 = p.z + Math.sin(a) * p.r * 0.9;
        // 园路分段，跳过地标广场与湖面
        const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 20);
        for (let i = 0; i < n; i++) { const xa = x0 + (x1 - x0) * i / n, za = z0 + (z1 - z0) * i / n, xb = x0 + (x1 - x0) * (i + 1) / n, zb = z0 + (z1 - z0) * (i + 1) / n, mx = (xa + xb) / 2, mz = (za + zb) / 2;
          if (city.inLandmark(mx, mz, 4) || (p.lake && Math.hypot(mx - p.x - p.r * 0.2, mz - p.z) < p.r * 0.45) || (city._roadDist && city._roadDist(mx, mz) < 1)) continue;
          path.strip(xa, za, xb, zb, 4, 0.005, hex('#c9b99a')); }
      }
    }
    const pgt = grassTexture(); pgt.wrapS = pgt.wrapT = THREE.RepeatWrapping;
    this.parkMesh = new THREE.Mesh(pk.build(), new THREE.MeshStandardMaterial({ map: pgt, roughness: 1, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 2 })); this.parkMesh.receiveShadow = true;
    this.root.add(this.parkMesh, new THREE.Mesh(lake.build(), this.waterMat), new THREE.Mesh(path.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 0.2, polygonOffsetUnits: 1 })));
    this.farmMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 2 });

  }

  // ---------- 区块索引（每条非全局边、路口、站点、斑马线、地块、农田分配到区块）----------
  _index() {
    const city = this.city, idx = new Map();
    const C = (x, z) => { const k = chunkKey(x, z); if (!idx.has(k)) idx.set(k, { edges: [], nodes: [], stops: [], cws: [], lots: [], farms: [], trees: null }); return idx.get(k); };
    this.globalEdges = [];
    for (const e of city.edges) {
      if (GLOBAL_EDGE(e)) { this.globalEdges.push(e); continue; }
      const A = city.nodes[e.a], B = city.nodes[e.b], c = C((A.x + B.x) / 2, (A.z + B.z) / 2);
      c.edges.push(e); c.ext = Math.max(c.ext || 0, e.length / 2 - CHUNK * 0.5);   // 长路段：区块提前加载
    }
    this.globalNodes = [];
    for (const n of city.nodes) { if (n.outer && n.edges.every(id => GLOBAL_EDGE(city.edges[id]))) this.globalNodes.push(n); else C(n.x, n.z).nodes.push(n); }
    for (const s of city.stops) C(s.x, s.z).stops.push(s);
    for (const c of city.crosswalks) C(c.x, c.z).cws.push(c);
    for (const l of city.buildingLots) if(!l.customShell) C(l.x, l.z).lots.push(l);
    for (const f of city.farms || []) C(f.x, f.z).farms.push(f);
    for (const f of city.forests || []) C(f.x, f.z);
    for (const p of city.parks) C(p.x, p.z);
    // Reindexing is also the invalidation boundary for an in-place map reload.
    if (this._cjob) { this._cjob.gen.return(); this._cjob = null; }
    this.signPlacements = createRoadSignIndex(city);
    this.chunkIdx = idx;
  }

  // 一组几何 → Mesh 列表加到 grp
  _addRoadSet(G, grp, shadow = true) {
    const add = (geo, m, cast) => { if (!geo.attributes.position.count) { geo.dispose(); return; } const me = new THREE.Mesh(geo, m); me.receiveShadow = true; me.castShadow = !!cast && shadow; grp.add(me); };
    add(G.road, this.roadMat); add(G.roadOld, this.roadOldMat); add(G.mark, this.markMat); add(G.walk, this.walkMat, true);
    add(G.green, this.vcMat); add(G.arrows, this.arrowMat); add(G.busText, this.busTextMat); add(G.rail, this.railMat, true);
    add(G.tactile, this.tactileMat); add(G.shoulder, this.vcMat, true);
  }
  // ---------- 常驻：长路段（外围道路、桥、贯穿干道的长段）+ 远景路面 ----------
  _globalRoads() {
    const city = this.city;
    this.globalGrp = new THREE.Group(); this.root.add(this.globalGrp);
    this._addRoadSet(buildRoadGeometry(city, this.globalEdges, this.globalNodes, [], []), this.globalGrp);
    const islands = buildRoundaboutIslands(city);
    if (islands.attributes.position.count) {
      const mesh = new THREE.Mesh(islands, this.vcMat); mesh.receiveShadow = true; this.globalGrp.add(mesh);
    } else islands.dispose();
    this.globalGrp.add(buildRoadSigns(city, this.globalEdges, this.signPlacements));
    // 按实际chunk归属掩码切换远近顶面；半径裁剪会在已加载chunk外缘留下重叠面/z-fighting。
    this._farMaskData = new Uint8Array(128 * 128 * 4);
    this._farMask = new THREE.DataTexture(this._farMaskData, 128, 128, THREE.RGBAFormat);
    this._farMask.minFilter = this._farMask.magFilter = THREE.NearestFilter; this._farMask.generateMipmaps = false; this._farMask.needsUpdate = true;
    const farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 0.3, polygonOffsetUnits: 1 });
    farMat.onBeforeCompile = (sh) => {
      sh.uniforms.uFarChunks = { value: this._farMask };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 farChunk; varying vec2 vFarChunk;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFarChunk = farChunk;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFarChunk; uniform sampler2D uFarChunks;').replace('void main() {', 'void main() {\n  if (texture2D(uFarChunks, vFarChunk).r > 0.5) discard;');
    };
    this.farRoads = new THREE.Mesh(buildFarRoads(city), farMat);
    this.farRoads.receiveShadow = true; this.root.add(this.farRoads);
    // 外围道路的路灯和行道树（常驻）
    const { trees, lamps } = streetFurniture(city, rnd32(5), this.globalEdges, () => false);
    // 外围树木稀疏：只保留 1/3
    this._addTreesLamps(trees.filter((t, i) => i % 3 === 0), lamps, this.globalGrp);
  }
  _treeGeometry(trees) {
    const gen=this._treeGeometrySteps(trees,false);for(;;){const r=gen.next();if(r.done)return r.value;}
  }
  *_treeGeometrySteps(trees,staged=true) {
    const tb = new GeoBuilder(), cb = new GeoBuilder(), col = new THREE.Color();
    const n = Math.floor(trees.length * QUAL[this.q].trees);
    for (let i = 0; i < n; i++) {
      if(staged&&i>0&&i%12===0)yield;
      const t = trees[i], k = t.kind, [h, s, l] = this.treeHue[k];
      col.setHSL(h + (t.c - 0.5) * 0.06, s, l + (t.c - 0.5) * 0.1);
      tb.addGeo(this.treeProto.trunk, t.x, 0, t.z, t.c * 6, t.s, t.s * (k === 3 ? 1.6 : 1), t.s, [0.36, 0.26, 0.19]);
      cb.addGeo(this.treeProto.crowns[k], t.x, 0, t.z, t.c * 6, t.s, t.s, t.s, [col.r, col.g, col.b]);
    }
    return [tb,cb];
  }
  _addTreesLamps(trees,lamps,grp){
    const gen=this._addTreesLampsSteps(trees,lamps,grp,false);for(;;)if(gen.next().done)return;
  }
  *_addTreesLampsSteps(trees,lamps,grp,staged=true){
    const [tb,cb]=yield* this._treeGeometrySteps(trees,staged);
    const pole = new GeoBuilder(), head = new GeoBuilder(), spot = new GeoBuilder();
    yield* buildLampGeoSteps(lamps,pole,head,spot,staged);
    const add = function*(gb,m,cast){if(!gb.count)return;if(staged)yield;const geo=staged?yield* gb.buildSteps():gb.build();const me=new THREE.Mesh(geo,m); me.castShadow = !!cast; me.receiveShadow = !!cast; grp.add(me); return me; };
    const trunk=yield* add(tb,this.treeMat,true),crown=yield* add(cb,this.treeMat,true);
    if(trees.length && grp!==this.globalGrp){
      vegetation.set(grp,{trees,count:Math.floor(trees.length*QUAL[this.q].trees),trunk,crown});
    }
    yield* add(pole,this.poleMat,true);yield* add(head,this.lampHeadMat);yield* add(spot,this.spotMat);
  }

  // ---------- 远景天际线：较高建筑按 2km 瓦片各一个 InstancedMesh（可视锥剔除）----------
  _skyline() {
    const lots = this.city.buildingLots.filter(l => l.h >= 12 && !l.customShell);
    // 修复轮 3（U02）：远景楼是全场景三角形的大头（均衡档 300 万里占 110 万）。两处削减：
    //  1) 盒子不要底面（永远看不见）：每栋 12 → 10 个三角形；
    //  2) 整片瓦片按距离剔除：超出雾的可见距离（viewDist）的瓦片不画，见 _cullSky()。以前只做视锥剔除，朝市中心看时全城的楼都在画。
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    // Two contiguous ranges in ONE immutable index buffer. Keep the original
    // order, attributes, instance prefix and sort sphere in either range.
    const ix = geo.index.array, full = [], walls = [];
    for (const {start, count} of geo.groups) {
      const ny = geo.attributes.normal.getY(ix[start]);
      if (ny < 0) continue;
      for (let j = start; j < start + count; j++) {
        full.push(ix[j]); if (ny === 0) walls.push(ix[j]);
      }
    }
    geo.setIndex(full.concat(walls)); geo.clearGroups();
    const restore = this._restoreSkyRange = () => geo.setDrawRange(0, full.length);
    restore();
    const m = new THREE.MeshStandardMaterial({ roughness: 0.9, emissive: 0xffd28a, emissiveIntensity: 0 });
    function chooseRange(renderer, scene, camera, geometry, material) {
      if (geometry === geo && material === m && !scene.overrideMaterial && !renderer.xr?.isPresenting &&
          !this.castShadow && !this.receiveShadow && this.matrixWorld.equals(skyIdentity) &&
          m.side === THREE.FrontSide && !m.transparent && !m.wireframe && !m.displacementMap &&
          (m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile || m.onBeforeCompile === guardedLights) &&
          belowSkyRoofs(camera)) geo.setDrawRange(full.length, walls.length);
      else restore();
    }
    const TS = 2000, tk = (l) => Math.floor((l.x + 20000) / TS) * 1000 + Math.floor((l.z + 20000) / TS);
    const groups = new Map(); for (const l of lots) { const k = tk(l); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l); }
    const col = new THREE.Color();
    this.skyMat = m; this._skyByChunk = new Map(); this.skyTiles = [];
    for (const [, list] of groups) {
      const sky = new THREE.InstancedMesh(geo, m, list.length);
      list.forEach((l, i) => {
        sky.setMatrixAt(i, this._skyMat(l));
        col.set(SKY_COL[l.type] || '#c8c4bc').multiplyScalar(0.9 + (l.v || 0.5) * 0.2); sky.setColorAt(i, col);
        const k = chunkKey(l.x, l.z); if (!this._skyByChunk.has(k)) this._skyByChunk.set(k, []); this._skyByChunk.get(k).push([sky, i]);
      });
      // _skyMat uses only yaw and positive scales. skyStream takes an immutable
      // copy; loading a block toggles enabled bits, never scales a building to 0.
      const safe = list.every(l => l.w >= 6 && l.w <= 512 && l.d >= 6 && l.d <= 512 &&
        l.h >= 12 && l.h <= 1024 && Number.isFinite(l.rot) && Math.abs(l.x) <= 20000 && Math.abs(l.z) <= 20000);
      sky.onBeforeRender = safe ? chooseRange : restore;
      sky.onBeforeShadow = restore;
      sky.computeBoundingSphere(); sky.stream = skyStream(sky);
      sky.castShadow = false; sky.receiveShadow = false;
      this.root.add(sky); this.skyTiles.push(sky);
    }
  }
  /**
   * 修复轮 3（U02）：按距离剔除常驻的大块几何体 —— 远景楼瓦片、地铁结构瓦片和地铁常驻构件。
   * 这些东西以前只做视锥剔除：朝市中心看时，雾里根本看不见的几公里外的楼和地铁隧道都在画。
   * 现在超出雾的可见距离（viewDist × 1.05）的整块不画。每移动 80 m 或视距变化时重算一次。返回 [在画的块数, 总块数]。
   */
  _cullSky(force = false) {
    const t = this.target, far = ((this.gfx && this.gfx.viewDist) || QUAL[this.q].viewDist) * 1.05, c = this._skyCull || (this._skyCull = { x: Infinity, z: Infinity, far: 0, on: 0, n: 0, list: null });
    if (!c.list) {
      c.list = [];
      const push = (o) => {
        if (!o.isMesh || !o.geometry) return;
        if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); c.list.push([o, o.boundingSphere.clone()]); return; }
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        o.updateWorldMatrix(true, false); c.list.push([o, o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld)]);
      };
      for (const sky of this.skyTiles || []) push(sky);
      for (const m of this.metroMeshes || []) { if (m.isMesh) push(m); else m.traverse(push); }
    }
    if (!force && c.far === far && Math.hypot(t.x - c.x, t.z - c.z) < 80) return [c.on, c.list.length];
    c.x = t.x; c.z = t.z; c.far = far; c.on = 0;
    for (const [o, bs] of c.list) { const on = Math.hypot(bs.center.x - t.x, bs.center.z - t.z) - bs.radius < far; o.visible = on; if (on) c.on++; }
    return [c.on, c.list.length];
  }
  _skyMat(l) { return mat(l.x, 0, l.z, l.rot, l.w * 0.98, l.h + (l.type === 'oldres' || l.type === 'house' || l.type === 'arcade' || l.type === 'courtyard' ? 2 : 0), l.d * 0.98); }
  _skyShow(k, on) {
    if (this._farMaskData) {
      const [i, j] = chunkCoords(k);
      if (i >= 0 && j >= 0 && i < 128 && j < 128) { this._farMaskData[(j * 128 + i) * 4] = on ? 0 : 255; this._farMask.needsUpdate = true; }
    }
    const ids = this._skyByChunk.get(k); if (!ids) return;
    for (const [sky, i] of ids) sky.stream.enabled[i] = on ? 1 : 0;
  }

  // ---------- 地标（常驻，远处也可见）----------
  _landmarks() {
    const L = buildLandmarks(this.city);
    this.railSigns = railSigns(this.city);
    if (this.railSigns) this.root.add(this.railSigns);
    const signs = transportSigns(this.city);
    if (signs) this.root.add(signs);
    const add = (geo, m) => { const me = new THREE.Mesh(geo, m); me.castShadow = true; me.receiveShadow = true; this.root.add(me); return me; };
    this.lmMeshes = [add(L.main, this.detailMat), add(L.glass, this.glassMat), add(L.lit, this.litMat)];
    this.streetFronts = new StreetFronts(this.root);
    this.halls=new HallRenderer(this.city,this.root);
    this.facadeDetails = buildFacadeDetails(this.city,this.detailMat);
    for(const detail of this.facadeDetails) this.root.add(detail.root);
  }

  // ---------- 流式区块 ----------
  _buildChunk(k) { const g = this._chunkSteps(k); for (;;) { const r = g.next(); if (r.done) return r.value; } }
  // 区块分步构建：道路/标牌 → 建筑 → 候车亭 → 街道家具 → 树/路灯 → 农田；取消时释放未挂载几何与自有图集
  *_chunkSteps(k) {
    const T = () => (typeof performance !== 'undefined' ? performance : Date).now();
    let t0 = T(), acc = 0; const SM = this.stats.stageMax || (this.stats.stageMax = {}); const lap = (nm = 'end') => { const n = T(); acc += n - t0; this.stats.stepMax = Math.max(this.stats.stepMax || 0, n - t0); SM[nm] = Math.max(SM[nm] || 0, +(n - t0).toFixed(1)); return n; };
    const city = this.city, it = this.chunkIdx.get(k), grp = new THREE.Group();
    const [cx, cz] = chunkCenter(k); grp.userData = { cx, cz, k };
    // 索引偏移变大不应重排旧城建筑细节/家具的随机种子。
    const seedKey = Math.floor((cx + 12000) / CHUNK) * 1000 + Math.floor((cz + 12000) / CHUNK);
    let committed = false;
    // Relay cancellation into any suspended child; its own finally block owns
    // resources not yet attached to grp. Keep the stage accounting across yields.
    const paced = function*(gen, label){
      let q;
      try { while (!(q=gen.next()).done) { lap(label); yield; t0=T(); } return q.value; }
      finally { if (!q?.done) gen.return(); }
    };
    try {
    if (it) {
      if (it.edges.length || it.nodes.length) { this._addRoadSet(yield* paced(buildRoadGeometrySteps(city, it.edges, it.nodes, it.stops, it.cws),'roads'), grp); lap('roads'); yield; t0 = T(); }
      if (it.edges.length) { grp.add(yield* paced(buildRoadSignsSteps(city,it.edges,this.signPlacements),'roadSigns')); lap('roadSigns'); yield; t0 = T(); }
      if (it.lots.length) {
        const B = yield* paced(buildBuildingsSteps(it.lots, rnd32(seedKey + 11), this.A),'buildings');
        for (const key of Object.keys(B.geos)) { const m = new THREE.Mesh(B.geos[key], this.bmats[key]); m.castShadow = true; m.receiveShadow = true; grp.add(m); }
        const d = new THREE.Mesh(B.detail, this.detailMat); d.castShadow = QUAL[this.q].detail; d.receiveShadow = true; d.userData.detail = true;
        grp.add(d, new THREE.Mesh(B.sign, this.signMat), new THREE.Mesh(B.ads, this.adMat), Object.assign(new THREE.Mesh(B.ground, this.vcMat), { receiveShadow: true }));
      }
      lap('buildings'); yield; t0 = T();
      yield* paced(this._chunkSheltersSteps(it.stops,grp),'shelters');
      lap('shelters'); yield; t0 = T();
      // 街道家具
      const F=yield* paced(buildFurnitureSteps(city,rnd32(seedKey+77),this.SA.uv,this.NA.uv,this.roadNames,it.edges,it.stops),'furniture');
      const fb = { furn: new GeoBuilder(), sign: new GeoBuilder(), name: new GeoBuilder(), mark: new GeoBuilder() };
      for (const c of F.values()) for (const key of Object.keys(fb)) { const src = c[key]; if (src.count) fb[key].addRaw(src); }
      const addF = function*(gb,m,cast){if(!gb.count)return;const me=new THREE.Mesh(yield* gb.buildSteps(),m); me.castShadow = !!cast; me.receiveShadow = true; me.userData.furn = !!cast; grp.add(me); };
      yield* paced(addF(fb.furn,this.furnMat,this.q==='high'),'furniture');yield* paced(addF(fb.sign,this.tsignMat),'furniture');yield* paced(addF(fb.name,this.nameMat),'furniture');yield* paced(addF(fb.mark,this.markMat),'furniture');
      lap('furniture'); yield; t0 = T();
      // 树 + 路灯
      const x0 = cx - CHUNK / 2, z0 = cz - CHUNK / 2;
      const {trees,lamps}=yield* paced(streetFurnitureSteps(city,rnd32(seedKey+5),it.edges,(x,z)=>x>=x0&&x<x0+CHUNK&&z>=z0&&z<z0+CHUNK,{x0,z0,x1:x0+CHUNK,z1:z0+CHUNK}),'trees');
      yield* paced(this._addTreesLampsSteps(trees,lamps,grp),'trees');
      lap('trees'); yield; t0 = T();
      // 农田
      if (it.farms.length) {
        const farm = new GeoBuilder(), cropC = [hex('#7da348'), hex('#c8b45a'), hex('#5f8f3a'), hex('#9b7a4c')];
        for (const f of it.farms) {
          const c = cropC[f.crop];
          farm.box(f.x, -0.03, f.z, f.w, 0.03, f.d, f.rot, c.map(v => v * 0.85));
          if (f.crop !== 3) for (let q = -f.w / 2 + 2; q < f.w / 2 - 1; q += 3) { const ox = Math.cos(f.rot) * q, oz = -Math.sin(f.rot) * q; farm.box(f.x + ox, 0, f.z + oz, 1.2, f.crop === 1 ? 0.6 : 0.3, f.d - 2, f.rot, c); }
        }
        grp.add(Object.assign(new THREE.Mesh(farm.build(), this.farmMat), { receiveShadow: true }));
      }
    }
    // 可见索引也纳入原先的分帧预算，避免驶入高密度街区时把所有材质的准备
    // 工作挤在区块最后一步；同步 prime 仍会完整跑完所有步骤再显示。
    for (const o of grp.children) {
      yield* paced(prepareBlockMeshSteps(o,cx,cz),'visibility');
      if (T() - t0 >= 2) { lap('visibility'); yield; t0 = T(); }
    }
    // The freeze helper would scan every geometry for a bounding box after
    // attachment. Complete those exact local bounds in the staged producer,
    // while the block is still private. No partly prepared object is rendered.
    {
      const objects=[];grp.traverse(o=>objects.push(o));
      const bounds=function*(o){
        const g=o.geometry,a=g?.attributes.position;
        if(!g||g.boundingBox||o.isLight||o.isLOD||o.isSkinnedMesh||o.isInstancedMesh||o.frustumCulled===false||o.material?.displacementMap)return;
        if(!a||a.isGLBufferAttribute||Object.keys(g.morphAttributes).length||a.isInterleavedBufferAttribute){g.computeBoundingBox();return;}
        const box=new THREE.Box3(),v=new THREE.Vector3();
        for(let i=0;i<a.count;i++){if(i&&i%8192===0)yield;box.expandByPoint(v.fromBufferAttribute(a,i));}
        g.boundingBox=box;
      };
      for(const o of objects){yield* paced(bounds(o),'visibility');if(T()-t0>=2){lap('visibility');yield;t0=T();}}
    }
    this.chunkRoot.add(grp);
    // Streamed blocks contain only fixed meshes. Timetables and lighting
    // animate via textures or material uniforms. No vehicles live here.
    freezeCityBlock(grp);
    this.chunks.set(k, grp); committed = true;
    this._skyShow(k, false);
    this.stats.chunksBuilt++;
    lap(); this.stats.buildMs += acc;
    return grp;
    } finally { if (!committed) this._disposeChunkGroup(grp); }
  }
  _disposeChunkGroup(g) {
    g.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.userData.dispose) o.userData.dispose();
      if (o.userData.ownMat) { this.signMats.delete(o.material); if (o.material.map&&!o.userData.arrivalBoard) o.material.map.dispose(); o.material.dispose(); }
    });
  }
  _freeChunk(k) {
    const g = this.chunks.get(k); if (!g) return;
    this._disposeChunkGroup(g);
    this.chunkRoot.remove(g); this.chunks.delete(k);
    this._skyShow(k, true);
  }

  _changeBlockQuality(q,near) {
    // A suspended generator may already have produced geometry with the old
    // flags. Its finally block also owns any uncommitted arrival-board atlas.
    if(this._cjob){this._cjob.gen.return();this._cjob=null;}
    const jobs = [], v = this._lastT, speed = v ? Math.hypot(v.vx,v.vz) : 0;
    const ahead = this.isUnderground ? 0 : Math.min(500, speed * 6);
    for (const [k,grp] of this.chunks) {
      const {cx,cz} = grp.userData;
      const d = distanceToBlock(this.target, cx, cz, this.chunkIdx.get(k), v, speed, ahead);
      if (d >= near) { this._freeChunk(k); continue; }
      for (const o of grp.children) {
        if (o.userData.detail) o.castShadow = QUAL[q].detail;
        if (this.furnMat && o.material === this.furnMat) o.userData.furn = o.castShadow = q === 'high';
      }
      const a = vegetation.get(grp);
      if (a && Math.floor(a.trees.length * QUAL[q].trees) !== a.count) jobs.push({k,d});
    }
    // Store keys only. A teleport can free a block before its pending swap.
    this._treeJobs=jobs.sort((a,b)=>b.d-a.d);
  }
  _applyTreeJobs(deadline) {
    const jobs=this._treeJobs;
    const T = typeof performance !== 'undefined' ? performance : Date;
    while (jobs?.length && (deadline === Infinity || T.now() < deadline)) {
      const grp=this.chunks.get(jobs.pop().k),a=vegetation.get(grp);
      if(!a)continue;
      const count=Math.floor(a.trees.length*QUAL[this.q].trees);
      if(count===a.count)continue;
      const [tb,cb]=this._treeGeometry(a.trees);
      const {cx,cz}=grp.userData;
      const swap=(old,gb)=>{
        if(!gb.count){
          if(old){grp.remove(old);old.geometry.dispose();}
          return null;
        }
        const geo=gb.build();
        let o=old;
        if(o){
          o.geometry.dispose();o.geometry=geo;
          o.onBeforeRender=THREE.Object3D.prototype.onBeforeRender;
          o.onBeforeShadow=THREE.Object3D.prototype.onBeforeShadow;
          o.position.set(0,0,0);
        }else{
          o=new THREE.Mesh(geo,this.treeMat);o.castShadow=o.receiveShadow=true;grp.add(o);
        }
        prepareBlockMesh(o,cx,cz);
        return o;
      };
      a.trunk=swap(a.trunk,tb);a.crown=swap(a.crown,cb);a.count=count;
      freezeCityBlock(grp);
      this.stats.treeSwaps=(this.stats.treeSwaps||0)+1;
    }
  }
  // 按相机位置更新区块：近处构建（每帧最多 maxBuild 个，最近优先），远处释放
  // maxBuild > 1：同步构建最多 maxBuild 个（prime）；否则分帧：每帧在 budgetMs 内推进当前区块的构建步骤
  _streamChunks(maxBuild = 1, budgetMs = this.chunkBudgetMs || 5, maxSpeed = Infinity) {
    // 修复轮 2（U06）：细节半径取“画质档位 × 视距倍率”的结果（this.gfx.near），不再直接读全局档位表；prime() 用 _nearOverride 临时收小
    const t = this.target, near = this._nearOverride ?? this.nearRadius(), freeR = near + CHUNK * 1.2;
    this._cullSky();
    const want = [];
    // 行进方向前瞻（目标点速度，平滑）：前方区块优先、并提前 ~6 s 的距离开始构建
    const now = (typeof performance !== 'undefined' ? performance : Date).now(), lt = this._lastT || (this._lastT = { x: t.x, z: t.z, ms: now, vx: 0, vz: 0 });
    { const dts = (now - lt.ms) / 1000; if (dts > 0.001) { const jx = t.x - lt.x, jz = t.z - lt.z, k = Math.min(1, dts * 2); if (Math.hypot(jx, jz) > 300) { lt.vx = lt.vz = 0; } else { lt.vx += (jx / dts - lt.vx) * k; lt.vz += (jz / dts - lt.vz) * k; } lt.x = t.x; lt.z = t.z; lt.ms = now; } }
    const spd = Math.hypot(lt.vx, lt.vz), ahead = maxSpeed < Infinity ? 0 : Math.min(500, spd * 6);      // 在地下只补建身边的区块，不做行进前瞻
    if (spd > maxSpeed) {
      this._frameBuildBudget?.remaining('world', budgetMs, false);
      return 0;
    }
    const r = Math.ceil(near / CHUNK) + 2;
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const k = chunkKey(t.x + i * CHUNK, t.z + j * CHUNK), [cx, cz] = chunkCenter(k);
      const it = this.chunkIdx.get(k); if (!it || this.chunks.has(k)) continue;
      const d = distanceToBlock(t, cx, cz, it, lt, spd, ahead);
      if (d < near) want.push([d, k]);
    }
    want.sort((a, b) => a[0] - b[0]);
    if (maxBuild > 1 && this._treeJobs?.length) this._applyTreeJobs(Infinity);
    if (maxBuild > 1) { if (this._cjob) { for (;;) { if (this._cjob.gen.next().done) break; } this._cjob = null; } for (let i = 0; i < Math.min(maxBuild, want.length); i++) if (!this.chunks.has(want[i][1])) this._buildChunk(want[i][1]); }
    else {
      if (this._cjob && !want.some(w => w[1] === this._cjob.k)) {
        // Finish a nearly admitted tile when motion straddles the edge; never keep a stale job on teleport.
        const k = this._cjob.k, [cx, cz] = chunkCenter(k);
        if (!this.chunkIdx.has(k) || this.chunks.has(k) || !(Math.hypot(cx-t.x, cz-t.z) < near+CHUNK)) {
          this._cjob.gen.return(); this._cjob = null;
        }
      }
      const T = (typeof performance !== 'undefined' ? performance : Date), t0 = T.now();
      const budget=this._frameBuildBudget, allowance=budget?budget.remaining('world',budgetMs,!!(this._cjob || want.length || this._treeJobs?.length)):budgetMs;
      if(allowance>0)try {
      if(this._treeJobs?.length)this._applyTreeJobs(t0+allowance);
      while (T.now() - t0 < allowance) {
        if (!this._cjob) { const w = want.find(w => !this.chunks.has(w[1])); if (!w) break; this._cjob = { k: w[1], gen: this._chunkSteps(w[1]) }; }
        if (this._cjob.gen.next().done) {
          const i = want.findIndex(w => w[1] === this._cjob.k);
          if (i >= 0) want.splice(i, 1); // a retained edge job may no longer be in want
          this._cjob = null;
        }
      }
      } finally { budget?.charge('world', T.now()-t0); }
    }
    for (const [k, g] of this.chunks) { const it = this.chunkIdx.get(k), dx = g.userData.cx - t.x, dz = g.userData.cz - t.z, L = Math.hypot(dx, dz); const fw = spd > 1 ? Math.max(0, (dx * lt.vx + dz * lt.vz) / ((L || 1) * spd)) * ahead : 0; const d = L - CHUNK * 0.71 - (it && it.ext || 0) * 0.5 - fw; if (d > freeR) this._freeChunk(k); }
    return maxBuild > 1 ? want.length - Math.min(maxBuild, want.length) : want.filter(w => !this.chunks.has(w[1])).length;
  }
  /** 立即构建相机周围所有近区块（首屏 / 传送后） */
  prime(v, radius = 420, force = false) {
    if (v) this.setCameraTarget(v);
    const keep = this.nearRadius();
    this._nearOverride = force ? radius : Math.min(keep, radius);
    try { while (this._streamChunks(64) > 0); } finally { this._nearOverride = null; }
  }

  // 入场时目标点固定，按最近优先每次建两块，按剩余数量回报真实进度。
  // 游戏中传送仍使用上方的同步 prime()；首帧不再重复构建周边。
  *entrySteps(v, radius = 420) {
    this.setCameraTarget(v);
    this.halls?.update(v,!!this.walking,false,0,0,true);
    this._nearOverride = Math.min(this.nearRadius(), radius);
    try {
      let total = 0, left;
      yield [74, '正在构建周边街区…'];
      while ((left = this._streamChunks(2)) > 0) {
        if (!total) total = left + 2;
        const done = total - left;
        yield [74 + 16 * done / total, '正在构建周边街区 · ' + done + '/' + total];
      }
      this._primed = true;
    } finally { this._nearOverride = null; }
  }

  /** 近处细节区块的构建半径（m） */
  nearRadius() { return (this.gfx && this.gfx.near) || QUAL[this.q].near; }

  // ---------- 地铁（地面以上结构，按瓦片常驻）----------
  _metro() {
    this.metroMeshes = [];
    const tiles = buildMetroGeometry(this.city);
    this.metroDarkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    for (const t of tiles.values()) {
      const add = (gb, m, cast) => { if (!gb.count) return; const me = new THREE.Mesh(gb.build(), m); me.castShadow = cast; me.receiveShadow = true; this.root.add(me); this.metroMeshes.push(me); };
      add(t.main, this.detailMat, true); add(t.glass, this.glassMat, false); add(t.lit, this.litMat, false); add(t.dark, this.metroDarkMat, false);
      const signs = entranceSignMesh(t.entrances);
      if (signs) { this.root.add(signs); this.metroMeshes.push(signs); }
    }
    // 常驻：敞口段/洞口段区间结构、出入口亭内楼梯开口段与深处盖板（见 src/metro/render.js metroPermanent）
    if (this.metroPerm) { this.root.add(this.metroPerm.group); this.metroMeshes.push(this.metroPerm.group); }
    this.ug = null; this.isUnderground = false;
  }
  // ---------- 站台：随区块构建（每区块一张小图集）----------
  _shelters() {
    this.signMats = new Set(); this.arrivalBoardAtlases = new Set();
    this._brtGates=new Map(); this._movingGates=new Set();
    this._arrivalSnapshot = { arrivals: new Map(), tod: 12, weather: 'clear', simT: 0, timeScale: 4 };
    this.shelterFrameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
    this.shelterGlassMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.35, roughness: 0.1, depthWrite: false });
  }
  _chunkShelters(stops,grp){
    const gen=this._chunkSheltersSteps(stops,grp,false);for(;;)if(gen.next().done)return;
  }
  *_chunkSheltersSteps(stops,grp,staged=true){
    if(!stops.length)return;
    const boards=stopBoards(this.city,stops);
    const atlas=yield* stopSignAtlasSteps(boards,this.city.lines,this.city.stops,staged);
    let completed=false;
    try {
    if(staged)yield;
    const arrivals=arrivalBoardAtlas(boards,this.city.lines,this.city.stops,this._arrivalSnapshot);
    arrivals.stops = stops;
    this.arrivalBoardAtlases.add(arrivals);
    const oldDispose = grp.userData.dispose;
    grp.userData.dispose = () => { this.arrivalBoardAtlases.delete(arrivals); arrivals.dispose(); oldDispose?.(); };
    if(staged)yield;const G=yield* buildSheltersSteps(this.city,atlas,stops,arrivals,staged);
    if(G.gates.length){
      for(const gate of G.gates)this._brtGates.set(gate.stop.id,gate);
      const dispose=grp.userData.dispose;
      grp.userData.dispose=()=>{
        for(const g of G.gates){
          if(this._brtGates.get(g.stop.id)===g)this._brtGates.delete(g.stop.id);
          this._movingGates.delete(g);
        }
        dispose();
      };
    }
    const metroGuide = entranceSignMesh(G.metroSigns);
    if (metroGuide) { metroGuide.userData.ownMat = true; grp.add(metroGuide); }
    const fm = new THREE.Mesh(G.frame, this.shelterFrameMat); fm.castShadow = true; fm.receiveShadow = true;
    grp.add(fm, new THREE.Mesh(G.glass, this.shelterGlassMat));
    G.signs.forEach((g, i) => {
      const m = new THREE.MeshStandardMaterial({ map: atlas.textures[i], roughness: 0.5, emissive: 0xffffff, emissiveMap: atlas.textures[i], emissiveIntensity: this._signE || 0.38 });
      const me = new THREE.Mesh(g, m); me.userData.ownMat = true; this.signMats.add(m); grp.add(me);
    });
    G.arrivalScreens.forEach((g, i) => {
      if (!g.attributes.position?.count) { g.dispose(); return; }
      const m = new THREE.MeshBasicMaterial({ map: arrivals.textures[i], toneMapped: false, side: THREE.DoubleSide });
      const me = new THREE.Mesh(g, m); me.userData.ownMat = true; me.userData.arrivalBoard = true; grp.add(me);
    });
    completed=true;
    }finally{
      if(!completed){for(const t of atlas.textures)if(!grp.children.some(o=>o.material?.map===t))t.dispose();}
    }
  }
  syncPlatformGates(buses,player,stop,doorT){
    if(!this._brtGates?.size)return;
    for(const gate of this._movingGates)gate.reset();
    for(const b of buses){
      if(b.curStop==null||!(b.doorT>0)||b.depotBoarding)continue;
      const gate=this._brtGates.get(b.curStop);
      if(gate){this._movingGates.add(gate);gate.add(b);}
    }
    if(player&&stop!=null&&doorT.some(t=>t>0)){
      const gate=this._brtGates.get(stop);
      if(gate){this._movingGates.add(gate);gate.add(player,doorT);}
    }
    for(const gate of this._movingGates)if(!gate.commit())this._movingGates.delete(gate);
  }
  updateArrivalBoards(snapshot) {
    if (!snapshot) return;
    this._arrivalSnapshot = snapshot;
    if (!this._batchSky || !this.target || this.arrivalBoardAtlases.size <= 1) {
      this._boardQueue = null;
      for (const atlas of this.arrivalBoardAtlases) atlas.update(snapshot);
      return;
    }
    // Replace stale work with the newest prediction, not a second queue. The
    // boards in reading range are current by this frame; distant ones follow.
    const q = this._boardQueue = [];
    for (const atlas of this.arrivalBoardAtlases) {
      let d2 = Infinity;
      for (const st of atlas.stops || []) d2 = Math.min(d2, (st.x-this.target.x)**2 + (st.z-this.target.z)**2);
      atlas.distance2 = d2; q.push(atlas);
    }
    q.sort((a,b) => b.distance2-a.distance2);
    this._boardsPerFrame = Math.ceil(q.length/5);
  }
  _flushArrivalBoards() {
    const q = this._boardQueue;
    if (!q?.length) return;
    const t = performance.now();
    for(const atlas of q){
      let d2=Infinity;
      for(const st of atlas.stops || [])d2=Math.min(d2,(st.x-this.target.x)**2+(st.z-this.target.z)**2);
      atlas.distance2=d2;
    }
    q.sort((a,b)=>b.distance2-a.distance2);
    for (let n = 0; q.length && (n < this._boardsPerFrame || q[q.length-1].distance2 <= 100*100);) {
      const atlas = q.pop();
      if (!this.arrivalBoardAtlases.has(atlas)) continue; // streamed out since the snapshot
      atlas.update(this._arrivalSnapshot); ++n;
    }
    this._frameBuildBudget?.charge('boards', performance.now() - t);
    if (!q.length) this._boardQueue = null;
  }

  // ---------- 信号灯 ----------
  _signals() {
    const sigs = signalPlacements(this.city);
    this.sigs = sigs;
    const poles = new THREE.Mesh(buildSignalPoles(sigs), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }));
    poles.castShadow = true; this.root.add(poles);
    const n = sigs.length;
    const lampG = new THREE.CircleGeometry(0.17, 12);
    const lampM = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    // 3 色 × 2（悬臂主灯 + 立杆副灯）
    this.sigLamps = new THREE.InstancedMesh(lampG, lampM, n * 6);
    const digG = new THREE.PlaneGeometry(0.7, 0.42);
    const dm = new THREE.MeshBasicMaterial({ map: digitAtlas(), color: 0xffffff, toneMapped: false });
    dm.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = (uv + cell) * 0.1;');
    };
    this.cellAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    digG.setAttribute('cell', this.cellAttr);
    this.sigDigits = new THREE.InstancedMesh(digG, dm, n);
    const col = new THREE.Color(0x222222);
    sigs.forEach((s, i) => {
      const fx = Math.sin(s.h), fz = Math.cos(s.h), front = 0.19;
      for (let k = 0; k < 3; k++) {
        // 主灯：红/黄/绿 横排（从驾驶者看：左红 中黄 右绿）
        const off = (k - 1) * 0.4;
        const x = s.head.x + fx * front - s.lx * -off, z = s.head.z + fz * front - s.lz * -off;
        this.sigLamps.setMatrixAt(i * 6 + k, mat(x, 5.12, z, s.h));
        // 副灯竖排
        this.sigLamps.setMatrixAt(i * 6 + 3 + k, mat(s.x + fx * 0.16, 3.0 - k * 0.36, s.z + fz * 0.16, s.h));
        this.sigLamps.setColorAt(i * 6 + k, col); this.sigLamps.setColorAt(i * 6 + 3 + k, col);
      }
      this.sigDigits.setMatrixAt(i, mat(s.cd.x + fx * 0.13, 5.12, s.cd.z + fz * 0.13, s.h));
      this.sigDigits.setColorAt(i, col);
    });
    this.root.add(this.sigLamps, this.sigDigits);
    this._sigCol = { red: new THREE.Color(4, 0.15, 0.1), yellow: new THREE.Color(3.5, 2.2, 0.1), green: new THREE.Color(0.1, 3, 0.9), off: new THREE.Color(0.1, 0.1, 0.1) };
    this._sigKey = new Array(n).fill('');
    this._lampStream = instanceStream(this.sigLamps, 6);
    this._digitStream = instanceStream(this.sigDigits);
    this.sigLamps.frustumCulled = this.sigDigits.frustumCulled = false;
    // 包围主灯、副灯、倒计时牌，含位于灯箱前方的偏移和误差裕度。
    // Keep the exact double-precision bounds used by Three's existing
    // intersectsBox test. The static tree skips out-of-view signals, but
    // does not change the order, phase, lamps, digits or update clock.
    const sigBounds=new Float64Array(sigs.length*8);
    for (let i=0;i<sigs.length;i++) {
      const s=sigs[i];
      s.box = new THREE.Box3(
        new THREE.Vector3(Math.min(s.x, s.head.x, s.cd.x) - 1, 2, Math.min(s.z, s.head.z, s.cd.z) - 1),
        new THREE.Vector3(Math.max(s.x, s.head.x, s.cd.x) + 1, 6, Math.max(s.z, s.head.z, s.cd.z) + 1));
      s.box.min.toArray(sigBounds,i*8+2);s.box.max.toArray(sigBounds,i*8+5);
    }
    this._sigSelector=exactStaticSelector(sigBounds);
  }

  // 从相机当前可见批次读取相位，信号控制器仍按原有步长更新全部路口。
  _turnPanel(s,signals,index) {
    // Only allocate panels for a visible T1 split. Reuse them as the camera
    // moves, including when a reservation ends while the pole is off-screen.
    const bank=signals.arrowBank?.(s.node,s.edge);
    const turns=bank==='right-main'?['right']:bank==='stem-uturn'?['uturn']:bank==='natural-left'?['left']:['uturn','left','straight','right'];
    const rail=bank==='rail-signal'||bank==='rail-only', locked=signals.tramLocks?.has(s.node);
    const colors=turns.map(t=>{const st=signals.rawState(s.node,s.edge,t);return rail&&!locked||bank==='right-main'&&!st?.arrow?'none':st?.color??'none';});
    if(!bank&&colors.every(c=>c===colors[2]))return false;
    let panel=this._turnPanels[index];
    if(!panel){
      const canvas=document.createElement('canvas');canvas.width=256;canvas.height=64;
      const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
      panel=new THREE.Mesh(new THREE.PlaneGeometry(2.32,.58),new THREE.MeshBasicMaterial({map,toneMapped:false}));
      this.root.add(panel);this._turnPanels.push(panel);
    }
    panel.visible=true;
    panel.position.set(s.head.x+Math.sin(s.h)*.21,bank==='rail-only'?5.12:5.79,s.head.z+Math.cos(s.h)*.21);
    panel.scale.set((bank==='right-main'||bank==='stem-uturn'||bank==='natural-left')?.35:1,1,1);
    panel.rotation.y=s.h;
    const key=turns.join()+':'+colors.join();
    if(panel.userData.key!==key){
      const map=panel.material.map,g=map.image.getContext('2d');
      g.fillStyle='#10161a';g.fillRect(0,0,256,64);
      g.lineWidth=7;g.lineJoin='round';g.lineCap='round';
      colors.forEach((color,k)=>{
        g.strokeStyle=({red:'#ff3935',yellow:'#ffd048',green:'#32ff97'})[color]||'#555';
        g.save();g.translate((k+.5)*256/turns.length,32);if(turns.length===1)g.scale(2.8,1);g.beginPath();
        if(turns[k]==='uturn'){
          g.moveTo(15,20);g.lineTo(15,-6);g.arc(0,-6,15,0,-Math.PI,true);
          g.lineTo(-15,16);g.moveTo(-25,6);g.lineTo(-15,16);g.lineTo(-5,6);
        }else{
          g.rotate((turns[k]==='left'?-1:turns[k]==='right'?1:0)*Math.PI/2);g.moveTo(0,20);g.lineTo(0,-20);
          g.moveTo(-16,-4);g.lineTo(0,-20);g.lineTo(16,-4);
        }
        g.stroke();g.restore();
      });
      map.needsUpdate=true;panel.userData.key=key;
    }
    return true;
  }

  _updateSignals(view) {
    this._turnPanels??=[];
    let panels=0;
    const signals = this._signalsNow;
    const C = this._sigCol, cell = this.cellAttr.array; let dirty = false;
    const blink = (this.time % 1) < 0.5;
    let n = 0;
    const selected=this._sigSelector(view.planes);
    for (const j of selected) {
      const s = this.sigs[j];
      const i = n++;
      this._lampStream.put(j, i); this._digitStream.put(j, i);
      if (!signals) continue;
      const bank=signals.arrowBank?.(s.node,s.edge);
      if((bank||signals.tramLocks?.has(s.node))&&this._turnPanel(s,signals,panels))panels++;
      const st = signals.getState(s.node, s.edge);
      const color = st ? st.color : (blink ? 'yellow' : 'none');
      const remain = st ? Math.max(0, Math.min(99, Math.round(st.remain))) : 0;
      const key = color + remain + (st ? '*' : '')+(bank||'');
      if (key === this._sigKey[i]) continue;
      this._sigKey[i] = key; dirty = true;
      for (let k = 0; k < 3; k++) {
        const on = bank!=='rail-only'&&(k === 0 ? 'red' : k === 1 ? 'yellow' : 'green') === color ? C[color] : C.off;
        this.sigLamps.setColorAt(i * 6 + k, on); this.sigLamps.setColorAt(i * 6 + 3 + k, on);
      }
      this.sigDigits.setColorAt(i, st&&bank!=='rail-only' ? C[color] : C.off);
      cell[i * 2] = remain % 10; cell[i * 2 + 1] = 9 - Math.floor(remain / 10);
    }
    for(let i=panels;i<this._turnPanels.length;i++)this._turnPanels[i].visible=false;
    this._lampStream.finish(n); this._digitStream.finish(n);
    if (dirty) {
      uploadPrefix(this.sigLamps.instanceColor, n * 18);
      uploadPrefix(this.sigDigits.instanceColor, n * 3);
      uploadPrefix(this.cellAttr, n * 2);
    }
  }

  // ---------- 雨 ----------
  _rain() {
    const N = QUAL.high.rain;
    const pos = new Float32Array(N * 6);
    this._rainSeed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { this._rainSeed[i * 3] = Math.random() * 80 - 40; this._rainSeed[i * 3 + 1] = Math.random() * 30; this._rainSeed[i * 3 + 2] = Math.random() * 80 - 40; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaabbcc, transparent: true, opacity: 0.45, depthWrite: false }));
    this.rain.frustumCulled = false; this.rain.visible = false; this.root.add(this.rain);
  }
  _updateRain(dt, on) {
    this.rain.visible = on; if (!on) return;
    const N = Math.min(QUAL[this.q].rain, this._rainSeed.length / 3), p = this.rain.geometry.attributes.position.array, s = this._rainSeed;
    const t = this.target, fall = 14 * dt;
    const h=this.halls?.current?.h;
    for (let i = 0; i < N; i++) {
      s[i * 3 + 1] -= fall; if (s[i * 3 + 1] < 0) s[i * 3 + 1] += 30;
      const x = t.x + (((s[i * 3] + 40) % 80) + 80) % 80 - 40, z = t.z + (((s[i * 3 + 2] + 40) % 80) + 80) % 80 - 40, y = s[i * 3 + 1];
      if(h && y<10) {
        const a=x-h.x,b=z-h.z,u=a*h.c-b*h.s,v=a*h.s+b*h.c;
        if(Math.abs(u)<32 && v>=-h.depth && v<=(h.air?14:18)) { p.fill(0,i*6,i*6+6);continue; }
      }
      p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z; p[i * 6 + 3] = x + 0.05; p[i * 6 + 4] = y + 0.7; p[i * 6 + 5] = z + 0.02;
    }
    this.rain.geometry.setDrawRange(0, N * 2);
    this.rain.geometry.attributes.position.needsUpdate = true;
  }

  setQuality(q, prof) {
    if (!QUAL[q]) return; this.q = q; const Q = prof || QUAL[q];
    this.gfx = Q;
    this.sun.castShadow = Q.shadow;
    this._shadowAge=1;this.sun.shadow.needsUpdate = true;
    // 阴影：覆盖范围跟着档位收紧（范围越小每个像素越清晰），偏移量按像素尺寸给
    { const R = Q.shadowRange || 90, c = this.sun.shadow.camera, texel = 2 * R / (Q.shadowSize || 1024);
      if (c.right !== R) { c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.updateProjectionMatrix(); }
      this.sun.shadow.radius = Q.shadowRadius || 1; this.sun.shadow.normalBias = Math.max(0.03, texel * 0.7); this.sun.shadow.bias = -0.0003;
      this._shadowTexel = texel; }
    if (this.sun.shadow.mapSize.x !== Q.shadowSize) { this.sun.shadow.mapSize.set(Q.shadowSize, Q.shadowSize); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    if (this.chunks && this._builtQ && this._builtQ !== q) this._changeBlockQuality(q,Q.near??QUAL[q].near);
    this._builtQ = q;
    this.viewDist = Q.viewDist || (q === 'low' ? 1600 : q === 'medium' ? 2600 : 3800);
    this._envDirty = true;
  }

  // Camera target, signals, player and depot collision tests stay on the
  // simulation clock. Sun, clouds, rain, overhead wires and streamed tiles
  // only need the last state of each presented frame. Leave standalone
  // update() (loading, single-stepping and metro) synchronous.
  beginBuildFrame(budget){this._frameBuildBudget=budget;}
  finishBuildFrame(){this._frameBuildBudget=null;}
  beginVisualFrame(budget=new FrameBuildBudget()){
    this.beginBuildFrame(budget);
    this._batchSky=true; this._skyDt=0; this._skyEnv=null;
  }
  finishVisualFrame(){
    this._batchSky=false;
    try {
      if (this._boardQueue) this._flushArrivalBoards();
      if(this._skyEnv){
        const env=this._skyEnv; this._skyEnv=null;
        this.update(this._skyDt,env);
      }
    } finally { this.finishBuildFrame(); }
  }
  // ---------- 每帧 ----------
  update(dt, env = {}) {
    if(this._batchSky){
      this._skyDt+=dt; this._skyEnv=env; return;
    }
    this.time += dt;
    if (!this.busDepots?.traffic) this.syncDepotVisuals(dt);
    if (this.trolley && this._hasTarget) this.trolley.userData.update(this.target.x, this.target.z, Math.min(1100, this.viewDist || 900));
    const tod = env.timeOfDay ?? 12, weather = env.weather || 'clear';
    this.railSigns?.userData.setHour?.(tod);
    // 太阳角度：6 点日出 18 点日落
    const sunA = (tod - 6) / 12 * Math.PI;
    const elev = Math.sin(sunA), day = smooth(-0.1, 0.25, elev), dusk = Math.max(0, 1 - Math.abs(elev) * 4) * (elev > -0.2 ? 1 : 0);
    const cloud = weather === 'clear' ? 0 : weather === 'cloudy' ? 0.5 : weather === 'rain' ? 0.75 : 0.65;
    const night = 1 - day;
    // 天空颜色
    const dayC = new THREE.Color(0x8fc3ef).lerp(new THREE.Color(0xa9b2bb), cloud);
    const nightC = new THREE.Color(0x0b1424);
    const sky = nightC.clone().lerp(dayC, day).lerp(new THREE.Color(0xf09a5a), dusk * 0.45 * (1 - cloud));
    this.scene.background.copy(sky);
    const fogNear = weather === 'fog' ? 10 : weather === 'rain' ? 60 : 180;
    const fogFar = weather === 'fog' ? 170 : weather === 'rain' ? 900 : weather === 'cloudy' ? 1800 : (this.viewDist || 2600);
    this.scene.fog.color.copy(sky); this.scene.fog.near = fogNear; this.scene.fog.far = fogFar * (0.6 + 0.4 * day + (weather === 'fog' ? 0 : 0));
    // 太阳/月光（跟随相机目标以保证阴影区域）
    const az = 0.6;
    const sx = Math.cos(sunA) * Math.cos(az), sz = Math.cos(sunA) * Math.sin(az) - 0.3;
    const isMoon = elev < 0;
    const dir = isMoon ? new THREE.Vector3(-0.3, 0.8, 0.4) : new THREE.Vector3(sx, Math.max(0.08, elev), sz);
    dir.normalize();
    // 阴影相机中心按阴影贴图像素对齐：车一动阴影边缘就闪的问题由此消除
    { const tx = this._shadowTexel || 0.1, T = this._shT || (this._shT = new THREE.Vector3()), R = this._shR || (this._shR = new THREE.Vector3()), U = this._shU || (this._shU = new THREE.Vector3());
      R.set(dir.z, 0, -dir.x).normalize(); U.crossVectors(dir, R).normalize();
      const px = this.target.x * R.x + this.target.z * R.z, py = this.target.x * U.x + this.target.y * U.y + this.target.z * U.z;
      const ox = Math.round(px / tx) * tx - px, oy = Math.round(py / tx) * tx - py;
      T.copy(this.target).addScaledVector(R, ox).addScaledVector(U, oy);
      this.sun.position.set(T.x + dir.x * 300, T.y + dir.y * 300, T.z + dir.z * 300);
      this.sun.target.position.copy(T); }
    this._sunDir.copy(dir);
    this.sun.color.set(isMoon ? 0x8fa6d6 : 0xffffff).lerp(new THREE.Color(0xffb070), dusk * 0.7);
    this.sun.intensity = isMoon ? 0.25 : (0.4 + 2.4 * day) * (1 - cloud * 0.7);
    this.hemi.intensity = 0.2 + 0.8 * day * (1 - cloud * 0.3) + cloud * 0.2 * day;
    // 天空穹顶 + 环境反射。有环境光照时半球光让出一部分，免得整体发灰
    { const G = this.gfx || QUAL[this.q], under = this.isUnderground;
      this.sky.mesh.visible = !under; this.sky.mesh.position.copy(this.target);
      this.sky.set(this.scene.fog.color, dir, day, weather === 'fog' ? 1 : cloud, dusk * (1 - cloud), isMoon, this.time, G.clouds);
      // A forced refresh belongs to the whole setting revision. A one-frame
      // suffix would change back on the very next tick and request a second PMREM.
      if (this._envDirty) { this._envRevision = Math.random(); this._envDirty = false; }
      const key = Math.round(tod * 4) + weather + (this._envRevision ?? '');
      if (!under) this.sky.updateEnv(this.renderer, this.scene, dt, G.envEvery, G.envSize, key);
      if (this.scene.environment) {
        const ug = this.ug ? (this.ug.mode === 'under' ? 1 : clamp01(this.ug.k) * 0.6) : 0;
        this.scene.environmentIntensity = (0.16 + 0.5 * day) * (1 - ug);
        this.hemi.intensity *= 0.72;
      } }
    this.hemi.color.copy(sky).lerp(new THREE.Color(0xffffff), 0.4);
    // 地下（地铁站 / 隧道）照明：第 11 轮起不再另开一组“只在地下层”的灯，而是把太阳光 / 半球光本身渐变成站内灯光。
    // 原来进站时相机图层一换，参与渲染的灯数跟着变（地面 1 平行光 + 2 半球光 → 过渡 2 + 3 → 地下 1 + 1），
    // three.js 会把视野里所有材质的着色器重编译两遍，手机上就是进站卡好几秒。现在灯的数量永远不变。
    { const ugF = this.ug ? (this.ug.mode === 'under' ? 1 : clamp01(this.ug.k)) : 0;
      if (ugF > 0) {
        this.sun.color.lerp(UG_WHITE, ugF); this.sun.intensity += (0.55 - this.sun.intensity) * ugF;
        this.hemi.color.lerp(UG_SKY, ugF); this.hemi.groundColor.copy(HEMI_GROUND).lerp(UG_GROUND, ugF); this.hemi.intensity += (1.25 - this.hemi.intensity) * ugF;
        if (ugF > 0.5) { const t = this.sun.target.position; this.sun.position.set(t.x + 90, t.y + 300, t.z + 60); }
        this._ugLit = true;
      } else if (this._ugLit) { this._ugLit = false; this.hemi.groundColor.copy(HEMI_GROUND); }
      const sh = this.sun.shadow;
      if (sh) { if ('intensity' in sh) sh.intensity = 1 - ugF; const au = ugF < 1 && !this._paceShadows; if (sh.autoUpdate !== au) { sh.autoUpdate = au; sh.needsUpdate = true; } } }
    // 夜间照明
    const lightsOn = smooth(0.2, 0.75, night + (weather === 'fog' || weather === 'rain' ? 0.2 : 0));
    for(const detail of this.facadeDetails || []) detail.root.visible = facadeVisible(detail,this.target,this.isUnderground);
    if(this._hasTarget)this.halls?.update(this.target,!!this.walking,this.isUnderground,dt,lightsOn);
    this.lampHeadMat.emissiveIntensity = lightsOn * 2.2;
    this.spotMat.opacity = lightsOn * 0.73;
    this.spotMat.visible = lightsOn > 0; // 日间加色光斑完全透明，不必提交或采样
    const winOn = smooth(0.3, 0.9, night) * (tod > 1.5 && tod < 5 ? 0.35 : 1) + day * 0.0;
    for (const m of this.buildingMats) m.emissiveIntensity = winOn * 1.1;
    const shop=commercialNightLighting(tod,winOn,lightsOn);
    this.bmats.podium.emissiveIntensity=shop.podium;
    this.bmats.curtain.emissiveIntensity=shop.curtain;
    this.bmats.glass.emissiveIntensity=shop.glass;
    this.signMat.emissiveIntensity=shop.signs;
    this.adMat.emissiveIntensity=shop.ads;
    this.tsignMat.emissiveIntensity = 0.03 + lightsOn * 0.25; this.nameMat.emissiveIntensity = 0.03 + lightsOn * 0.25;
    // 区块流式加载（首帧整圈构建，之后每帧最多 1 个）
    if (this.freezeStream) { /* 截图模式：保持已加载区块 */ }
    // 地下：在站里走动时用很小的预算把头顶的地面区块先备好（出站时不再一片空白、边走边补）；坐在车上高速移动时不建
    else if (this.isUnderground) { if (this._primed) this._streamChunks(1, 1.5, 7); }
    else if (!this._primed) { this._primed = true; this.prime(); } else this._streamChunks(1);
    if(this._hasTarget)this.streetFronts?.update(this,lightsOn,this.isUnderground||this.halls?.inside||Math.abs(this.target.y)>26);
    this.skyMat.emissiveIntensity = winOn * 0.25;
    this.litMat.emissiveIntensity = 0.15 + lightsOn * 1.2;
    this._signE = 0.38 + lightsOn * 0.27; for (const m of this.signMats) m.emissiveIntensity = this._signE;
    // 远景切换由chunk挂载/卸载更新掩码，不随相机距离重复画已加载边。
    // 湿地面
    const targetWet = weather === 'rain' ? 1 : 0;
    this.wet += (targetWet - this.wet) * Math.min(1, dt * 0.15);
    this.roadMat.roughness = lerp(0.92, 0.25, this.wet); this.roadMat.metalness = lerp(0, 0.25, this.wet);
    this.roadMat.color.setScalar(lerp(1, 0.6, this.wet));
    this.walkMat.roughness = lerp(0.9, 0.45, this.wet);
    this._updateRain(dt, weather === 'rain' && !this.isUnderground && !this.visitInside);
    if (env.signals) this._signalsNow = env.signals;
    // 地下：短距离暗雾、背景近黑；过渡区（出入口斜井 / 洞口附近）按 k 混合
    if (this.ug) {
      // 过渡区：天空（背景）保持，雾只部分混合，保证从斜井/洞口能看到地面与天空
      const under = this.ug.mode === 'under', k = under ? 1 : clamp01(this.ug.k) * 0.5;
      const ugc = new THREE.Color(0x101418);
      this.scene.fog.color.lerp(ugc, k); if (under) this.scene.background.set(0x050608);
      this.scene.fog.near = lerp(this.scene.fog.near, 40, k); this.scene.fog.far = lerp(this.scene.fog.far, 420, k);
    }
  }

  dispose() {
    this.halls?.dispose();
    this.busDepots?.dispose();
    // 先归还未完成的chunk，让其finally释放尚未挂载的标牌图集。
    if (this._cjob) { try { this._cjob.gen.return(); } catch (e) { /* ignore */ } this._cjob = null; }
    const owned = new Set(), materials = new Set(), textures = new Set();
    this.root.traverse(o => { if (o.userData.dispose) { o.traverse(c => { if (c.material) for (const m of Array.isArray(c.material) ? c.material : [c.material]) owned.add(m); }); o.userData.dispose(); } });
    this.root.traverse(o => { if (o.isInstancedMesh) o.dispose(); if (o.geometry) o.geometry.dispose(); if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (owned.has(m) || materials.has(m)) continue; materials.add(m);
      for (const k in m) if (m[k] && m[k].isTexture && !textures.has(m[k])) { textures.add(m[k]); m[k].dispose(); }
      m.dispose();
    } });
    this._boardQueue = null;
    this._instancePass?.dispose();this.buriedLeaves?.clear();this.solidGround=null;
    this.scene.onAfterRender = this._afterRender;
    this.scene.onBeforeRender = this._beforeRender;
    this.scene.remove(this.root);
    this._farMask?.dispose();
    // 阴影贴图是渲染目标（计入 renderer.info.memory.textures），需显式释放
    try { this.sun?.shadow?.dispose(); this.sun?.dispose?.(); this.sky?.dispose(this.scene); } catch (e) { /* ignore */ }
    if (this._cjob) { try { this._cjob.gen.return(); } catch (e) { /* ignore */ } this._cjob = null; }
  }
}
