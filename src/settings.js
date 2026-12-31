import { MODE_ACTIONS, SHARED, rebind } from './keymap.js';
// 设置：默认值 + localStorage 持久化
const KEY = 'bussim.settings.v1';
const LEGACY_METRO_KEY = 'bussim.metro.v1';   // 修复轮 2（U09）：地铁配置并入主设置，旧键只在迁移时读一次
const hasWin = typeof window !== 'undefined';
const mq = (q) => { try { return hasWin && typeof window.matchMedia === 'function' && window.matchMedia(q).matches; } catch (e) { return false; } };
// 有没有触摸屏（触屏笔记本、二合一设备也算）
const isTouch = hasWin && (('ontouchstart' in window) || ((typeof navigator !== 'undefined' && navigator.maxTouchPoints) || 0) > 0);
// 修复轮 2（D02）：是不是“主要靠触摸操作”的设备（手机 / 平板）。判据是主指针为粗指针；
// 触屏笔记本的主指针是鼠标或触控板（pointer: fine），不算。拿不到 matchMedia 时退回“有触摸屏”。
const isMobile = isTouch && (hasWin && typeof window.matchMedia === 'function' ? mq('(pointer: coarse)') : true);

export const METRO_ATO_LABELS = Object.freeze(['随机','低','中低','中','中高','高']);

export const METRO_DEFAULTS = { lineId: 1, dir: 1, startStationId: null, period: 'peak', mode: 'CM', atoEfficiency: 0, assist: true, stopAssist: true, vigilance: true, weather: 'clear' };

export const defaults = {
  cockpit: {},  // 仅横屏公交驾驶，按安全区保存相对偏移
  quality: 'auto',        // 'auto'|'low'|'medium'|'high'|'ultra'
  shadowQuality: 'auto',  // 'auto'(跟随档位)|'off'|'low'|'medium'|'high'|'ultra'
  reflections: 'auto',    // 'auto'|'off'|'static'|'live'
  clouds: true,
  mobileBoost: isMobile,
  dynamicResolution: false,
  fpsLimit: 0,  // 仅限制显示提交，默认不限。
  maxBuses: 36,           // 同时在路上的 AI 公交上限（按时刻表在玩家周围生成）
  resolution: 1.0,        // 渲染分辨率倍率 0.5..1.5（乘 devicePixelRatio 上限由 main 控制）
  shadows: true,
  viewScale: isMobile ? 0.75 : 1,   // 修复轮 3（U02）：手机默认 0.75（细节半径、雾、车辆显示距离都跟着缩小）。视距倍率 0.5..1.5：乘到画质档位的建筑细节半径、雾 / 远裁面和车辆显示距离上（修复轮 2 · U06）
  volMaster: 0.8, volEngine: 0.8, volAmbient: 0.6, volVoice: 1.0,
  voiceAnnounce: true,
  busAnnounceStyle: 'standard', // standard: 站名和换乘；brief: 必要站名及安全提示。
  driverTurnVoice: true,  // 驾驶语音可单独关闭，不影响转弯箭头。
  passengerRate: 1.0,     // 客流倍率 0..3
  trafficDensity: 1.0,    // 0..2
  weather: 'auto',        // 'auto'|'clear'|'cloudy'|'rain'|'fog'
  eventDay: 'auto',
  timeMode: 'auto',       // 'auto'(自动流逝)|'fixed'
  timeOfDay: 8,           // 起始/固定时刻 0..24
  timeScale: 4,           // 自动流逝时游戏秒/现实秒（第10轮：10 → 4，公交发车间隔按游戏时钟算，4 倍时车流密度合适）
  rev: 12,                // 设置版本：用于迁移旧默认值
  signalFast: false,      // 红灯快速模式：信号相位和倒计时同步加速，车辆通行同步
  difficulty: 'normal',   // 'easy'|'normal'|'hard'
  controlMode: 'auto',    // 'auto'(按设备)|'keyboard'|'touch'
  steerSensitivity: 1.0,  // 0.3..2
  autoHold: true,         // 停车自动驻车（自动手刹）
  units: 'kmh',           // 'kmh'|'mph'
  showFps: false,
  pickupMode:'balanced',
  showRideSpeed: false,
  lineId: null,
  busType: 'b12',
  wrapByLine: {},         // 手动选定的涂装；缺省为随线配车
  busByLine: {},          // 每条线路上次选的车型 { [lineId]: typeKey }（修复轮 2 · U04）
  rideEfficiency: 'auto',
  metro: { ...METRO_DEFAULTS },   // 地铁驾驶设置页的选择（修复轮 2 · U09）
  keyBinds: {},           // 修复轮 3（S33 / U15）：改过的键位，格式见 keymap.js。空 = 全部默认
};

