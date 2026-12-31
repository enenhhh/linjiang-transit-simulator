// 画质档位（第 10 轮）：阴影、反射、天空、模型细节、视距、车流都从这一张表取值；
// 三个模式（公交驾驶 / 游览 / 地铁驾驶）共用 applyGfx 和 autoQualityStep，不再各写一份。
import * as THREE from 'three';
import { IS_MOBILE, MOBILE_BOOST } from './settings.js';

export const QUALITIES = ['low', 'medium', 'high', 'ultra'];
export const QUALITY_LABEL = { auto: '自动', low: '流畅', medium: '均衡', high: '高', ultra: '极致' };
export const QUALITY_DESC = {
  auto: '按帧率自动在各档之间切换',
  low: '无实时阴影（车底接触阴影代替）、无反射、0.75 倍分辨率，核显 / 手机可用',
  medium: '1024 阴影、静态天空反射、云层',
  high: '2048 阴影、反射定时刷新、全部行道树和建筑细节',
  ultra: '4096 阴影、反射高频刷新、最远视距，建议独立显卡',
};
// shadowRange：阴影覆盖半径（m），越小越清晰；envEvery：环境反射刷新间隔（现实秒，0 = 不要反射）
export const GFX = {
  low:    { shadow: false, shadowSize: 1024, shadowRange: 50, shadowRadius: 1, envEvery: 0, envSize: 0, clouds: false, trees: 0.4, detail: false, rain: 1500, near: 480, viewDist: 1600, px: 0.75, dprCap: 1.5, mirrorT: 0.3, mirrorRes: 0.5, busLod: 32, paxDetail: 0.5 },
  medium: { shadow: true, shadowSize: 1024, shadowRange: 55, shadowRadius: 1.5, envEvery: 90, envSize: 128, clouds: true, trees: 0.7, detail: true, rain: 3000, near: 620, viewDist: 2600, px: 1, dprCap: 1.85, mirrorT: 0.14, mirrorRes: 0.75, busLod: 45, paxDetail: 0.8 },
  high:   { shadow: true, shadowSize: 2048, shadowRange: 70, shadowRadius: 2, envEvery: 25, envSize: 256, clouds: true, trees: 1, detail: true, rain: 6000, near: 760, viewDist: 3800, px: 1, dprCap: 2, mirrorT: 0.08, mirrorRes: 1, busLod: 60, paxDetail: 1 },
  ultra:  { shadow: true, shadowSize: 4096, shadowRange: 95, shadowRadius: 2.5, envEvery: 8, envSize: 256, clouds: true, trees: 1, detail: true, rain: 8000, near: 900, viewDist: 4600, px: 1, dprCap: 2, mirrorT: 0.05, mirrorRes: 1, busLod: 80, paxDetail: 1 },
};
const SHADOW_OPT = { off: null, low: [1024, 50, 1], medium: [1024, 55, 1.5], high: [2048, 70, 2], ultra: [4096, 95, 2.5] };

/** 修复轮 3（U02）：画质设成“自动”时从哪一档起步。手机从“流畅”起步（帧率够再自动升档），电脑从“均衡”起步。 */
export function startQuality(S = {}) { return S.quality && S.quality !== 'auto' && GFX[S.quality] ? S.quality : (IS_MOBILE ? 'low' : 'medium'); }

/** 视距倍率（设置里的 viewScale，0.5–1.5）。修复轮 2（U06）：以前的“视距”滑块只管车辆显示距离，建筑和道路不受影响。 */
export function viewScaleOf(S = {}) { const v = +S.viewScale; return Number.isFinite(v) && v > 0 ? Math.max(0.5, Math.min(1.5, v)) : 1; }

/** 档位 + 设置里的单项覆盖 → 最终生效的参数 */
export function resolveGfx(quality, S = {}) {
  const P = { ...(GFX[quality] || GFX.medium), quality };
  // 视距倍率同时作用于：近处细节区块的构建半径（near）、雾和远裁面（viewDist）、其他车辆的显示距离（vehView）
  const vs = viewScaleOf(S);
  P.viewScale = vs;
  P.near = Math.round(P.near * vs);
  P.viewDist = Math.max(1200, Math.round(P.viewDist * vs));
  P.vehView = Math.round(Math.max(300, Math.min(900, 600 * vs)));
  const sq = S.shadowQuality || 'auto';
  if (S.shadows === false || sq === 'off') P.shadow = false;
  else if (SHADOW_OPT[sq]) { P.shadow = true; [P.shadowSize, P.shadowRange, P.shadowRadius] = SHADOW_OPT[sq]; }
  const rf = S.reflections || 'auto';
  if (rf === 'off') { P.envEvery = 0; P.envSize = 0; }
  else if (rf === 'static') { P.envEvery = 120; P.envSize = P.envSize || 128; }
  else if (rf === 'live') { P.envEvery = 8; P.envSize = 256; }
  if (S.clouds === false) P.clouds = false;
  P.mobileBoost = MOBILE_BOOST;
  if(MOBILE_BOOST) P.mirrorT = Math.max(P.mirrorT, .16);
  P.blob = !P.shadow;                                    // 没有实时阴影时，车底用贴片阴影
  return P;
}

