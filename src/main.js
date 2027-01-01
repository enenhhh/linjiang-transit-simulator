import {attachMarket} from './taxi/flow.js';
import {createFrameSampler,sampleText} from './local_frame_sample.js';
import './tram/style.css';
import './flow_browser.js';
import {installCorridor} from './tram/ops.js';
import {getCityFlow,beginFlowSession} from './flow_system.js';
import {warmProfile,prewarmFlow,takeWarmFlow} from './flow_warm_start.js';
import { prepareBusDisplayFonts } from './bus_display_fonts.js';
import { STARTUP_PLAN } from './startup_plan.js';
import { startQuality } from './gfx.js';
import * as THREE from 'three';
import { skipEmptyDraws } from './empty_draw.js';
import { warmRoadPrograms } from './render_warmup.js';
import { buildCitySteps, BUILD_PHASES } from './city.js';
import { BUS_TYPES } from './vehicles.js';
import { BusAudio } from './audio.js';
import { settings } from './settings.js';
import { UI } from './ui.js';
import { Game } from './game.js';
import { showSpawnMap } from './spawn_picker.js';
import { Garage } from './garage.js';
import { showDispatchBoard } from './dispatch_board.js';
import { showLoading, hideLoading, setProgress, setLoadingDevice, painted } from './loading.js';

const container = document.getElementById('game');
const uiRoot = document.getElementById('ui');

function createRenderer() {
  try {
    const renderer = new THREE.WebGLRenderer({ antialias: startQuality(settings) !== 'low', powerPreference: 'high-performance' });
    skipEmptyDraws(renderer);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * (settings.resolution || 1));
    container.appendChild(renderer.domElement);
    setLoadingDevice(renderer.getContext());
    renderer.domElement.style.display = 'block';
    return renderer;
  } catch (error) {
    hideLoading();
    // 部分内置浏览器禁用 WebGL。给出可操作的提示，不继续生成路网和车库。
    console.warn('WebGL 2 初始化失败', error);
    uiRoot.innerHTML = `<section class="screen interactive gl-unavailable" role="alert">
      <div>临江公交</div><h1>无法启动 3D 画面</h1>
      <p>游戏需要 WebGL 2。请用支持 WebGL 2 的浏览器（如新版 Chrome）直接打开游戏，不要使用文件预览。也可以检查硬件加速是否已开启。</p>
      <button type="button" class="btn primary">重新加载</button></section>`;
    uiRoot.querySelector('button').onclick = () => location.reload();
    return null;
  }
}
const renderer = createRenderer();
const audio = renderer && new BusAudio();
// A native interruption after a long load can suspend audio even after the
// original Start gesture. Any later real game gesture can resume it, but
// never starts audio while paused or intercepts a control event.
const recoverAudio = event => {
  if(event?.isTrusted&&audio&&!audio.paused&&(audio.ctx?.state==='closed'||(!audio.ctx&&inMode())))audio.unlock();
  else audio?.resumeIfNeeded?.();
};
document.addEventListener('pointerdown',recoverAudio,{capture:true,passive:true});
document.addEventListener('touchend',recoverAudio,{capture:true,passive:true});
document.addEventListener('keydown',recoverAudio,{capture:true,passive:true});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)recoverAudio();});
let city = null, game = null, explore = null, metro = null, inspector = null;
// 主菜单背景：实时渲染的停车场和当前线路配车
const garage = renderer && new Garage(renderer, container, settings);
const inMode = () => !!(game || explore || metro);
// 修复轮 2（D13）：横屏提示只在驾驶 / 漫游 / 地铁里出现，主菜单和设置页竖屏可用。CSS 里按 body.in-drive 判断。
const syncMode = () => document.body.classList.toggle('in-drive', inMode());