const clone = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
const freshDefaults = () => { const o = {}; for (const k in defaults) o[k] = clone(defaults[k]); return o; };

export const settings = freshDefaults();

const ranges={resolution:[.5,1.5],viewScale:[.5,1.5],volMaster:[0,1],volEngine:[0,1],volVoice:[0,1],volAmbient:[0,1],
  trafficDensity:[0,2],passengerRate:[0,3],maxBuses:[12,60],timeScale:[1,60],timeOfDay:[0,24],steerSensitivity:[.3,2]};
const choices={fpsLimit:[0,30,40,60],quality:['auto','low','medium','high','ultra'],shadowQuality:['auto','off','low','medium','high','ultra'],
  reflections:['auto','off','static','live'],weather:['auto','clear','cloudy','rain','fog'],eventDay:['auto','workday','weekend'],timeMode:['auto','fixed'],
  difficulty:['easy','normal','hard'],units:['kmh','mph'],rideEfficiency:['auto','slow','gentle','normal','brisk','extreme']};
function validateSettings(s) {
  for(const [k,v] of Object.entries(defaults)) if(typeof v==='boolean' && typeof s[k]!=='boolean') s[k]=v;
  for(const [k,[a,b]] of Object.entries(ranges)){
    if(!Number.isFinite(s[k]) || s[k]<a || s[k]>b)s[k]=defaults[k];
  }
  for(const k of ['maxBuses','timeScale'])s[k]=Math.round(s[k]);
  for(const [k,list] of Object.entries(choices))if(!list.includes(s[k]))s[k]=defaults[k];
  const id=v=>Number.isSafeInteger(v)&&v>=0;
  if(!id(s.lineId))s.lineId=null;
  if(typeof s.busType!=='string'||!/^([a-z][a-z0-9-]{0,24})$/i.test(s.busType))s.busType=defaults.busType;
  const m=s.metro;
  if(!id(m.lineId)||m.lineId<1||m.lineId>10)m.lineId=1;
  if(!id(m.startStationId))m.startStationId=null;
  if(!id(m.atoEfficiency)||m.atoEfficiency>5)m.atoEfficiency=0;
  m.express=m.lineId===10&&m.express===true;
  for(const k of ['assist','stopAssist','vigilance'])if(typeof m[k]!=='boolean')m[k]=METRO_DEFAULTS[k];
  for(const [k,list] of Object.entries({dir:[1,-1],mode:['CM','ATO','RM'],period:['peak','offpeak','night'],weather:choices.weather.slice(1)}))
    if(!list.includes(m[k]))m[k]=METRO_DEFAULTS[k];
  const allowed=new Set(SHARED.filter(x=>!x.locked).map(x=>'shared:'+x.id));
  for(const [scope,actions] of Object.entries(MODE_ACTIONS))for(const [action] of actions)allowed.add(scope+':'+action);
  const binds={};
  for(const [k,v] of Object.entries(s.keyBinds))if(allowed.has(k)&&typeof v==='string'&&/^[a-z][a-z0-9]{0,30}$/i.test(v))rebind(binds,k,v);
  s.keyBinds=binds;
  for(const k of ['busByLine','wrapByLine'])s[k]=Object.fromEntries(Object.entries(s[k]).filter(([id,v])=>
    /^(coach:)?[0-9]+$/.test(id)&&typeof v==='string'&&v.length<80));
}