// 菜单和各模式共用 renderer；以它当前的逻辑尺寸为准，不能沿用上个场景的缓存。
const rendererSize = new THREE.Vector2();
export function resizeRenderer(r, w, h, pixelRatio) {
  const size = r.getSize?.(rendererSize);
  if (pixelRatio !== undefined && pixelRatio !== r.getPixelRatio?.()) {
    // r170 的 setPixelRatio 内部也会 setSize；一次提交尺寸和 DPR 即可同步视口。
    if (r.setDrawingBufferSize) return r.setDrawingBufferSize(w, h, pixelRatio);
    r.setPixelRatio(pixelRatio);
  }
  if (size?.x !== w || size?.y !== h) r.setSize(w, h, false);
  else r.setViewport?.(0, 0, w, h);
}

export function resizeScene({ renderer, container, camera }, pixelRatio) {
  const w = container.clientWidth || window.innerWidth, h = container.clientHeight || window.innerHeight;
  resizeRenderer(renderer, w, h, pixelRatio);
  renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
  camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
}

/** 三个模式共用的渲染设置：分辨率、阴影、世界画质、远裁剪面 */
export function applyGfx(host) {
  const S = host.settings, r = host.renderer, P = resolveGfx(host.quality, S);
  host.gfx = P;
  const dpr = Math.min(window.devicePixelRatio || 1, IS_MOBILE ? Math.min(P.dprCap, 1.85) : P.dprCap);
  host._nativeRatio=dpr*(S.resolution||1)*P.px;
  host._resolutionState=null;
  r.shadowMap.enabled = P.shadow;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  if (host.world) { host.world.renderer = r; host.world.setQuality(host.quality, P); }
  if (host.traffic) host.traffic.gfx = P;
  if (host.camera) { host.camera.far = (host.world?.viewDist || P.viewDist) + 200; host.camera.updateProjectionMatrix?.(); }
  if (host.resize) host.resize(host._nativeRatio);
  else if (r.getPixelRatio?.() !== host._nativeRatio) r.setPixelRatio(host._nativeRatio);
  return P;
}

/**
 * 自动画质：每 0.5 s 调一次。< 28 fps 持续 3 s 降一档；> 55 fps 持续 15 s 升一档。
 * 升上去又掉下来的档位记 3 分钟冷却，避免在两档之间来回跳（每跳一次都要重建阴影贴图和街区）。
 */
export function autoQualityStep(host, fps, dt, toast) {
  if (host.settings.quality !== 'auto') return;
  const st = host._aq || (host._aq = { low: 0, high: 0, t: 0, cool: {}, from: null });
  st.t += dt;
  // 第 11 轮：换档本身要重建阴影贴图 / 重编译着色器，会卡一下。换档后 6 秒内的帧率不算数；升档要连续 30 秒流畅，
  // 升上去撑不住的档位这一局不再尝试，免得来回换档反复卡顿。
  if (st.t < (st.hold || 0)) { st.low = 0; st.high = 0; return; }
  if (fps < 28) { st.low += dt; st.high = 0; } else if (fps > 55) { st.high += dt; st.low = 0; } else { st.low = 0; st.high = 0; }
  const i = QUALITIES.indexOf(host.quality);
  if (st.low > 3 && i > 0) {
    if (st.from === QUALITIES[i - 1] && st.t - st.upAt < 40) st.cool[host.quality] = Infinity;   // 刚升上来就撑不住
    host.quality = QUALITIES[i - 1]; st.low = 0; st.from = null; st.hold = st.t + 6;
    host.applyRenderSettings(); toast && toast('画质已自动降低：' + QUALITY_LABEL[host.quality]);
  } else if (st.high > 30 && i >= 0 && i < QUALITIES.length - 1) {
    const up = QUALITIES[i + 1];
    if ((st.cool[up] || 0) > st.t) { st.high = 0; return; }
    if (up === 'ultra' && (IS_MOBILE || fps < 58)) { st.high = 0; return; }
    st.from = host.quality; st.upAt = st.t; host.quality = up; st.high = 0; st.hold = st.t + 6;
    host.applyRenderSettings();
  }
}

// Opt-in and deliberately separate from quality / simulation time. Changes
// only the WebGL drawing buffer; DOM instruments and text stay at native size.
export function scaleStep(host, fps) {
  if(!host.settings.dynamicResolution || host.settings.quality==='auto' ||
     !(host._nativeRatio>0) || !(fps>0) || host.paused)return;
  const state=host._resolutionState??={step:10,slow:0,fast:0,hold:3};
  if(state.hold>0){state.hold--;return;}
  // Deliberate presentation caps must not act as a slow renderer signal.
  const limit = host.settings.fpsLimit;
  state.slow=fps<(limit===30?27:34)?state.slow+1:0;
  state.fast=fps>(limit===30?29:limit===40?39:49)?state.fast+1:0;
  const next=state.slow>=3?Math.max(host.quality==='low'?7:8,state.step-1):state.fast>=10?Math.min(10,state.step+1):state.step;
  if(next===state.step)return;
  state.step=next;state.fast=state.slow=0;state.hold=4;
  host.renderer.setPixelRatio(host._nativeRatio*next/10);
}