// 场景和车辆分阶段准备。只有游戏自己提交了第一帧，才移除遮罩并启动模拟时钟。
let entering = false;
async function enter(mode, cfg = {}) {
  if (entering || !city) return;
  entering = true;
  let session, routeTimer;
  const isRail = mode === 'metro', isBus = mode === 'bus', isRide = mode === 'ride';
  const name = isBus ? (cfg.dutyId ? '值班挑战' : '出车运营') :
    isRail ? '驾驶地铁' : isRide ? '模拟乘坐' : '城市漫游';
  const railTrip = isRail || (isRide && cfg.mode === 'metro');
  const lines = railTrip ? city.metro.lines : city.lines;
  const line = lines.find(l => l.id === (cfg.lineId ?? (isRail ? settings.metro?.lineId : settings.lineId))) || lines[0];
  const title = cfg.mode==='tram' ? '有轨电车 · T1 江南文体线' : mode === 'explore' || !line ? name : name + ' · ' + line.name;
  try {
    showLoading(title, railTrip ? 2 : mode === 'explore' ? 3 : 1);
    garage.stop();
    audio.unlock(); // 必须保留在用户点击的同步调用栈里。
    applyVolumes();
    if (inMode()) quitToMenu(false);
    ui.closeMenu();
    await painted();
    setProgress(4,'正在连接城市客流与运营班次…');
    // Dedicated metro driving advances one operating second per physical
    // second. The road/exploration settings are independent of that mode.
    const profile=warmProfile(settings,mode,cfg),scale=profile.timeScale;
    const warm=prewarmFlow(city,profile,{interactive:true});
    const opts = { renderer, container, ui, settings, city, audio, cityFlow:null };
    if (isBus) {
      session = new Game({ ...opts, config: cfg }, true);
    } else if (isRail) {
      const { MetroDriveGame } = await import('./metro_drive.js');
      session = new MetroDriveGame({ ...opts, config: cfg,
        onExit: () => quitToMenu(true), onRestart: startMetro }, true);
    } else {
      const { ExploreGame } = await import('./explore.js');
      session = new ExploreGame({ ...opts, ride: isRide ? cfg : null,
        hireConfig:mode==='explore'?cfg.hire:null,
        spawnRequest: mode === 'explore' ? cfg.spawn : null,
        onExit: () => { explore = null; quitToMenu(true); } }, true);
    }
    for (const [percent, phase] of session.prepare()) {
      setProgress(percent, phase);
      await painted();
      // World construction already yielded while history routing ran in its
      // existing worker; only physical vehicle ownership needs the ready ledger.
      if(percent>=55&&!session.cityFlow){
        setProgress(percent,'正在恢复站台与运营客流…');
        await painted();
        try{
          session.cityFlow=await takeWarmFlow(city,warm);
          session.cityFlow.loadingReceipts=!!session.cityFlow.warm?.deferredSeconds;
        }
        catch(error){
          console.warn('[客流历史恢复]',error);
          const f=beginFlowSession(city,scale);await f.prepare();f.setTramScale(scale);
          f.setEventDay(profile.eventDay);f.setDemandScale(profile.scale);attachMarket(f,{scale,weather:profile.weather});
          session.cityFlow=f;
        }
      }
    }
    // Use existing paint / shader waits only. Each task can finish the
    // current route, never wait for this queue before handing input over.
    if(isBus){
      const routes=session.traffic.openingRoutes(session.phys);
      const stats=session.world.stats.openingRoutes={slices:0,ms:0,max:0,done:false};
      const slice=()=>{
        const start=performance.now();
        try{
          do{
            if(routes.next().done){stats.done=true;return;}
          }while(performance.now()-start<4);
          routeTimer=setTimeout(slice,0);
        }catch(error){console.warn('[公交路径预备]',error);}
        finally{
          const ms=performance.now()-start;
          stats.slices++;stats.ms+=ms;stats.max=Math.max(stats.max,ms);
        }
      };
      routeTimer=setTimeout(slice,0);
    }
    setProgress(95, '正在绘制首帧…');
    await painted();
    session.resize(); // 分阶段装配期间设备可能发生横竖屏切换。
    if(isBus) session.world.update(0,{timeOfDay:session.tod,weather:session.weather,signals:session.signals});
    session.frame();
    await painted();
    if(!isRail&&!session.world.isUnderground){
      setProgress(97,'正在准备道路与车辆材质…');
      await painted();
      try{session.world.stats.warmup=await warmRoadPrograms(session);}
      catch(error){console.warn('[材质预热] 将在首次绘制时准备',error);}
    }
    setProgress(100, '准备就绪');
    await painted();
    audio.resumeIfNeeded?.();
    clearTimeout(routeTimer);
    if(session.cityFlow)session.cityFlow.loadingReceipts=false;
    session.begin();
    if (isBus) game = session;
    else if (isRail) metro = session;
    else explore = session;
  } catch (e) {
    console.error(e);
    try { session?.dispose(); } catch (error) { console.warn(error); }
    renderer.setRenderTarget(null);
    ui.showMainMenu(city.lines, BUS_TYPES, city);
    ui.toast(name + '启动失败：' + e.message, 'warn', 6000);
  } finally {
    clearTimeout(routeTimer);
    if(session?.cityFlow)session.cityFlow.loadingReceipts=false;
    entering = false;
    hideLoading(); syncMode(); checkPlayArea();
  }
}
const start = (cfg) => enter('bus', cfg);
const startExplore = (ride = null, spawn = null) => ride ? enter('ride', ride) : enter('explore', {spawn});
const startMetro = (cfg) => enter('metro', cfg);