/** 把存档对象合并进 settings（只认 defaults 里有的键），并做版本迁移。导出给测试用。 */
export function mergeStored(obj, legacyMetro = null) {
  if (!obj || typeof obj !== 'object') obj = {};
  for (const k in defaults) {
    if (!(k in obj)) continue;
    const d = defaults[k], v = obj[k];
    if (d && typeof d === 'object') { if (v && typeof v === 'object') settings[k] = { ...clone(d), ...clone(v) }; }
    else settings[k] = v;
  }
  if(!['fast','balanced','real'].includes(settings.pickupMode))settings.pickupMode='balanced';
  settings.showRideSpeed = obj.rev >= 12 && obj.showRideSpeed === true;
  if (!(obj.rev >= 10)) { if (obj.timeScale === 10) settings.timeScale = 4; }   // 旧版默认 10 倍流速 → 4 倍
  if (!(obj.rev >= 11)) {
    // 旧版的 controlMode 默认值是“有触摸屏就触屏”。值等于旧默认的，视为没改过，改成自动；不等的是玩家自己选的，保留。
    if ('controlMode' in obj && obj.controlMode === (isTouch ? 'touch' : 'keyboard')) settings.controlMode = 'auto';
    // 旧版“视距”是 200–1200 的米数，只管车辆显示距离；新版是倍率。旧值 600 对应 100%。
    if (typeof obj.viewDistance === 'number' && !('viewScale' in obj)) settings.viewScale = Math.max(0.5, Math.min(1.5, Math.round(obj.viewDistance / 600 * 20) / 20));
    if (legacyMetro && typeof legacyMetro === 'object' && !obj.metro) settings.metro = { ...METRO_DEFAULTS, ...legacyMetro };
  }
  if (!['standard', 'brief'].includes(settings.busAnnounceStyle)) settings.busAnnounceStyle = 'standard';
  if (typeof settings.driverTurnVoice !== 'boolean') settings.driverTurnVoice = defaults.driverTurnVoice;
  if (!['auto', 'keyboard', 'touch'].includes(settings.controlMode)) settings.controlMode = 'auto';
  validateSettings(settings);
  settings.rev = defaults.rev;
  return settings;
}

try {
  const raw = localStorage.getItem(KEY);
  let legacy = null;
  try { legacy = JSON.parse(localStorage.getItem(LEGACY_METRO_KEY) || 'null'); } catch (e) { legacy = null; }
  if (raw) mergeStored(JSON.parse(raw), legacy);
  else if (legacy) mergeStored({}, legacy);
} catch (e) { /* ignore */ }

const listeners = new Set();
export function onSettingsChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }

export function saveSettings(changedKey) {
  let ok=true;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { ok=false; }
  for (const cb of listeners) { try { cb(settings, changedKey); } catch (e) { console.error(e); } }
  return {ok};
}

/** 恢复默认设置（含地铁配置、每条线的车型记录）。返回被改动的键，调用方据此刷新界面和渲染。 */
export function resetSettings() {
  const fresh = freshDefaults(), changed = [];
  for (const k in fresh) { if (JSON.stringify(settings[k]) !== JSON.stringify(fresh[k])) changed.push(k); settings[k] = fresh[k]; }
  try { localStorage.removeItem(LEGACY_METRO_KEY); } catch (e) { /* ignore */ }
  saveSettings('reset');
  return changed;
}

export const IS_TOUCH = isTouch;
export const IS_MOBILE = isMobile;
// WebGL context options cannot be changed in place. Latch all parts of this
// profile together, so the switch never leaves half the scene in either mode.
export const MOBILE_BOOST = settings.mobileBoost === true;
/**
 * 修复轮 2（D01）：是否使用触屏界面。三个模式（公交驾驶 / 城市漫游 / 地铁驾驶）都用这一个函数。
 * controlMode = 'touch' → 是；'keyboard' → 否；'auto' → 看设备是不是手机 / 平板。
 */
export function useTouchUI(s = settings) {
  const m = s && s.controlMode;
  return m === 'touch' || (m !== 'keyboard' && isMobile);
}
