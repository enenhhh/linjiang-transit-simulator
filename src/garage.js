// 人民大桥桥面为本作的实机截图，车辆、灯光和反射为游戏内的实时预览。
// 只在菜单显示时运行，不为主菜单额外加载一套城市。
import * as THREE from 'three';
import { createBusMesh, disposeObject3D, BUS_TYPES, setBlobShadows } from './vehicles.js';
import { Sky } from './sky.js';
import { resolveGfx, resizeRenderer } from './gfx.js';
import bridgeView from './linjiang-bridge.webp';
import fallbackBridge from './linjiang-bridge-public.svg';
import { noteMenuActivity } from './menu_idle.js';

export class Garage {
  constructor(renderer, container, settings) {
    this.r = renderer; this.container = container; this.settings = settings;
    this.running = false; this.bus = null; this.key = ''; this.t = 0; this.focus = 0.62; this._focusNow = 0.62; this._raf = null; this._timer = null; this._inputUntil = 0; this._dirty = true;
    this.zoom = 1; this._zoomNow = 1;
    // 尽早解码，避免第一帧被城市生成暂停时停在空背景。
    this.bridge = new Image();
    this.bridge.addEventListener('error', () => { this.bridge.src = fallbackBridge; }, {once:true});
    this.bridge.src = bridgeView;
    this._onInput = e => {
      if (e.type === 'pointermove' && !e.buttons) return;
      noteMenuActivity();
      this._inputUntil = performance.now() + 180;
    };
    this._onVisibility = () => { if (!document.hidden && this.running) this._schedule(0); };
    this._reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  }
  _build() {
    const S = this.scene = new THREE.Scene();
    S.background = new THREE.Color(0x454674); S.fog = new THREE.Fog(0x535783, 60, 260);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.3, 600);
    this.hemi = new THREE.HemisphereLight(0xddefff, 0x9782ac, 0.85); S.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xffebd7, 2.6); sun.position.set(25, 29, 36); S.add(sun, sun.target);
    const c = sun.shadow.camera; c.left = -26; c.right = 26; c.top = 26; c.bottom = -26; c.near = 5; c.far = 160; c.updateProjectionMatrix();
    sun.shadow.autoUpdate = false; // Static showroom lighting; only caster changes dirty its shadow map.
    sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03;
    this.sky = new Sky();
    const dir = sun.position.clone().normalize();
    this.sky.set(S.fog.color, dir, 0.7, 0.12, 0.85, false, 0, true);
    this.sky.u.uZenith.value.set(0x5575b2);
    this.sky.u.uHorizon.value.set(0xffb98e);
    this.sky.u.uGround.value.set(0x404e6a);
    const rim = new THREE.DirectionalLight(0xffa967, 2.45);
    rim.position.set(-28, 13, -35); S.add(rim);
    // 接影面让真实车辆模型停在照片中的路面上。
    this.gtex = new THREE.Texture(this.bridge);
    this.gtex.colorSpace = THREE.SRGBColorSpace;
    const reveal = () => {
      if (this.scene !== S || !this.bridge.naturalWidth) return;
      this.gtex.needsUpdate = true;
      S.background = this.gtex; this._dirty = true; if (this.running) this._schedule(0);
    };
    if (this.bridge.complete) reveal();
    else this.bridge.addEventListener('load', reveal, { once: true });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(64, 64).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: .5, depthWrite: false }));
    ground.receiveShadow = true; ground.position.y = -.01; S.add(ground);
    this.ground = ground;
  }
  /** 换展示的车。typeKey 不存在时保持原样 */
  setBus(typeKey, color = '#1e88e5', lineName = '', trip = {}) {
    if (!BUS_TYPES[typeKey]) return;
    const {wrapId, ...display} = trip;
    const modelKey = typeKey + '|' + color + '|' + lineName + '|' + JSON.stringify(display);
    const key = modelKey + '|' + wrapId; if (key === this.key) return;
    this.key = key; this._want = { typeKey, color, lineName, trip, modelKey };
    // UI transitions are synchronous; heavy mesh creates wait until after the
    // pointer event has been painted. Coalesce multiple rapid route/paint choices.
    if (this.running) { this._dirty = true; this._requestSoon(); }
  }
  _swap() {
    const w = this._want; if (!w || !this.scene) return;
    if (this.bus && w.modelKey === this._shownModel && this.bus.userData.setLivery) {
      // 只换漆时保留网格、仪表和动态路牌，适合手机上连续挑选。
      this.bus.userData.setLivery(w.color, w.trip.wrapId);
      this._shown = this.key; this._dirty = true;
      return;
    }
    if (this.bus) { this.scene.remove(this.bus); try { this.bus.userData.lcd && this.bus.userData.lcd.dispose && this.bus.userData.lcd.dispose(); disposeObject3D(this.bus); } catch (e) { /* ignore */ } this.bus = null; }
    try {
      const m = createBusMesh(w.typeKey, { color: new THREE.Color(w.color).getHex(), lineName: w.lineName, wrapId: w.trip.wrapId });
      const ud = m.userData; ud.setInteriorVisible && ud.setInteriorVisible(true); ud.setFar && ud.setFar(false);
      ud.setDisplay && ud.setDisplay({ lineName: w.lineName || '城市公交', ...w.trip });
      ud.setLights && ud.setLights({ head: true, drl: true, interior: true }); ud.updateLights && ud.updateLights();
      ud.setPoles && ud.setPoles(0, true);
      ud.setArticulation && ud.setArticulation(-0.16);
      m.rotation.y = 0; this.scene.add(m); this.bus = m; this.len = ud.length || 12; this.height = ud.height || 3.3; this._shown = this.key; this._shownModel = w.modelKey; this.sun.shadow.needsUpdate = true; this._dirty = true;
    } catch (e) { console.warn('[garage]', e); }
  }
  /** focus：车在画面里的水平位置 0..1（菜单在左，车放右边）；zoom：>1 拉近 */
  setStage(focus = 0.62, zoom = 1) {
    if (focus === this.focus && zoom === this.zoom) return;
    this.focus = focus; this.zoom = zoom; this._dirty = true;
    if (this.running) this._requestSoon();
  }
  _requestSoon() {
    // Cancel the ambient timer, but never interrupt an already queued first frame.
    if (this._timer !== null) { clearTimeout(this._timer); this._timer = null; }
    this._schedule(Math.max(0, this._inputUntil - performance.now()));
  }
  _schedule(delay) {
    if (!this.running || this._timer !== null || this._raf !== null) return;
    const enqueue = () => {
      this._timer = null;
      if (!this.running || document.hidden) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = null;
        if (!this.running || document.hidden) return;
        // A settings dialog is independent of the showroom. Retain the
        // already rendered full-quality background instead of rendering
        // a moving 3D scene below its modal blur on every idle tick.
        if(!this._firstFrame&&document.querySelector('.mm-set')){this._schedule(120);return;}
        const wait = this._inputUntil - performance.now();
        if (!this._firstFrame && wait > 0) { this._schedule(wait); return; }
        const before = performance.now();
        this._frame();
        this._firstFrame = false;
        // The menu is a stationary 3D showcase, not a simulation camera.
        // Reserve breathing room *after* a GPU submission, including on slow GPUs.
        // Near-static ambient rotation stays animated; model/zoom transitions update faster.
        const cost = performance.now() - before;
        const moving = Math.abs(this.focus-this._focusNow)>.002 || Math.abs(this.zoom-this._zoomNow)>.004;
        // Only the menu's idle display: after a costly frame, give UI and
        // historical routing a much longer gap, without lowering resolution,
        // shadows or the appearance of any drawn frame.
        this._drawCost=(this._drawCost??cost)*.7+cost*.3;
        const period = moving ? Math.max(42,Math.min(240,this._drawCost*1.5)) :
          Math.max(100,Math.min(500,this._drawCost*4));
        const floor = moving ? 16 : Math.max(35, Math.min(300, cost*1.5));
        this._schedule(Math.max(floor, period-cost));
      });
    };
    if (delay > 0) this._timer = setTimeout(enqueue, delay);
    else enqueue();
  }
  start() {
    if (this.running) return;
    try { if (!this.scene) this._build(); } catch (e) { console.warn('[garage]', e); return; }
    this.running = true; this._last = performance.now();
    const q = this.settings.quality === 'auto' ? 'medium' : this.settings.quality, P = this.gfx = resolveGfx(q, this.settings);
    this.r.shadowMap.enabled = P.shadow; setBlobShadows(P.blob);
    this.sun.castShadow = P.shadow; this.sun.shadow.needsUpdate = true; this.sun.shadow.mapSize.set(Math.min(2048, P.shadowSize), Math.min(2048, P.shadowSize)); this.sun.shadow.radius = P.shadowRadius;
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this._resize(Math.min(window.devicePixelRatio || 1, P.dprCap) * (this.settings.resolution || 1) * P.px);
    this.sky.u.uDetail.value = P.clouds ? 1 : 0;
    this.sky._envT = 1e9; this.sky.updateEnv(this.r, this.scene, 0, P.envSize ? 1e9 : 0, P.envSize || 128, 'garage');
    this.scene.environmentIntensity = 0.6;
    this.hemi.intensity = this.scene.environment ? 0.84 : 1.25;
    if (this._want && !this.bus) this._swap(); else if (this._want && this.key !== this._shown) this._swap();
    this._firstFrame = true; this._dirty = true;
    // Listen only during the garage lifetime, and yield rendering to real inputs.
    for (const event of ['pointerdown','pointermove','keydown','wheel']) window.addEventListener(event,this._onInput,{capture:true,passive:true});
    document.addEventListener('visibilitychange',this._onVisibility);
    this._schedule(0);
  }
  _resize(pixelRatio) {
    const el = this.container, w = el.clientWidth || window.innerWidth, h = el.clientHeight || window.innerHeight;
    // start 传入 DPR，切回菜单时即使容器大小没变也要核对共享 renderer。
    if (pixelRatio === undefined && w === this._w && h === this._h) return;
    this._w = w; this._h = h;
    resizeRenderer(this.r, w, h, pixelRatio);
    this.camera.aspect = w / Math.max(1, h);
  }
  _frame() {
    const now = performance.now(), dt = Math.min(0.3, (now - this._last) / 1000); this._last = now;
    if (document.hidden) return;
    if (this.key !== this._shown) this._swap();
    this._dirty = false;
    if (!this._reduceMotion?.matches) this.t += dt;
    this._resize();
    const w = this._w, h = this._h;
    this._focusNow += (this.focus - this._focusNow) * Math.min(1, dt * 3); this._zoomNow += (this.zoom - this._zoomNow) * Math.min(1, dt * 3);
    // 远景裁切与透视地平线同步。竖屏的车停在标题与模式选择之间，横屏留出左侧导航。
    const portrait = w <= h || (w <= 560 && h >= 480);
    const dispatch = this.focus === .5 && this.zoom < 1;
    const preview = this.focus === .5 && this.zoom > 1;
    const compact = portrait && !preview;
    const horizon = compact ? .285 : dispatch ? .52 : .445;
    const view = compact ? .645 : Math.max(1, w / h / 2);
    const uvX = Math.min(1, w / h / (view * 2));
    this.gtex.repeat.set(uvX, 1 / view);
    this.gtex.offset.set((1 - uvX) * (compact ? .56 : portrait ? .62 : .47), .555 - (1 - horizon) / view);

    // 根据车长和车高同时限幅：18 m 铰接和双层巴士也要完整入镜。
    // 看车时把视角转向有整幅广告的司机侧；首页沿用原来的三分之二前脸。
    const a = (preview ? 1.055 : .70) + Math.sin(this.t * .095) * .115, sn = Math.sin(a), cs = Math.cos(a);
    const L = (this.len || 12) / 2, H = this.height || 3.3;
    const depth = L * cs + 1.32 * sn, far = L * cs - 1.32 * sn;
    const side = L * sn + 1.48 * cs, focal = h / (2 * Math.tan(17 * Math.PI / 180));
    const maxW = (portrait ? .875 : .555 * this._zoomNow) * w;
    const maxH = (portrait ? .23 : .46 * this._zoomNow) * h;
    const k = side * focal / maxW;
    const R = Math.max(k + Math.sqrt(k * k + far * far), depth + H * focal / maxH);
    const y = H * .51;
    this.camera.position.set(sn * R, y, cs * R);
    this.camera.lookAt(0, y, 0);
    const bias = side * focal * far / (R * R - far * far);
    const center = (portrait ? .5 : this._focusNow) * w + bias;
    this.camera.setViewOffset(w, h, .5 * w - center, (.5 - horizon) * h, w, h);
    this.camera.updateProjectionMatrix();
    this.bus?.userData.updateDisplays?.(dt);
    if (this.bus && this.bus.userData.lcd) this.bus.userData.lcd.update(dt, false);
    this.r.render(this.scene, this.camera);
  }
  stop() {
    if (!this.running) return;
    this.running = false;
    if (this._timer !== null) clearTimeout(this._timer); this._timer = null;
    if (this._raf !== null) cancelAnimationFrame(this._raf); this._raf = null;
    for (const event of ['pointerdown','pointermove','keydown','wheel']) window.removeEventListener(event,this._onInput,true);
    document.removeEventListener('visibilitychange',this._onVisibility);
    this.camera && this.camera.clearViewOffset();
  }
  dispose() {
    this.stop();
    if (!this.scene) return;
    if (this.bus) { try { disposeObject3D(this.bus); } catch (e) { /* ignore */ } }
    this.ground?.material.dispose();
    this.scene.traverse(o => { if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose(); });
    this.sky.dispose(this.scene); this.gtex.dispose(); try { this.sun.shadow.dispose(); } catch (e) { /* ignore */ }
    this.scene = null; this.bus = null; this.ground = null; this.key = ''; this._shown = '';
  }
}