function quitToMenu(showMenu = true) {
  inspector?.close();
  if (game) { game.dispose(); game = null; }
  if (explore) { explore.dispose(); explore = null; }
  if (metro) { metro.dispose(); metro = null; }
  audio.setPaused(false);          // 退出时一定解除音频挂起，否则菜单音效和下一局都没有声音
  syncMode();
  if (showMenu && city) {
    // 清空画布
    renderer.setClearColor(0x05070d); renderer.clear();
    ui.showMainMenu(city.lines, BUS_TYPES, city);
    prewarmFlow(city,warmProfile(settings));
  }
}

function applyVolumes() {
  audio.setVolume('master', settings.volMaster);
  audio.setVolume('engine', settings.volEngine);
  audio.setVolume('ambient', settings.volAmbient);
  audio.setVolume('voice', settings.volVoice);
}

let localFrameSampler, warmSettingsTimer;
function perfSample(action){
  if(!localFrameSampler){
    let storage;try{storage=window.localStorage;}catch{}
    localFrameSampler=createFrameSampler({activeHost:()=>ui?.layers.settings?null:(game||explore||metro),version:import.meta.env.VITE_GAME_VERSION,storage});
  }
  if(action==='arm'||action==='gpu'||action==='watch')localFrameSampler.arm(action==='gpu',action==='watch');else if(action==='cancel')localFrameSampler.cancel();
  return{armed:localFrameSampler.armed,watching:localFrameSampler.watching,text:sampleText(localFrameSampler.latest)};
}
const ui = renderer && new UI(uiRoot, settings, {
  perfSample,
  qualityContext:()=>({aa:renderer.getContext().getContextAttributes()?.antialias??null,wantAA:startQuality(settings)!=='low'}),
  onStart: (cfg) => start(cfg),
  onExplore: () => startExplore(),
  onHire:hire=>enter('explore',{hire}),
  onSpawnMap: source => {
    if (!city || inMode() || entering) return;
    const resume = garage.running;
    showSpawnMap({city, source, onStart: spawn => startExplore(null,spawn),
      onCancel: () => { if (resume && !inMode() && !entering) garage.start(); } });
    if (resume) garage.stop();
  },
  onRide: (cfg) => startExplore(cfg),
  onMetro: (cfg) => startMetro(cfg),
  onSettingsChanged: (k, v) => { if (k.startsWith('vol')) applyVolumes(); game?.onSettingsChanged(k, v); explore?.onSettingsChanged?.(k, v); metro?.onSettingsChanged?.(k, v);
    if(city&&!entering&&!inMode()&&['timeOfDay','timeScale','eventDay','passengerRate','weather'].includes(k)){
      clearTimeout(warmSettingsTimer);warmSettingsTimer=setTimeout(()=>{if(city&&!entering&&!inMode())prewarmFlow(city,warmProfile(settings));},300);
    }
  },
  onResume: () => { game?.setPaused(false); metro?.setPaused(false); if (pageZoomed() || portrait.matches) setTimeout(checkPlayArea, 0); },
  onPause: () => { game?.togglePause(true); metro?.togglePause(true); },
  // 退出全屏（多半是按了 Esc）时自动暂停：没有键盘锁的浏览器里 Esc 会被浏览器拿去退全屏，游戏收不到（U14）
  onFsExit: () => pauseAll(),
  onQuit: () => { if (game) game.end(); else if (metro) metro.end(); },
  onRestart: () => start(game?.config || {}),
  onMenu: () => quitToMenu(true),
  onFullscreen: () => {},
  onMenuBus: (typeKey, color, name, trip) => {
    garage.setBus(typeKey, color, name, trip); if (!inMode()) garage.start();
  },
  onMenuStage: (focus, zoom) => garage.setStage(focus, zoom),
  onCompactV4Status: () => audio.compactV4Status?.(),
  onCompactV4Import: async (files) => {
    if (!audio.ctx) audio.unlock();
    return audio.installCompactV4Bank(files);
  },
  onUiSound: (k) => audio.playUi?.(k),
});

// Loaded only when the user opens the pause-menu developer panel.
uiRoot.addEventListener('click', async e => {
  const source=e.target.closest('.ai-inspector-open');
  if(!source)return;
  const session=game||explore||metro;
  if(!session?.traffic)return ui.toast('当前模式没有活跃道路车辆。','info',1800);
  const { DrivingInspector }=await import('./driving_inspector.js');
  if((game||explore||metro)!==session)return;
  inspector ??= new DrivingInspector(uiRoot);
  inspector.open(session,source);
});
// 首页查时刻表；暂停时优先读当前世界，不额外启动一套交通模拟。
uiRoot.addEventListener('click', e => {
  const source = e.target.closest('.mm-ops-entry, .ops-pause');
  if (!source || !city || entering) return;
  const session = game || explore || metro;
  audio.playUi?.('ok');
  const suspendGarage = !session && garage.running;
  showDispatchBoard({ city, settings, traffic: session?.traffic, hour: session?.tod, source,
    onClose: () => { if (suspendGarage && !inMode() && !entering) garage.start(); } });
  if (suspendGarage) garage.stop();
});

/** 把正在运行的模式暂停（切到后台、退出全屏时用）。三个模式都处理；以前漫游模式切到后台不暂停 */
function pauseAll(note = '') {
  if (game && !game.paused && !game.ended) game.togglePause(true);
  if (metro && !metro.paused && !metro.ended) metro.togglePause(true);
  if (explore && !explore.paused) explore.togglePause(true, note);
  else if (explore && note) explore.hud.showPause(true, note);
  if (note) ui.pauseNote(note);
}
// 修复轮 2（U18）：菜单、设置、暂停页现在允许双指放大。但放大着的时候不能开车——HUD 有一部分在屏幕外，
// 而游戏画面上的手势（环视、捏合缩放视角）都归游戏，在游戏画面上缩不回去。所以：模式运行中只要页面处于放大状态就自动暂停，
// 暂停页（可以捏合）上提示先缩回去。电脑上用触控板捏合放大页面也走这里。
const vv = window.visualViewport;
const pageZoomed = () => !!vv && vv.scale > 1.02;
const ZOOM_NOTE = '页面处于放大状态：先双指捏合缩回原始大小，再继续';
// 和 #rotate-hint 的条件保持一致。遮罩出现前暂停；转回横屏后由玩家确认继续。
const portrait = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
function checkPlayArea() {
  if (!inMode()) return;
  if (pageZoomed()) pauseAll(ZOOM_NOTE);
  else if (portrait.matches || document.hidden) pauseAll();
}
function resizeGame() {
  checkPlayArea();
  game?.resize(); explore?.resize(); metro?.resize();
}
portrait.addEventListener?.('change', checkPlayArea);
// Android 浏览器弹出键盘时通常只缩小 visualViewport，不改 CSS vh。
function syncPhoneViewport() {
  if (!vv || pageZoomed()) return;
  uiRoot.style.setProperty('--tp-window-height', vv.height + 'px');
  uiRoot.style.setProperty('--tp-window-top', vv.offsetTop + 'px');
  uiRoot.classList.toggle('tp-short-window', vv.height < 265);
}
syncPhoneViewport();
vv?.addEventListener('resize', () => { checkPlayArea(); syncPhoneViewport(); });
vv?.addEventListener('scroll', syncPhoneViewport);
window.addEventListener('resize', resizeGame);
window.addEventListener('orientationchange', () => setTimeout(resizeGame, 300));
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseAll(); });

// 首屏 → 城市十道工序 → 车库首帧 → 完整主菜单。菜单不再以空线路状态抢先出现。
const bootT = { script: Math.round(performance.now()) };
async function boot() {
  try {
    const fonts = prepareBusDisplayFonts();
    await painted();
    bootT.splashPaint = Math.round(performance.now());
    const total = BUILD_PHASES.reduce((n, phase) => n + phase[2], 0);
    const generator = buildCitySteps(undefined, true, { plan: STARTUP_PLAN });
    let lastPaint = 0, shown = 3;
    let done = 0, result;
    bootT.cityStart = Math.round(performance.now());
    setProgress(3, '正在生成' + BUILD_PHASES[0][1] + '…');
    await painted();
    while (!(result = generator.next()).done) {
      if (typeof result.value === 'object') {
        const { key, part, title } = result.value;
        const weight = BUILD_PHASES.find(phase => phase[0] === key)[2];
        // 快速批次合并到下一帧；整阶段、慢批次和车库首帧仍在输入解锁前真正绘制。
        if (performance.now() - lastPaint < 75) continue;
        shown = Math.max(shown, 3 + 86 * (done + part * weight) / total);
        setProgress(shown, '正在生成' + title + '…');
        await painted(); lastPaint = performance.now();
        continue;
      }
      const index = BUILD_PHASES.findIndex(phase => phase[0] === result.value);
      if (index < 0) continue;
      if (index === 0) done = 0; // 不同引擎的几何校验不一致时可回退重建。
      done += BUILD_PHASES[index][2];
      const next = BUILD_PHASES[index + 1];
      if (next) {
        shown = Math.max(shown, 3 + 86 * done / total);
        setProgress(shown, '正在生成' + next[1] + '…');
        await painted(); lastPaint = performance.now();
      }
    }
    const ready = result.value;
    installCorridor(ready);
    bootT.cityEnd = Math.round(performance.now());
    ready.buildMs = bootT.cityEnd - bootT.cityStart;
    setProgress(89, '正在准备车辆与线路…');
    await painted();
    await Promise.race([fonts, new Promise(resolve => setTimeout(resolve,250))]);
    ui.showMainMenu(ready.lines, BUS_TYPES, ready);
    bootT.menu = Math.round(performance.now());
    setProgress(96, '正在绘制主界面…');
    await painted(); // garage.start 已经注册了车库的首帧。
    bootT.garagePaint = Math.round(performance.now());
    setProgress(100, '城市已就绪');
    await painted();
    city = ready;
    hideLoading();
    // Prepare visible initial queues and scheduled manifests from actual OD history while the player chooses a mode.
    prewarmFlow(city,warmProfile(settings));
    bootT.menuPaint = bootT.menuFull = Math.round(performance.now());
  } catch (e) {
    console.error(e); garage.stop(); hideLoading();
    uiRoot.innerHTML = `<section class="screen interactive gl-unavailable" role="alert">
      <div>临江公交</div><h1>城市加载失败</h1><p>请重新加载游戏后再试。</p>
      <button type="button" class="btn primary">重新加载</button></section>`;
    uiRoot.querySelector('button').onclick = () => location.reload();
  }
}
if (renderer) boot();

// 调试句柄：只在开发模式或地址带 ?debug 时挂出（修复轮 2 · S36）。自动化测试用 index.html?debug 打开。
const DEBUG = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV) || /[?&]debug\b/.test(location.search);
if (renderer && DEBUG) window.__bussim = { garage, settings, bootT, audio, get game() { return game; }, get explore() { return explore; }, get metro() { return metro; }, start, startExplore, startMetro, quitToMenu, get city() { return city; }, get flowSnapshot(){return city ? getCityFlow(city).snapshot() : null;}, renderer, ui, THREE };
