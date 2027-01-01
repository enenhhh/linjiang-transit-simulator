import {BusV3Voice,busV3Key} from './bus_v3_audio.js';
import {loadCompactV5Bank,isCompactV5Bank} from './compact_v5_bank.js';
import { TramWayside } from './tram/audio.js';
import { StreetSound } from './street_sound.js';
import {loadCompactV4Bank,CompactV4Voice,V4DoorProgress,V4_SYNTH_PROFILE,prepareV4} from './compact_v4_engine.js';
import { COMPACT_SOUND_KEY, COMPACT_SOUND_KIT, COMPACT_HARM, COMPACT_RECUP_HARM, compactDriveParams, CompactWarning, CompactDoorVoice } from './compact_bus_sound.js';
import { decodeBusSafetyRecordings } from './bus_safety_recordings.js';
// src/audio.js — Web Audio 车辆设备音效与内嵌车外语音
// 分类音量：master / engine / ambient / voice；车内设备音效(门/铃/喇叭/碰撞)直接挂 master
export { Announcer } from './announcer.js';

const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 第 11 轮：各车型动力总成的声音特征（以前所有车都是同一套电机声）。
// pk 电机音调倍率；harm 五个谐波的强度；lvl 电机总音量；woo 加速“呜”声；pwm* 逆变器载波；engine 带柴油机（插电混动）；hum/wire 无轨电车的整流嗡声和集电靴擦线声
export const DRIVE_SOUND = {
  evR:     { pk: .78, harm: [.59,.18,.13,.09,.04], lvl: .74, woo: .76, pwm: .34, pwmBase: 2100, pwmStep: 100, pwmMax: 3200 },
  ev:      { pk: 1.0,  harm: [0.5, 0.25, 0.12, 0.08, 0.05], lvl: 1.0,  woo: 1.0, pwm: 1.0,  pwmBase: 2000, pwmStep: 250, pwmMax: 4000 },
  ev2:     { pk: 1.38, harm: [0.34, 0.3, 0.05, 0.03, 0.1],  lvl: 0.6,  woo: 0.4, pwm: 0.45, pwmBase: 5200, pwmStep: 0,   pwmMax: 5200 },
  evS:     { pk: 1.75, harm: [0.4, 0.12, 0.3, 0.04, 0.03],  lvl: 0.9,  woo: 0.5, pwm: 1.2,  pwmBase: 3000, pwmStep: 400, pwmMax: 6000 },
  evH:     { pk: 0.72, harm: [0.6, 0.4, 0.2, 0.12, 0.06],   lvl: 1.25, woo: 1.6, pwm: 0.8,  pwmBase: 1500, pwmStep: 200, pwmMax: 3000 },
  evD:     { pk: 0.86, harm: [0.5, 0.15, 0.28, 0.1, 0.02],  lvl: 1.0,  woo: 1.2, pwm: 0.6,  pwmBase: 1800, pwmStep: 300, pwmMax: 3600 },
  trolley: { pk: 0.6,  harm: [0.55, 0.45, 0.3, 0.2, 0.12],  lvl: 1.3,  woo: 2.0, pwm: 1.8,  pwmBase: 600,  pwmStep: 180, pwmMax: 1700, hum: 0.045, wire: 1 },
  hybrid:  { pk: 0.9,  harm: [0.45, 0.2, 0.1, 0.05, 0.03],  lvl: 0.5,  woo: 0.5, pwm: 0.7,  pwmBase: 2400, pwmStep: 250, pwmMax: 4000, engine: 1 },
  // 修复轮 1 新增车型：
  // evM   10.5 米纯电动：碳化硅逆变器，载波很高、分级很细，电机声清脆
  // fcell 12 米氢燃料电池：电机声小，但有燃料电池空压机“嘘——”的啸叫（跟油门走、有滞后）、散热风扇声，隔一阵排氢“嗤”一声
  // coach 机场大巴：隔音好、电机声闷，带两挡变速箱——45 km/h 左右换挡时电机音调掉下去
  evM:     { pk: 1.18, harm: [0.3, 0.1, 0.34, 0.02, 0.12],  lvl: 0.75, woo: 0.3, pwm: 0.9,  pwmBase: 4000, pwmStep: 500, pwmMax: 8000 },
  fcell:   { pk: 0.95, harm: [0.42, 0.3, 0.06, 0.1, 0.02],  lvl: 0.55, woo: 0.6, pwm: 0.35, pwmBase: 3200, pwmStep: 0,   pwmMax: 3200, fc: 1 },
  coach:   { pk: 0.8,  harm: [0.5, 0.34, 0.16, 0.03, 0.02], lvl: 0.5,  woo: 0.9, pwm: 0.25, pwmBase: 6000, pwmStep: 0,   pwmMax: 6000, shift: 45 },
};
/**
 * 修复轮 1：每种车自己的“设备声”（以前喇叭、关门提示音、气路声所有车共用一套）。键和 DRIVE_SOUND 相同（= BUS_TYPES[x].drive）。
 * horn   喇叭：f 各音的频率，type 波形，bp 号筒共振频率，vol 音量
 * beep   关门提示音：f 依次响的音，type 波形，dur 每声长度，gap 间隔，vol 音量
 * door   门机：air 气动门的嘶声频率（0 = 电动门，改成电机“嗡”一声），dur 行程时间
 * hiss   刹停排气：f 频率，dur 长度，vol 音量，n 连响几声（铰接车前后两节各一声）
 * cmp    空压机：f 活塞频率，vol 音量；hvac 空调风机的嗡声频率
 */
export const BUS_SOUND = {
  [COMPACT_SOUND_KEY]: COMPACT_SOUND_KIT,
  evR:     { horn: { f: [345, 435], type: 'triangle', bp: 735, vol: .34 }, beep: { f: [740], type: 'sine', dur: .16, gap: .24, vol: .085 }, door: { air: 2500, dur: 1.08 }, hiss: { f: 1960, dur: .55, vol: .24, n: 1 }, cmp: { f: 23, vol: .8 }, hvac: 92 },
  ev:      { horn: { f: [420, 500], type: 'square', bp: 900, vol: 0.35 },        beep: { f: [2200, 2200, 2200], type: 'square', dur: 0.15, gap: 0.3, vol: 0.12 },    door: { air: 4200, dur: 1.0 }, hiss: { f: 3000, dur: 0.6, vol: 0.3, n: 1 },   cmp: { f: 27, vol: 1 },    hvac: 98 },
  ev2:     { horn: { f: [392, 494], type: 'sawtooth', bp: 1150, vol: 0.3 },      beep: { f: [1568, 1245, 1568, 1245], type: 'sine', dur: 0.2, gap: 0.22, vol: 0.14 }, door: { air: 0, dur: 0.9 },    hiss: { f: 4200, dur: 0.35, vol: 0.2, n: 1 }, cmp: { f: 46, vol: 0.6 },  hvac: 118 },
  hybrid:  { horn: { f: [350, 440], type: 'square', bp: 700, vol: 0.4 },         beep: { f: [1000], type: 'square', dur: 0.55, gap: 0.6, vol: 0.1 },                 door: { air: 3500, dur: 1.2 }, hiss: { f: 2200, dur: 0.9, vol: 0.34, n: 1 },  cmp: { f: 22, vol: 1.3 },  hvac: 86 },
  evS:     { horn: { f: [520, 622], type: 'square', bp: 1300, vol: 0.28 },       beep: { f: [2900, 2900], type: 'square', dur: 0.09, gap: 0.16, vol: 0.1 },          door: { air: 0, dur: 0.7 },    hiss: { f: 3800, dur: 0.3, vol: 0.2, n: 1 },   cmp: { f: 35, vol: 0.7 },  hvac: 132 },
  evH:     { horn: { f: [330, 415], type: 'square', bp: 800, vol: 0.4 },         beep: { f: [1800, 1800, 1800, 1800], type: 'square', dur: 0.12, gap: 0.24, vol: 0.12 }, door: { air: 4000, dur: 1.2 }, hiss: { f: 2800, dur: 0.55, vol: 0.3, n: 2 }, cmp: { f: 24, vol: 1.1 },  hvac: 92 },
  trolley: { horn: { f: [300, 400], type: 'square', bp: 650, vol: 0.38 },        beep: { f: [880, 880], type: 'triangle', dur: 0.5, gap: 0.42, vol: 0.2 },           door: { air: 3900, dur: 1.1 }, hiss: { f: 2600, dur: 0.7, vol: 0.32, n: 1 },  cmp: { f: 18, vol: 1.5 },  hvac: 100 },
  evD:     { horn: { f: [440, 523, 659], type: 'sawtooth', bp: 1000, vol: 0.3 }, beep: { f: [1319, 1047], type: 'sine', dur: 0.35, gap: 0.3, vol: 0.16 },            door: { air: 4400, dur: 1.0 }, hiss: { f: 3200, dur: 0.6, vol: 0.28, n: 1 },  cmp: { f: 29, vol: 0.9 },  hvac: 104 },
  evM:     { horn: { f: [466, 587], type: 'square', bp: 1050, vol: 0.32 },       beep: { f: [1760, 2093, 2637], type: 'sine', dur: 0.16, gap: 0.17, vol: 0.14 },      door: { air: 0, dur: 0.85 },   hiss: { f: 3600, dur: 0.4, vol: 0.22, n: 1 },  cmp: { f: 40, vol: 0.6 },  hvac: 124 },
  fcell:   { horn: { f: [400, 505], type: 'sawtooth', bp: 950, vol: 0.33 },      beep: { f: [2000, 2000, 0, 2000, 2000], type: 'triangle', dur: 0.08, gap: 0.12, vol: 0.16 }, door: { air: 4300, dur: 1.0 }, hiss: { f: 3400, dur: 0.5, vol: 0.26, n: 1 }, cmp: { f: 31, vol: 0.8 }, hvac: 110 },
  coach:   { horn: { f: [311, 370, 466], type: 'square', bp: 750, vol: 0.42 },   beep: { f: [1175], type: 'sine', dur: 0.6, gap: 0.6, vol: 0.14 },                   door: { air: 3000, dur: 1.5 }, hiss: { f: 2400, dur: 0.85, vol: 0.34, n: 1 }, cmp: { f: 26, vol: 0.9 },  hvac: 80 },
};
// Cabin annunciator, separate from both the exterior speech clips and a car's relay.
const INDICATOR_MODERN_BUS = new Set(['ev2', 'evM', 'evS', 'evH', 'fcell']);
const ENG_GEAR = [92, 56, 37, 27, 21];          // 混动车柴油机各挡：每 km/h 对应的转速

export class BusAudio {
  constructor() {
    this.ctx = null;
    this.master = 0.8;
    this.vol = { master: 0.8, engine: 1, ambient: 1, voice: 1 };
    this.enabled = { master: true, engine: true, ambient: true, voice: true };
    this._indT = 0; this._indOn = false; this._rainOn = false; this._hornOn = false;
    this._inside = true; this._lastDoorsMoving = false; this._soundKey = 'ev';
  }

  /** Called from a real user gesture. Resume distinctly from initialization;
   * a mobile interruption or long loading step must not leave the session mute. */
  unlock() {
    if (!AC) return false;
    try {
      if (!this.ctx || this.ctx.state==='closed') {
        if(this.ctx){
          this._releaseV3();
          this._compactDoor=null;this._compactWarning=null;this._v4Door=null;this._v4Voice=null;
          this._v4MixState=null;this._v4Progress=null;this._v4BankPromise=null;this._v5Ready=false;this._v5Failed=false;
          this._v4Bank=null;this._v4Imported=false;this.street=null;this.tramWayside=null;
          this._v4Epoch=(this._v4Epoch||0)+1;
        }
        this.ctx = new AC(); this._v4BuildFailed=false;this._v4RetryAt=0;this._v4Attempts=0;this._build();
        const context = this.ctx;
        context.addEventListener?.('statechange',()=>{
          if(this.ctx===context&&this._paused&&context.state==='running'){
            try{Promise.resolve(context.suspend()).catch(()=>{});}catch{}
          }
        });
        this.busSafetyReady = decodeBusSafetyRecordings(context).then(clips => {
          if (this.ctx === context) this.busSafetyClips = clips;
        }).catch(error=>console.warn('车外语音资源暂不可用',error));
      }
      this._paused = false;
      this.resumeIfNeeded(true);
      // Formula-only V5 builds once per context during loading in small slices.
      // Never block the gesture, optional Worklet, or first game entry.
      this.ensureCompactV4Bank();
    } catch (e) { this.ctx = null; return false; }
    try {
      const ss = window.speechSynthesis;
      if (ss) {
        ss.getVoices();
        ss.resume?.();
        if (typeof SpeechSynthesisUtterance !== 'undefined' && !this._ttsPrimed) {
          this._ttsPrimed = true;
          const u = new SpeechSynthesisUtterance(' ');
          u.lang = 'zh-CN'; u.volume = 0.01;
          ss.speak(u);
        }
      }
    } catch (e) { /* ignore */ }
    return true;
  }

  // Real gestures and foreground transitions are allowed to retry a failed
  // or interrupted resume. Do not create a new context or unpause a game.
  resumeIfNeeded(force=false){
    const c=this.ctx;
    if(!c||this._paused||c.state==='closed'||(!force&&c.state==='running'))return false;
    try{
      Promise.resolve(c.resume()).then(()=>{
        // A pause may have happened while resuming, e.g. a native interruption.
        if(this.ctx!==c)return;
        if(this._paused&&c.state==='running')Promise.resolve(c.suspend()).catch(()=>{});
      }).catch(()=>{});
      return true;
    }catch{return false}
  }

  // Preserve explicit pause across asynchronous native context state changes.
  setPaused(on) {
    this._paused = !!on;
    const c=this.ctx;
    try {
      if(c&&c.state!=='closed'){
        if(on&&c.state==='running'){
          Promise.resolve(c.suspend()).then(()=>{
            if(this.ctx===c&&!this._paused)this.resumeIfNeeded(true);
          }).catch(()=>{});
        }else if(!on)this.resumeIfNeeded(true);
      }
    } catch(e) { /* ignore */ }
    try {
      const ss = typeof window !== 'undefined' ? window.speechSynthesis : null;
      if (ss) { if (on) ss.pause(); else ss.resume(); }
    } catch (e) { /* ignore */ }
  }
  get paused() { return !!this._paused; }

  setMaster(v) { this.vol.master = this.master = clamp(+v || 0, 0, 1); this._applyVol(); }
  /** cat: 'master'|'engine'|'ambient'|'voice'；第二参数 bool 开关 */
  setEnabled(cat, on) { if (cat in this.enabled) { this.enabled[cat] = !!on; this._applyVol(); } }
  /** 可选：分类音量 0..1 */
  setVolume(cat, v) { if (cat in this.vol) { this.vol[cat] = clamp(+v || 0, 0, 1); if (cat === 'master') this.master = this.vol.master; this._applyVol(); } }
  voiceVolume() { return (this.enabled.master && this.enabled.voice) ? this.vol.master * this.vol.voice : 0; }

  _applyVol() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, g = (c) => (this.enabled[c] ? this.vol[c] : 0);
    this.gMaster.gain.setTargetAtTime(g('master'), t, 0.03);
    this.gEngine.gain.setTargetAtTime(g('engine'), t, 0.03);
    this.gAmbient.gain.setTargetAtTime(g('ambient'), t, 0.03);
    this.warningG.gain.setTargetAtTime(g('ambient') * (this._narrating ? .70 : 1), t, 0.03);
    this.gVoice.gain.setTargetAtTime(g('voice'), t, 0.03);
    this._setV4Mix?.(this._v4MixState,t);
  }

  _noiseBuf(sec = 2, brown = false) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return b;
  }
  _noiseSrc(buf) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; }
  _gain(v, dest) { const g = this.ctx.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; }
  _filter(type, f, q, dest) { const x = this.ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; if (dest) x.connect(dest); return x; }
  _osc(type, f, dest) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; if (dest) o.connect(dest); o.start(); return o; }

  _build() {
    const c = this.ctx;
    this.gMaster = this._gain(this.vol.master, c.destination);
    // 车内/车外视角滤波：engine 与 ambient 经过 view 低通
    // 降低背景给语音让位；不改用户音量，也不压住转向灯、门铃或警告音。
    this.bed = this._gain(1, this.gMaster);
    this.view = this._filter('lowpass', 6000, 0.5, this.bed);
    this.gEngine = this._gain(1, this.view);
    this.gAmbient = this._gain(1, this.view);
    this.warningG = this._gain(1, this.gMaster); // 跟环境音滑杆走，不被自己的语音压低
    this.gFx = this._gain(1, this.gMaster);      // 车内设备音效（门、铃、刷卡等）不经视角滤波
    this.gVoice = this._gain(1, this.gMaster);   // 报站提示音
    this.white = this._noiseBuf(2); this.brown = this._noiseBuf(3, true);

    // —— 电机啸叫：多谐波 ——
    this.motorBus = this._gain(0, this.gEngine);
    this.harm = [[1, 0.5], [2, 0.25], [3, 0.12], [4.5, 0.08], [6, 0.05]].map(([m, a]) => {
      const g = this._gain(a, this.motorBus); return { o: this._osc('sine', 200 * m, g), m, g, a };
    });
    // 加速“呜”：锯齿 + 共振低通
    this.wooF = this._filter('lowpass', 800, 6, null);
    this.wooG = this._gain(0, this.gEngine); this.wooF.connect(this.wooG);
    this.woo = this._osc('sawtooth', 100, this.wooF);
    // 逆变器 PWM 载波：方波 + 噪声经带通
    this.pwmG = this._gain(0, this.gEngine);
    this.pwmF = this._filter('bandpass', 2600, 8, this.pwmG);
    this.pwm = this._osc('square', 2600, this.pwmF);
    this.pwmNoiseG = this._gain(0, this.pwmG);
    this._noiseSrc(this.white).connect(this._filter('bandpass', 5000, 3, this.pwmNoiseG));
    // —— 风噪 / 胎噪 / 颠簸 ——
    this.windG = this._gain(0, this.gAmbient);
    this.windF = this._filter('bandpass', 500, 0.7, this.windG); this._noiseSrc(this.white).connect(this.windF);
    this.tireG = this._gain(0, this.gAmbient);
    this.tireF = this._filter('lowpass', 300, 1, this.tireG); this._noiseSrc(this.brown).connect(this.tireF);
    this.roughG = this._gain(0, this.gAmbient);
    // AudioParam 的调制是相加，不是相乘。先在独立节点调制，再经速度包络，停车才真正归零。
    const tread = this._gain(.75, this.roughG);
    this.roughLfo = this._osc('sine', 9, this._gain(.25, tread.gain));
    this._noiseSrc(this.brown).connect(this._filter('lowpass', 120, 2, tread));
    this.bodyG = this._gain(0, this.gAmbient);
    this._noiseSrc(this.brown).connect(this._filter('bandpass', 118, 1.2, this.bodyG));
    this.sprayG = this._gain(0, this.gAmbient);
    this._noiseSrc(this.white).connect(this._filter('bandpass', 2100, .7, this.sprayG));
    // —— 雨声 ——
    this.rainG = this._gain(0, this.gAmbient);
    const rf = this._filter('highpass', 1200, 0.5, this._filter('lowpass', 9000, 0.5, this.rainG));
    this._noiseSrc(this.white).connect(rf);
    this.rainDropG = this._gain(0, this.rainG);
    this._noiseSrc(this._dropBuf()).connect(this._filter('bandpass', 3000, 1, this.rainDropG));
    // —— 气泵嘶声（门） ——
    this.hissG = this._gain(0, this.gFx);
    this._noiseSrc(this.white).connect(this._filter('bandpass', 4500, 1.2, this.hissG));
    // —— 空调风机（车内一直有的低沉风声）、空压机（隔一阵打一次气，停下来以后“嗤”一声排水） ——
    this.hvacG = this._gain(0, this.gAmbient);
    this._noiseSrc(this.brown).connect(this._filter('bandpass', 420, 0.5, this.hvacG)); this.hvacO = this._osc('sine', 98, this._gain(0.035, this.hvacG));
    this.cmpG = this._gain(0, this.gAmbient); this.cmpF = this._filter('lowpass', 300, 2.5, this.cmpG);
    this.cmpO = this._osc('sawtooth', 27, this.cmpF); this._noiseSrc(this.brown).connect(this._gain(0.6, this.cmpF));
    this._cmpT = 25; this._cmpOn = 0; this._brakeArmed = false; this._air = 1;
    // —— 柴油机（插电混动车）：点火基频锯齿 + 半阶方波 + 燃烧噪声，经共振低通；另有高频敲击声 ——
    this.engG = this._gain(0, this.gEngine); this.engF = this._filter('lowpass', 380, 3, this.engG);
    this.engO1 = this._osc('sawtooth', 40, this.engF); this.engO2 = this._osc('square', 20, this._gain(0.45, this.engF));
    this._noiseSrc(this.brown).connect(this._gain(0.9, this._filter('bandpass', 170, 0.8, this.engF)));
    this.engRatG = this._gain(0, this.gEngine); this._noiseSrc(this.white).connect(this._filter('bandpass', 2300, 1.2, this.engRatG));
    this._eng = { on: false, rpm: 0, gear: 0, offT: 0 };
    // —— 无轨电车：整流/辅助逆变器 100 Hz 嗡声、集电靴擦线的“沙沙”声 ——
    this.humG = this._gain(0, this.gEngine); this._osc('sawtooth', 100, this._filter('lowpass', 420, 1.5, this.humG));
    this.wireG = this._gain(0, this.gAmbient); this._noiseSrc(this.white).connect(this._filter('bandpass', 3400, 2.2, this.wireG));
    // —— 双音电喇叭 420/500Hz 方波 + 失真 ——
    this.hornG = this._gain(0, this.gMaster);
    const ws = c.createWaveShaper(); ws.curve = this._distCurve(30); this.hornBp = this._filter('bandpass', 900, 0.8, this.hornG); ws.connect(this.hornBp);
    const hp = this._gain(0.4, ws);
    this.hornO = [420, 500, 630].map((f, i) => { const g = this._gain(i < 2 ? 1 : 0, hp); return { o: this._osc('square', f, g), g }; });   // 第三个音只有三音喇叭的车才开
    // —— 氢燃料电池：空压机啸叫（两个靠得很近的高音）+ 散热风扇 ——
    this.fcG = this._gain(0, this.gEngine);
    this.fcO1 = this._osc('sine', 1500, this.fcG); this.fcO2 = this._osc('triangle', 2260, this._gain(0.28, this.fcG));
    this.fanG = this._gain(0, this.gAmbient); this._noiseSrc(this.white).connect(this._filter('bandpass', 720, 0.6, this.fanG));
    this._fc = { spool: 0, purgeT: 18 };
    const selected = this._soundKey; this._soundKey = 'ev';
    this._kit = null; this._setKit(BUS_SOUND.ev);
    if(selected !== 'ev')this._selectSound(selected);
    this._applyVol();
  }

  /** 切换到某种车的设备声（喇叭音高、空压机、空调嗡声）。每帧 update 里按 s.drive 自动调用 */
  _setKit(kit) {
    if (!kit || kit === this._kit || !this.ctx) return;
    this._kit = kit; const t = this.ctx.currentTime;
    this.hornO.forEach((h, i) => {
      const f = kit.horn.f[i];
      h.o.type = kit.horn.type; h.g.gain.setTargetAtTime(f ? 1 : 0, t, 0.01);
      if (f) h.o.frequency.setTargetAtTime(f, t, 0.01);
    });
    this.hornBp.frequency.setTargetAtTime(kit.horn.bp, t, 0.01);
    this.cmpO.frequency.setTargetAtTime(kit.cmp.f, t, 0.05);
    this.hvacO.frequency.setTargetAtTime(kit.hvac, t, 0.05);
  }

  // Set before the first door/horn input, not after the first audio frame.
  selectVehicleSound(type, progress = 0) {
    const key = type?.soundProfile || type?.drive || 'ev';
    if(this._v3Voice && (type?.soundProfile || type?.key!==this._v3Voice.key)) this._releaseV3();
    this._selectSound(key);
    if (key === COMPACT_SOUND_KEY && this.ctx) {
      this._v4Attempts=0;this._v4RetryAt=0;this._ensureCompactAudio(); this._compactDoor.reset(progress,this.ctx.currentTime);
      this._v4Progress=progress;this._v4Door?.reset(progress,this.ctx.currentTime);
      this.ensureCompactV4Bank();
    }
  }
  compactV4Status(){
    if(this._v4Imported)return '本地自备音色 · 已导入';
    if(this._v5Ready)return 'V5程序合成 · 已准备';
    if(this._v5Failed)return 'V5初始化失败 · 即时合成备用';
    return 'V5程序合成';
  }
  ensureCompactV4Bank(){
    const ctx=this.ctx;
    if(!ctx)return Promise.resolve(null);
    // Immediate safe synthesis while the complete V5 bank is asynchronously generated.
    if(!this._v4Bank){this._v4Bank=V4_SYNTH_PROFILE;prepareV4(ctx).catch(()=>false);}
    if(this._v4Imported||isCompactV5Bank(this._v4Bank)||this._v5Ready||this._v5Failed)return Promise.resolve(this._v4Bank);
    if(!this._v4BankPromise){
      const epoch=this._v4Epoch||0;
      this._v4BankPromise=loadCompactV5Bank(ctx).then(bank=>{
        if(this.ctx===ctx&&(this._v4Epoch||0)===epoch){
          this._replaceCompactBank(bank);this._v5Ready=true;
        }
        return bank;
      }).catch(error=>{
        if(this.ctx===ctx&&(this._v4Epoch||0)===epoch)this._v5Failed=true;
        console.warn('V5合成音色暂不可用，继续使用即时合成',error);
        return this._v4Bank;
      });
    }
    return this._v4BankPromise;
  }
  _replaceCompactBank(bank){
    const t=this.ctx.currentTime,p=this._v4Progress??this._compactDoor?.progress;
    this._releaseV4Voice(t);this.street?.resetV4Bank?.(t);
    this._v4Bank=bank;this._v4BuildFailed=false;this._v4RetryAt=0;this._v4Attempts=0;
    this._v4Progress=p;this._compactDoor?.reset(p,t);
    // Avoid a held synthetic horn remaining audible after switching banks.
    if(this._soundKey===COMPACT_SOUND_KEY)this.hornG?.gain.setTargetAtTime(0,t,.03);
  }
  async installCompactV4Bank(files){
    if(!this.ctx)throw Error('声音系统未启动');
    const ctx=this.ctx,bank=await loadCompactV4Bank(ctx,null,files);
    if(this.ctx!==ctx)throw Error('声音系统已重启，请再试');
    this._v4Epoch=(this._v4Epoch||0)+1;this._replaceCompactBank(bank);
    this._v4Imported=true;
    return true;
  }
  _activateV4(progress){
    if(!this._v4Bank||!this.ctx||this.ctx.currentTime<(this._v4RetryAt||0)||(this._v4Attempts||0)>=3)return null;
    if(!this._v4Voice){
      const c=this.ctx;
      try{this._v4Voice=new CompactV4Voice(c,this._v4Bank,null,Math.floor(Math.random()*4294967295)||1,{engine:this.bed,ambient:this.bed,fx:this.gFx})}
      catch(e){this._v4BuildFailed=true;this._v4Attempts=(this._v4Attempts||0)+1;this._v4RetryAt=c.currentTime+1;console.warn('V4声场初始化失败，先使用原声音效',e);return null}
      this._v4BuildFailed=false;this._v4Attempts=0;this._v4RetryAt=0;
      this._v4Door=this._v4Voice.synthetic?null:new V4DoorProgress(c,this._v4Bank,this._v4Voice.channels.door);
      this._v4Door?.reset(this._v4Progress??progress,c.currentTime);
      this._v4Blink=null;this._v4BlinkSignal=null;this._v4Tick=0;
    }
    return this._v4Voice;
  }
  _releaseV4Voice(t){
    if(this._v4Door){this._v4Door.reset(null,t);this._v4Door=null;}
    if(this._v4Voice){this._v4Voice.stop();this._v4Voice=null;}
    this._v4LastAir=null;this._v4MixState=null;this._v4Blink=null;this._v4Progress=null;
  }
  _setV4Mix(state,t){
    if(!state||!this._v4Voice?.category)return;
    const {inside,bus,ready}=state,c=this._v4Voice.category;
    const vol=k=>this.enabled[k]?this.vol[k]:0;
    c.engine.gain.setTargetAtTime(bus&&ready?3.15*vol('engine')*(inside?1:.86):0,t,.075);
    c.ambient.gain.setTargetAtTime(bus?3.15*vol('ambient')*(inside?1:.48):0,t,.12);
    c.fx.gain.setTargetAtTime(inside?3.15:2.2,t,.08);
  }
  _updateV4(s,v,t,inside){
    const voice=this._v4Voice,kmh=v*3.6,raw=clamp(s.motorLoad||0,-1,1);
    // Preserve V4's pedal law. When actual traction is unavailable, a raw
    // pressed accelerator must not create a false loaded motor sound.
    const explicitBrake=clamp(s.brakeEffort||0,0,1);
    const effort=s.ready===false?0:explicitBrake>.025?-explicitBrake:
      raw<0?-Math.min(.75,Math.max(-raw,Number(s.regen)||0)*.75):
      raw>.025?clamp(Math.max(raw,s.tractionEffort||0),0,1):0;
    voice.environment({surface:s.rough?.77:s.raining?.58:.43,wind:clamp(.46+(s.wind||0)*.25,0,1),fan:.5});
    const on=s.indicator===true||['left','right','hazard'].includes(s.indicator),synced=typeof s.indicatorBlink==='boolean';
    voice.update(kmh,effort,on&&!synced,t);
    if(synced&&!voice.synthetic){
      if(!on){this._v4Blink=null;this._v4BlinkSignal=null}
      else {
        const fresh=this._v4BlinkSignal!==s.indicator,lit=s.indicatorBlink;
        if(fresh){this._v4Tick=0;this._v4BlinkSignal=s.indicator;this._v4Blink=lit;if(lit)voice.play('tick0',.18,t,'signal')}
        else if(lit!==this._v4Blink){this._v4Blink=lit;const j=++this._v4Tick%6;voice.play('tick'+j,j%2?.158:.18,t,'signal')}
      }
    }
    if(voice.synthetic){
      // The original sampled air event has no public sound source.
      // Retain V4's load/jerk gate; use a short, independently generated
      // mechanical brake transient instead of a pneumatic recording.
      if(voice.lastAir!==this._v4LastAir){
        if(Number.isFinite(voice.lastAir))this._burst(t+.06,.11,.045,'lowpass',390,.8,this.gAmbient);
        this._v4LastAir=voice.lastAir;
      }
    }else this._v4Door.update(s.doorProgress,t,s.doorDt,1);
    const state=this._v4MixState||={};state.inside=inside;state.bus=!!s.bus;state.ready=s.ready!==false;
    this._setV4Mix(state,t);this._v4Effort=effort;
  }

  _ensureCompactAudio() {
    if (!this._compactWarning) this._compactWarning = new CompactWarning(this,this.gEngine);
    if (!this._compactDoor) this._compactDoor = new CompactDoorVoice(this,this.gFx);
    this._compactParams ||= {};
  }
  _selectSound(key) {
    if (key === this._soundKey && this._kit) return;
    const compact = key === COMPACT_SOUND_KEY, wasCompact = this._soundKey === COMPACT_SOUND_KEY;
    this._soundKey = key;
    if (!this.ctx) return;
    this._setKit(BUS_SOUND[key] || BUS_SOUND.ev);
    const t = this.ctx.currentTime;
    if (compact || wasCompact) {
      // Restore the original oscillator/filter settings on leaving the short bus.
      this.woo.type = compact ? 'triangle' : 'sawtooth';
      this.wooF.Q.setTargetAtTime(compact ? .8 : 6,t,.04);
      this.pwm.type = compact ? 'sine' : 'square';
      this.pwmF.Q.setTargetAtTime(compact ? 2 : 8,t,.04);
      this.hissG.gain.setTargetAtTime(0,t,.03);
      this._brakeArmed = false; this._lastDoorsMoving = false;
      if (compact) {
        this._ensureCompactAudio(); this._compactDoor.reset(null,t);
        this.ensureCompactV4Bank();
        this._cmpOn = 0; this.cmpG.gain.setTargetAtTime(0,t,.06);
      } else {
        this._compactWarning?.reset(t); this._compactDoor?.reset(null,t);this._releaseV4Voice(t);
      }
    }
  }

  _dropBuf() {
    const c = this.ctx, n = c.sampleRate * 2, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let k = 0; k < 160; k++) { const p = Math.floor(Math.random() * (n - 400)), a = Math.random();
      for (let i = 0; i < 300; i++) d[p + i] += (Math.random() * 2 - 1) * a * Math.exp(-i / 40); }
    return b;
  }
  _distCurve(k) { const n = 1024, cv = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; cv[i] = (1 + k) * x / (1 + k * Math.abs(x)); } return cv; }

  setNarration(active) {
    this._narrating = !!active;
    // 报站与车外扬声器可以同时说话，重叠时只压低警示 3 dB，不中断、不重播。
    const v = this.enabled.ambient ? this.vol.ambient : 0;
    this.warningG?.gain.setTargetAtTime(v * (active ? .70 : 1), this.ctx.currentTime, active ? .04 : .18);
    this._duck();
  }
  _duck() {
    if (!this.bed || !this._ok()) return;
    const target = this._narrating ? .54 : this._busSafetyAudio ? .72 : 1;
    this.bed.gain.setTargetAtTime(target, this.ctx.currentTime, target < 1 ? .045 : .28);
  }

  updateScene(dt, scene) {
    if (this.paused || this.ctx?.state !== 'running') return;
    (this.street ||= new StreetSound(this)).update(dt, scene);
    if(scene.trams || this.tramWayside) (this.tramWayside ||= new TramWayside(this)).update(dt,scene);
  }
  clearScene() {
    this._releaseV3();
    this.street?.reset();
    this.tramWayside?.reset();
    this._brakeArmed = false;
    this._bump = this._sway = 0;
    if (this._soundKey === COMPACT_SOUND_KEY) this._selectSound('ev');
  }

  _releaseV3(){
    if(this._v3Voice){this._v3Voice.stop();this._v3Voice=null;}
    this._v3ReleaseSeen=0;this._v3Failure=null;
  }
  _updateV3(s,t){
    const key=busV3Key(s),unit=s.vehicleUnit??'player';
    if(!key){if(this._v3Voice)this._releaseV3();return null;}
    if(this._v3Voice&&(this._v3Voice.key!==key||this._v3Voice.unit!==unit))this._releaseV3();
    if(!this._v3Voice){
      if(this._v3Failure===key)return null;
      try{
        this._v3Voice=new BusV3Voice(this.ctx,key,unit,{engine:this.gEngine,ambient:this.gAmbient,white:this.white});
        // The new voice replaces the old motor and rolling bed, never doubles it.
        // All three legacy traction stems go quiet before the new one ramps up.
        for(const n of [this.motorBus,this.wooG,this.pwmG,this.windG,this.tireG,this.bodyG,this.roughG,this.hvacG])n.gain.setTargetAtTime(0,t,.018);
        this._brakeArmed=false;
      }catch(error){this._v3Failure=key;console.warn('公交V3音色暂不可用，保留原音色',error);return null;}
    }
    this._v3Voice.update(s,t);return this._v3Voice;
  }

  /** 每帧调用：只调参数；V3首次选择时建立一次有界图谱。 */
  update(s = {}) {
    if (!this.ctx || this.ctx.state !== 'running') { this._lastS = s; return; }
    const t = this.ctx.currentTime, T = 0.05;
    const v = Math.abs(s.speed || 0), load = clamp(s.motorLoad || 0, -1, 1);
    const rpm = s.motorRpm != null ? Math.abs(s.motorRpm) : v * 230;
    const regen = !!s.regen || load < -0.05, aload = Math.abs(load);
    const inside = s.inside !== false;
    // 车型声学独立于动力驱动；步行、退出等没有车型输入时撤下短车声。
    const key = s.soundProfile || s.drive;
    if (key) this._selectSound(key);
    else if (this._soundKey === COMPACT_SOUND_KEY && !s.bus) this._selectSound('ev');
    const compact = key === COMPACT_SOUND_KEY;
    const v3=compact?(this._v3Voice&&this._releaseV3(),null):this._updateV3(s,t);
    const v4=compact?this._activateV4(s.doorProgress):null;
    if(compact)this._v4Progress=s.doorProgress;
    if (inside !== this._inside) { this._inside = inside; }
    const doorOpen = compact ? clamp(s.doorProgress || 0,0,1) : 0;
    this.view.frequency.setTargetAtTime(inside ? (compact ? 1950 + 2100*doorOpen : v3 ? v3.p.balance[4] : 2200) : 9000, t, 0.1);
    // 电机啸叫：基频随转速，回收时略降调并偏“粗”
    const D = DRIVE_SOUND[s.drive] || DRIVE_SOUND.ev;
    const kit = this._kit || BUS_SOUND.ev;
    const accel = load > 0 ? load : 0;
    if (compact) {
      this._ensureCompactAudio();this._hiGear=false;
      const p = compactDriveParams(s,this._compactParams);
      this.motorBus.gain.setTargetAtTime(v4?0:p.level,t,T);
      this.harm.forEach((h,i)=>{
        h.o.frequency.setTargetAtTime(p.base*h.m,t,T);
        h.g.gain.setTargetAtTime(COMPACT_HARM[i]+(COMPACT_RECUP_HARM[i]-COMPACT_HARM[i])*p.regen,t,T);
      });
      this.woo.frequency.setTargetAtTime(p.wooHz,t,T);
      this.wooF.frequency.setTargetAtTime(p.wooCut,t,T);
      this.wooG.gain.setTargetAtTime(v4?0:p.wooLevel,t,.075);
      this.pwm.frequency.setTargetAtTime(p.carrier,t,T);
      this.pwmF.frequency.setTargetAtTime(p.carrier,t,T);
      this.pwmG.gain.setTargetAtTime(v4?0:p.carrierLevel,t,T);
      this._compactWarning.update(p,t,v4&&!v4.synthetic&&inside?.18:1);
      if(v4){
        if(v4.synthetic)this._compactDoor.update(s.doorProgress,t,s.doorDt,inside);
        else this._compactDoor.reset(s.doorProgress,t);
        this._updateV4(s,v,t,inside)
      }else this._compactDoor.update(s.doorProgress,t,s.doorDt,inside);
    } else if(!v3) {
      // 两挡变速箱（机场大巴）：超过换挡车速后电机转速掉到 0.62 倍；升降挡错开 4 km/h 避免来回跳
      if (D.shift) { const k = v * 3.6; if (!this._hiGear && k > D.shift) this._hiGear = true; else if (this._hiGear && k < D.shift - 4) this._hiGear = false; } else this._hiGear = false;
      const f0 = (60 + rpm * 0.18 * (regen ? 0.94 : 1)) * D.pk * (this._hiGear ? 0.62 : 1);
      // 松电门时留下轮胎与传动声，不让固定载波盖过滑行；再生制动音色偏细。
      const spin = clamp(rpm / 250, 0, 1);
      const lvl = spin * (.008 + .125 * Math.sqrt(aload) + clamp(rpm / 12000, 0, 1) * .018)
        * (inside ? 1 : .74) * D.lvl * (regen ? .83 : 1);
      this.motorBus.gain.setTargetAtTime(lvl, t, T);
      this.harm.forEach((h, i) => {
        h.o.frequency.setTargetAtTime(f0 * h.m, t, T);
        const a = D.harm[i] ?? h.a;
        h.g.gain.setTargetAtTime(h.m >= 3 ? a * (regen ? 2.2 : 1) : a, t, T); // 回收：高次谐波增强
      });
      // “呜”声：加速时明显
      this.woo.frequency.setTargetAtTime(f0 * 0.5, t, T);
      this.wooF.frequency.setTargetAtTime(300 + f0 * 2 + accel * 800, t, T);
      this.wooG.gain.setTargetAtTime(accel * 0.05 * clamp(rpm / 600, 0, 1) * D.woo, t, 0.1);
      // PWM 载波：低速时载波音调明显（异步调制 2~4kHz 阶梯变化），高速衰减
      const carrier = Math.min(D.pwmMax, D.pwmBase + Math.floor(rpm / 300) * D.pwmStep);
      this.pwm.frequency.setTargetAtTime(carrier, t, T);
      this.pwmF.frequency.setTargetAtTime(carrier, t, T);
      const pwmLvl = spin * (.001 + aload * .015) * clamp(1.3 - rpm / 4000, .15, 1);
      this.pwmG.gain.setTargetAtTime(pwmLvl * (regen ? 1.5 : 1) * D.pwm, t, T);
    }
    // 柴油机（混动）：低速纯电，车速上来或大油门时发动机启动并入；按挡位换算转速，带换挡的转速落差；停稳几秒后熄火
    {
      const E = this._eng, kmh = v * 3.6, dtE = Math.min(0.1, Math.max(0, t - (this._engT || t))); this._engT = t;
      if (D.engine && s.ready!==false) {
        const want = kmh > 17 || (load > 0.55 && kmh > 7) || (E.on && kmh > 6);
        if (want) { E.offT = 0; if (!E.on) { E.on = true; E.rpm = 350; E.gear = 0; this._beep(190, t, 0.32, 0.05, 'sawtooth', this.gEngine); this._burst(t, 0.4, 0.07, 'bandpass', 900, 1.5, this.gEngine); } }
        else if (E.on) { E.offT += dtE; if (E.offT > 2.5) E.on = false; }
        if (E.on) {
          while (E.gear < ENG_GEAR.length - 1 && kmh * ENG_GEAR[E.gear] > (load > 0.5 ? 2150 : 1800)) E.gear++;
          while (E.gear > 0 && kmh * ENG_GEAR[E.gear] < 1000) E.gear--;
          const tgt = clamp(Math.max(720, kmh * ENG_GEAR[E.gear]) + accel * 120, 720, 2350);
          E.rpm += (tgt - E.rpm) * Math.min(1, dtE * 5);
        } else E.rpm += (0 - E.rpm) * Math.min(1, dtE * 3);
      } else { E.on = false; E.rpm = 0; }
      const fr = Math.max(8, E.rpm / 60 * 3);                                  // 六缸四冲程点火频率
      this.engO1.frequency.setTargetAtTime(fr, t, 0.04); this.engO2.frequency.setTargetAtTime(fr / 2, t, 0.04);
      this.engF.frequency.setTargetAtTime(210 + E.rpm * 0.22 + accel * 320, t, 0.08);
      const eg = E.rpm > 300 ? (0.05 + accel * 0.1 + (E.rpm / 2400) * 0.03) * (inside ? 1 : 1.25) : 0;
      this.engG.gain.setTargetAtTime(eg, t, 0.08);
      this.engRatG.gain.setTargetAtTime(E.rpm > 300 ? 0.008 + accel * 0.02 : 0, t, 0.08);
    }
    // 氢燃料电池：空压机转速跟着功率需求走，但升降都慢半拍；车停着也在低速转。排氢阀每隔 20–40 s “嗤”一声
    {
      const F = this._fc, dtF = Math.min(0.1, Math.max(0, t - (this._fcT || t))); this._fcT = t;
      if (D.fc && s.ready!==false) {
        const tgt = 0.22 + accel * 0.78;
        F.spool += (tgt - F.spool) * Math.min(1, dtF * (tgt > F.spool ? 0.9 : 0.45));
        F.purgeT -= dtF;
        if (F.purgeT <= 0) { F.purgeT = 20 + Math.random() * 20; this._burst(t, 0.4, inside ? 0.05 : 0.12, 'highpass', 5200, 0.8, this.gAmbient); }
      } else F.spool += (0 - F.spool) * Math.min(1, dtF * 2);
      const ff = 1400 + F.spool * 3600;
      this.fcO1.frequency.setTargetAtTime(ff, t, 0.06); this.fcO2.frequency.setTargetAtTime(ff * 1.507, t, 0.06);
      this.fcG.gain.setTargetAtTime(D.fc && s.ready!==false ? (0.004 + F.spool * 0.02) * (inside ? 0.7 : 1) : 0, t, 0.1);
      this.fanG.gain.setTargetAtTime(D.fc && s.ready!==false ? (inside ? 0.012 : 0.05) * (0.5 + F.spool * 0.6) : 0, t, 0.3);
    }
    // 无轨电车
    this.humG.gain.setTargetAtTime(D.hum && s.ready!==false ? D.hum * (inside ? 1 : 0.7) * (0.6 + aload * 0.8) : 0, t, 0.2);
    this.wireG.gain.setTargetAtTime(D.wire && s.poles !== false ? clamp(v / 12, 0, 1) * (inside ? 0.018 : 0.045) : 0, t, 0.15);
    if(!v3)this.pwmNoiseG.gain.setTargetAtTime(compact ? .16 : regen ? 0.6 : 0.3, t, T);
    // 风噪（速度² + 外部风）
    const wind = (v * v) / 400 + (s.wind || 0) * 0.3;
    if(!v3)this.windG.gain.setTargetAtTime(v4?0:clamp(wind * 0.08, 0, 0.25) * (inside ? 0.5 : 1), t, 0.2);
    if(!v3)this.windF.frequency.setTargetAtTime(300 + v * 30, t, 0.2);
    // 胎噪、湿地扬水、车厢板件共振。驾驶模式下天气由 playRain 控制。
    const wet = s.raining ?? this._rainOn, rolling = clamp(v / 20, 0, 1);
    if(!v3)this.tireG.gain.setTargetAtTime(v4?0:rolling * (compact ? (wet ? .18 : .13) : (wet ? .21 : .15)), t, .1);
    this.sprayG.gain.setTargetAtTime(v4?0:wet ? rolling * (inside ? .057 : .11) : 0, t, .22);
    if(!v3)this.bodyG.gain.setTargetAtTime(v4?0:s.bus && inside ? rolling * (compact ? (.064 + .065 * aload + (s.rough ? .075 : 0)) : (.1 + .12 * aload + (s.rough ? .09 : 0))) : 0, t, .12);
    if(!v3)this.tireF.frequency.setTargetAtTime(150 + v * 25 + (wet ? 600 : 0), t, 0.2);
    if(!v3)this.roughG.gain.setTargetAtTime(v4?0:s.rough ? clamp(v / 8, 0, 1) * .21 : 0, t, 0.1);
    if(!v3)this.roughLfo.frequency.setTargetAtTime(4 + v * 1.2, t, 0.2);
    // 雨
    if (s.raining != null && !!s.raining !== this._rainOn) this.playRain(!!s.raining);
    if(!v4||v4.synthetic)this._updateIndicator(s, t, inside);
    // 空调风机：车内明显，车外几乎听不到
    const bus = s.bus === true;                          // 只有“人在公交车上”才有空调和气路声
    if(!v3)this.hvacG.gain.setTargetAtTime(v4||!bus ? 0 : compact ? (inside ? .069 : .012) : (inside ? 0.11 : 0.02), t, 0.4);
    // 气路：刹停时排气一声；开关门和制动耗气，气压低了空压机启动打气 6–9 s
    const dtA = Math.min(0.1, Math.max(0, t - (this._lastT || t))); this._lastT = t;
    // 跨帧回差：缓刹会逐帧穿过 0.6～0.08 m/s，而停稳后的微小蠕动不应反复放气。
    if (!bus || v3) this._brakeArmed = false;
    else if (v > .6) this._brakeArmed = true;
    else if (this._brakeArmed && v < .08) {
      this._brakeArmed = false;
      this.playBrakeHiss(); if (!compact) this._air -= .12;
    }
    const bump = Math.abs(s.bump || 0), sway = Math.abs(s.latAccel || 0);
    if (bus && inside && v > 1.2 && t >= (this._settleT || 0) &&
        ((bump > .54 && this._bump <= .54) || (sway > 1.65 && this._sway <= 1.65))) {
      this._settleT = t + .48;
      this._burst(t, .16, .26, 'lowpass', 360, 1, this.gAmbient);
      this._burst(t + .042, .13, .052, 'bandpass', 1340, 1.6, this.gAmbient);
    }
    this._bump = bump; this._sway = sway;
    if(v3&&v3.releases!==(this._v3ReleaseSeen||0)){this._v3ReleaseSeen=v3.releases;if(v3.releases)this._air-=.12;}
    if (!compact && bus) this._air -= dtA * (.004 + (s.doorsMoving && kit.door.air ? .12 : 0));
    if (this._cmpOn > 0) {
      this._cmpOn -= dtA; this._air = Math.min(1, this._air + dtA * 0.09);
      if (this._cmpOn <= 0 || this._air >= 1 || !bus) { this._cmpOn = 0; this.cmpG.gain.setTargetAtTime(0, t, 0.12); if (bus) this._burst(t + 0.15, 0.5, 0.16, 'highpass', 2600, 0.7, this.gAmbient); }
    } else if (!compact && this._air < 0.55 && bus) { this._cmpOn = 6 + Math.random() * 3; this.cmpG.gain.setTargetAtTime((inside ? 0.07 : 0.12) * kit.cmp.vol, t, 0.25); }
    // 门机运动：持续嘶声
    if (!compact && s.doorsMoving && !this._lastDoorsMoving) this.hissG.gain.setTargetAtTime(kit.door.air ? 0.12 : 0.03, t, 0.02);
    if (!s.doorsMoving && this._lastDoorsMoving) this.hissG.gain.setTargetAtTime(0, t, 0.15);
    this._lastDoorsMoving = !!s.doorsMoving;
  }

  _updateIndicator(s, now, inside) {
    const signal = s.indicator;
    if (signal !== true && signal !== 'left' && signal !== 'right' && signal !== 'hazard') {
      this._indOn = false;
      this._indLamp = null;
      return;
    }
    const bus = s.bus === true;
    const synced = bus && typeof s.indicatorBlink === 'boolean';
    const fresh = !this._indOn || this._indBus !== bus || this._indSignal !== signal || this._indSynced !== synced;
    this._indOn = true;
    this._indBus = bus;
    this._indSignal = signal;
    this._indSynced = synced;
    if (synced) {
      // Follow the actual dashboard visual, without duplicating its two edges.
      const lit = s.indicatorBlink;
      if (fresh ? lit : lit !== this._indLamp) this._busIndicatorTick(lit, s.soundProfile || s.drive, inside);
      this._indLamp = lit;
      return;
    }
    const interval = bus ? 0.38 : 0.52;
    if (fresh) { this._indT = now; this._indPhase = 0; }
    if (now < this._indT) return;
    const hi = this._indPhase++ % 2 === 0;
    if (bus) this._busIndicatorTick(hi, s.soundProfile || s.drive, inside);
    else this._tick(hi);
    this._indT = now + interval;
  }

  _busIndicatorTick(hi, drive, inside) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime, volume = inside ? 1 : 0.18;
    if (drive === COMPACT_SOUND_KEY) {
      this._beep(hi ? 825 : 620,t,hi ? .082 : .078,volume*(hi ? .081 : .064),'sine');
    } else if (INDICATOR_MODERN_BUS.has(drive)) {
      // A soft electronic "ding-dong"; lower, quieter off-beat.
      const f = hi ? 931 : 660;
      this._beep(f, t, hi ? 0.10 : 0.087, volume * (hi ? 0.14 : 0.103), 'sine');
      this._beep(f * 2, t, 0.043, volume * 0.019, 'sine');
    } else {
      // Lower, dry "di-di" from an older dashboard; no relay clack.
      this._beep(hi ? 748 : 712, t, 0.073, volume * (hi ? 0.105 : 0.092), 'triangle');
    }
  }

  // —— 一次性音效（事件触发才建少量短命节点，结束自动回收） ——
  _beep(f, start, dur, vol = 0.2, type = 'sine', dest = this.gFx) {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f; o.connect(g); g.connect(dest);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.start(start); o.stop(start + dur + 0.05);
  }
  _burst(start, dur, vol, ftype, freq, q = 1, dest = this.gFx, decay = true) {
    if (!this.ctx) return;
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.white; f.type = ftype; f.frequency.value = freq; f.Q.value = q;
    s.connect(f); f.connect(g); g.connect(dest);
    g.gain.setValueAtTime(vol, start);
    if (decay) g.gain.exponentialRampToValueAtTime(0.0001, start + dur); else g.gain.setTargetAtTime(0, start + dur * 0.7, dur * 0.1);
    s.start(start, Math.random()); s.stop(start + dur + 0.1);
  }
  _ok() { return this.ctx && this.ctx.state !== 'closed'; }
  _tick(hi) { if (!this._ok()) return; const t = this.ctx.currentTime;
    this._burst(t, 0.03, 0.25, 'bandpass', hi ? 2500 : 1800, 4); this._beep(hi ? 1400 : 1000, t, 0.03, 0.08, 'square'); }

  // 车外喇叭：独立于 TTS。可直接中断整段音效而不触碰报站或转向灯继电器。
  playBusSafetyWarning(kind, { inside = true, gain = 1, pan: position } = {}) {
    const clip = this.busSafetyClips?.[kind];
    if (!(clip?.duration > 0) || !this._ok() || this.paused || this.ctx.state !== 'running' ||
        !this.enabled.master || !this.enabled.ambient) return 0;
    this.stopBusSafetyWarning();
    const c = this.ctx, node = c.createGain(), source = c.createBufferSource();
    const pan = c.createStereoPanner?.();
    const band = c.createBiquadFilter?.();
    if (band) {
      band.type = 'lowpass'; band.frequency.value = kind === 'gap' || kind === 'overspeed' ? 3800 : inside ? 1850 : 3900; band.Q.value = .7;
      source.connect(band); band.connect(node);
    } else source.connect(node);
    node.gain.value = (kind === 'gap' || kind === 'overspeed' ? .73 : inside ? .58 : .88) * gain;
    if (pan) {
      pan.pan.value = position ?? (kind.startsWith('left') ? -0.34 : kind.startsWith('right') ? 0.34 : 0);
      node.connect(pan); pan.connect(this.warningG);
    } else node.connect(this.warningG);
    source.buffer = clip;
    this._busSafetyAudio = { node, pan, band, source };
    this._duck();
    source.start(c.currentTime);
    return clip.duration;
  }
  placeBusSafetyWarning(gain, pan) {
    const a = this._busSafetyAudio;
    if (!a) return;
    const now = this.ctx.currentTime;
    a.node.gain.setTargetAtTime(.88 * gain, now, .09);
    a.pan?.pan.setTargetAtTime(pan, now, .09);
  }
  stopBusSafetyWarning() {
    const a = this._busSafetyAudio;
    if (!a) return;
    this._busSafetyAudio = null;
    this._duck();
    if (a.source) {
      try { a.source.stop(); } catch {}
      a.source.disconnect();
    }
    a.band?.disconnect(); a.node.disconnect(); a.pan?.disconnect();
  }

  playIndicatorTick() { this._tick(true); }
  /** 倒车雷达：level 0..1，越近越高 */
  playRadar(level = 0.5) {
    if (!this._ok()) return; const t = this.ctx.currentTime;
    const f = level > 0.72 ? 1750 : level > 0.4 ? 1250 : 900;
    this._beep(f, t, 0.06, 0.16, 'square');
  }
  /** 关门/开门提示音：按当前车型的音序响 */
  _doorBeeps(t0) {
    const B = (this._kit || BUS_SOUND.ev).beep; let end = t0;
    B.f.forEach((f, i) => { if (f) { this._beep(f, t0 + i * B.gap, B.dur, B.vol, B.type); end = t0 + i * B.gap + B.dur; } });
    return end;
  }
  /** 门机行程：气动门是一声“嘶——”，电动门是电机“嗡——”加很轻的气声 */
  _doorTravel(t0, vol) {
    const D = (this._kit || BUS_SOUND.ev).door;
    this._burst(t0, .06, .12, 'bandpass', 1180, 1.4); // 解锁
    if (D.air) {
      this._burst(t0 + .018, D.dur, vol * .66, 'bandpass', D.air, 1, this.gFx, false);
      this._burst(t0 + .02, .26, vol * .72, 'bandpass', D.air * .52, .9);
    }
    else { this._beep(310, t0, D.dur, 0.05, 'sawtooth'); this._beep(465, t0, D.dur, 0.025, 'triangle'); this._burst(t0, D.dur, vol * 0.25, 'bandpass', 1500, 2, this.gFx, false); }
    this._burst(t0 + D.dur, .08, .09, 'bandpass', 1040, 1.6); // 门锁回扣
    return t0 + D.dur;
  }
  playDoorOpen() {
    if (!this._ok() || this._soundKey === COMPACT_SOUND_KEY) return; const t = this.ctx.currentTime;
    const end = this._doorTravel(t, 0.25);
    this._burst(end - 0.15, 0.12, 0.3, 'lowpass', 400, 1);                // 到位“咚”
    this._doorBeeps(t + 0.05);
  }
  // 只在铛铛车最后一扇门关闭时敲两下。非谐波分音模拟铜铃，短音走设备声，不占用报站队列。
  _heritageBell(t) {
    for (const [delay, force] of [[0,.86],[.32,1]]) {
      this._burst(t + delay,.027,.057 * force,'bandpass',2200,1.4);
      for (const [hz,volume,duration] of [[703,.115,1.16],[711,.039,.75],[1115,.06,.71],[1857,.038,.46],[2781,.023,.28]]) {
        this._beep(hz,t + delay,duration,volume * force,'sine');
      }
    }
  }
  playDoorClose(lastDoor = true) {
    if (!this._ok() || this._soundKey === COMPACT_SOUND_KEY) return; const t = this.ctx.currentTime;
    const retro = this._kit === BUS_SOUND.evR;
    if (retro && lastDoor) this._heritageBell(t);
    const t1 = retro ? t + (lastDoor ? .4 : 0) : Math.min(t + 0.6, this._doorBeeps(t));                     // 先响提示音，再动门
    const end = this._doorTravel(t1, 0.22);
    this._burst(end - 0.05, 0.15, 0.4, 'lowpass', 300, 1);
  }
  playBrakeHiss() {
    if (!this._ok()) return; const t = this.ctx.currentTime, H = (this._kit || BUS_SOUND.ev).hiss;
    if (this._soundKey === COMPACT_SOUND_KEY) {
      if(this._v4Voice)return;
      this._burst(t,.11,.045,'lowpass',390,.8,this.gAmbient); return;
    }
    for (let i = 0; i < H.n; i++) {
      const start = t + i * .28, k = H.vol * (i ? .75 : 1);
      this._burst(start, .08, k * .7, 'lowpass', 470, 1);
      this._burst(start + .016, H.dur, k * .7, 'highpass', H.f, .7);
      this._burst(start + .046, H.dur * 1.3, k * .45, 'bandpass', H.f * .49, .9);
    }
  }
  /** 菜单音效：hover 很轻的一声，tick 选项切换，ok 确认 */
  playUi(kind = 'tick') {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (kind === 'hover') { if (t - (this._uiT || 0) < 0.06) return; this._uiT = t; this._beep(1900, t, 0.03, 0.025, 'sine'); }
    else if (kind === 'ok') { this._beep(660, t, 0.09, 0.09, 'triangle'); this._beep(990, t + 0.07, 0.14, 0.09, 'triangle'); }
    else this._beep(1250, t, 0.045, 0.06, 'triangle');
  }
  playBell(heritage = false) { if (!this._ok()) return; const t = this.ctx.currentTime;
    if (heritage) {
      // 乘客请求是较亮的一记长铃，区别于关门时短促的两声，不占用报站语音通道。
      this._burst(t,.021,.064,'bandpass',3100,1.5);
      for (const [hz,vol,decay] of [[914,.16,1.35],[921,.056,1.02],[1486,.052,.87],[2392,.037,.53],[3455,.014,.27]])
        this._beep(hz,t,decay,vol,'sine');
      return;
    }
    this._beep(988, t, 0.6, 0.25, 'triangle'); this._beep(784, t + 0.35, 0.9, 0.25, 'triangle'); } // 叮咚
  liftSound(event, up = true) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    if (event === 'select') {
      this._beep(1150, now, 0.12, 0.055);
      return;
    }
    if (event === 'ding') {
      const tones = up ? [784, 1046.5] : [1046.5, 784];
      tones.forEach((hz, index) => {
        const start = now + 0.21 * index;
        this._beep(hz, start, 1.38, 0.125);
        this._beep(hz * 2.01, start, 0.56, 0.019);
        this._beep(hz * 3.88, start, 0.27, 0.009);
      });
      return;
    }
    const n = event === 'open' || event === 'arrive' || event === 'reopen';
    this._burst(now, 0.07, 0.065, 'bandpass', 520, 1);
    this._burst(now + 0.056, 0.78, 0.053, 'bandpass', n ? 830 : 640, 0.65, this.gFx, false);
    this._beep(n ? 227 : 183, now + 0.054, 0.74, 0.018);
    this._burst(now + 0.797, 0.12, 0.082, 'lowpass', 420);
    this._beep(114, now + 0.805, 0.115, 0.047);
  }
  liftMotor(active) {
    if (!this._ok()) return;
    const ctx = this.ctx,
      time = ctx.currentTime;
    if (!active) {
      const o = this._lift;
      if (o) {
        o.g.gain.setTargetAtTime(1e-5, time, 0.04);
        for (const a of o.osc) a.stop(time + 0.22);
        this._lift = null;
      }
      return;
    }
    if (!this._lift) {
      const o = this._gain(0, this.gFx),
        a = [1, 1.99].map((r, l) => {
          const c = ctx.createOscillator(),
            h = this._gain(l ? 0.18 : 1, o);
          c.type = 'sine';
          c.connect(h);
          c.start();
          return c;
        });
      this._lift = {
        g: o,
        osc: a,
      };
    }
    const n = this._lift;
    n.g.gain.setTargetAtTime(Math.min(0.048, 0.004 * active), time, 0.09);
    n.osc[0].frequency.setTargetAtTime(56 + active * 2.55, time, 0.09);
    n.osc[1].frequency.setTargetAtTime(113 + active * 5.1, time, 0.09);
  }

  playChime() { if (!this._ok()) return; const t = this.ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => { this._beep(f, t + i * 0.18, 0.7, 0.18, 'sine', this.gVoice); this._beep(f * 2, t + i * 0.18, 0.3, 0.04, 'sine', this.gVoice); }); }
  playCardBeep() { if (!this._ok()) return; this._beep(2700, this.ctx.currentTime, 0.12, 0.15, 'square'); }
  playSwipe() { this.playCardBeep(); }
  playCollision(strength = 1) {
    if (!this._ok()) return; const t = this.ctx.currentTime, k = clamp(strength, 0.05, 1);
    this._burst(t, 0.25 + k * 0.4, 0.6 * k, 'lowpass', 500 + k * 1500, 1, this.gMaster);
    this._burst(t, 0.15 + k * 0.3, 0.3 * k, 'bandpass', 2500, 2, this.gMaster);
    this._beep(60 + 40 * Math.random(), t, 0.3, 0.5 * k, 'sine', this.gMaster);
  }
  playHorn(on) {
    const was=this._hornOn;this._hornOn = !!on; if (!this._ok()) return; const t = this.ctx.currentTime;
    if(this._soundKey===COMPACT_SOUND_KEY&&this._v4Voice&&!this._v4Voice.synthetic){
      this.hornG.gain.setTargetAtTime(0,t,.025);if(on&&!was)this._v4Voice.event('horn',t,.32);return;
    }
    this.hornG.gain.setTargetAtTime(on ? (this._kit || BUS_SOUND.ev).horn.vol : 0, t, on ? 0.01 : 0.03);
  }
  /** AI 车辆鸣笛（距离衰减 + 粗略左右声像） */
  hornAt(x, z, listenerPos, sound = null, typeKey = null) {
    if (!this._ok()) return;
    const lp = listenerPos || { x: 0, z: 0 }, dx = x - lp.x, dz = z - (lp.z != null ? lp.z : 0), d = Math.hypot(dx, dz);
    const att = 1 / (1 + (d / 15) ** 2); if (att < 0.01) return;
    const c = this.ctx, t = c.currentTime, g = c.createGain();
    const dur = sound?.duration ?? (0.35 + Math.random() * 0.3);
    const bp = this._filter('lowpass', 1100 + 1450 * att, .6, this.gAmbient);
    if (c.createStereoPanner) {
      const p = c.createStereoPanner(), h = this.street?.heading ?? lp.h ?? Math.PI;
      p.pan.value = clamp((-dx * Math.cos(h) + dz * Math.sin(h)) / (d + 1), -1, 1) * .75;
      g.connect(p); p.connect(bp);
    } else g.connect(bp);
    if(typeKey==='city_electric_6m'&&this._v4Bank?.horn){
      const src=c.createBufferSource();src.buffer=this._v4Bank.horn;
      g.gain.value=.55*att;src.connect(g);src.onended=()=>{src.disconnect();g.disconnect();bp.disconnect()};src.start(t);return;
    }
    const pitch = sound?.pitch ?? (0.85 + Math.random() * 0.4);
    const pulse = sound?.double ? dur / 2 : dur;
    const end = t + dur + (sound?.double ? .105 : 0);
    const H=typeKey==='city_electric_6m'?COMPACT_SOUND_KIT.horn:null;
    (H?H.f:[440,554]).forEach((f) => { const o = c.createOscillator(); o.type = H?H.type:'square'; o.frequency.value = f*pitch; o.connect(g); o.start(t); o.stop(end + 0.06); });
    for (let i = 0; i < (sound?.double ? 2 : 1); i++) {
      const on = t + i * (pulse + .105);
      g.gain.setValueAtTime(0, on); g.gain.linearRampToValueAtTime((H?.vol ? .095 : .12) * att, on + 0.02);
      g.gain.setTargetAtTime(0, on + pulse, 0.016);
    }
  }
  playRain(on) {
    this._rainOn = !!on; if (!this._ok()) return; const t = this.ctx.currentTime;
    this.rainG.gain.setTargetAtTime(on ? 0.12 : 0, t, 1.0);
    this.rainDropG.gain.setTargetAtTime(on ? (this._inside ? 1.2 : 0.6) : 0, t, 1.0); // 车内：雨点打车顶更明显
  }
}

// ===================== 地铁（游览模式乘坐地铁：站台广播提示音、车门、闸机、列车环境声）=====================
// 只追加方法，不改原有逻辑；节点在第一次调用时按需创建。
Object.assign(BusAudio.prototype, {
  /** 报站前“叮咚”（两音，较公交更柔和） */
  playMetroChime() {
    if (!this._ok()) return; const t = this.ctx.currentTime;
    this._beep(1318, t, 0.9, 0.16, 'sine', this.gVoice); this._beep(1046, t + 0.42, 1.2, 0.16, 'sine', this.gVoice);
    this._beep(2636, t, 0.25, 0.02, 'sine', this.gVoice);
  },
  /** 开门提示（三声上行短音） */
  stopMetroDoorTone() {
    if (this._doorCue && this._ok()) {
      this._doorCue.gain.setTargetAtTime(0, this.ctx.currentTime, 0.008);
    }
    this._doorCue = null;
  },
  _newDoorCue() {
    this.stopMetroDoorTone();
    this._doorCue = this._gain(1, this.gFx);
  },
  playMetroDoorOpen() {
    if (!this._ok()) return;
    const i = this.ctx.currentTime;
    this._newDoorCue();
    for (let t = 0; t < 9; t++) this._metroPulse(i + 0.2 * t, 0.75);
  },
  _metroPulse(i, t) {
    const e = this.ctx;
    this._doorWave ||
      (this._doorWave = e.createPeriodicWave(
        new Float32Array(6),
        new Float32Array([0, 1, 0, 0.3, 0, 0.16])
      ));
    const s = e.createOscillator(),
      n = e.createGain();
    s.setPeriodicWave(this._doorWave);
    s.frequency.value = 512;
    s.connect(n);
    n.connect(this._doorCue);
    n.gain.setValueAtTime(0, i);
    n.gain.linearRampToValueAtTime(0.075 * t, i + 0.012);
    n.gain.setTargetAtTime(0.028 * t, i + 0.07, 0.026);
    n.gain.setTargetAtTime(0, i + 0.144, 0.018);
    s.start(i);
    s.stop(i + 0.208);
  },
  playMetroDoorWarn() {
    if (!this._ok()) return;
    const i = this.ctx.currentTime;
    this._newDoorCue();
    for (let t = 0; t < 15; t++) this._metroPulse(i + 0.2 * t, 1);
    for (let t = 0; t < 3; t++) this._beep(3388, i + 0.32 + t, 0.49, 0.023, 'sine', this._doorCue);
  },
  playMetroGateOk() { if (!this._ok()) return; const t = this.ctx.currentTime; this._beep(2350, t, 0.1, 0.14, 'sine'); this._burst(t + 0.15, 0.35, 0.12, 'bandpass', 900, 1.2); },
  playMetroGateErr() { if (!this._ok()) return; const t = this.ctx.currentTime; this._beep(520, t, 0.18, 0.16, 'square'); this._beep(520, t + 0.25, 0.18, 0.16, 'square'); },
  _metroNodes() {
    if (this._mNodes || !this._ok()) return this._mNodes;
    const n = {};
    // 轮轨低频轰鸣
    n.rumbleG = this._gain(0, this.gAmbient); n.rumbleF = this._filter('lowpass', 160, 0.8, n.rumbleG); this._noiseSrc(this.brown).connect(n.rumbleF);
    // 中频“沙沙”（隧道内空气 / 轮轨滚动）
    n.rollG = this._gain(0, this.gAmbient); n.rollF = this._filter('bandpass', 700, 0.6, n.rollG); this._noiseSrc(this.white).connect(n.rollF);
    // 钢轨接缝 / 道岔“咔嗒”节拍（低频方波调制的低通噪声）
    n.clackG = this._gain(0, this.gAmbient);
    const seam = this._gain(.5, n.clackG);
    n.clackLfo = this._osc('square', 2, this._gain(.5, seam.gain));
    this._noiseSrc(this.brown).connect(this._filter('lowpass', 420, 1.5, seam));
    // 曲线啸叫
    n.squealG = this._gain(0, this.gAmbient); n.squeal = this._osc('sine', 3400, n.squealG);
    this._mNodes = n; return n;
  },
  /** 每帧：k 0..1（离列车近/在车内），speed m/s，inside 是否在车内，tunnel 是否地下，curve 0..1 */
  setMetroAmbience(o = {}) {
    // 新版乘坐由 MetroAudio 接管时只会传入 k=0，无需额外开一套旧声源。
    if (!this._mNodes && !(o.k > 0)) return;
    const n = this._metroNodes(); if (!n) return;
    const t = this.ctx.currentTime, T = 0.12, k = clamp(o.k || 0, 0, 1), v = Math.abs(o.speed || 0), sv = clamp(v / 22, 0, 1);
    const inside = !!o.inside, tun = o.tunnel ? 1.35 : 1;
    n.rumbleG.gain.setTargetAtTime(k * (0.05 + 0.5 * sv) * tun * (inside ? 0.8 : 1), t, T);
    n.rumbleF.frequency.setTargetAtTime(110 + 160 * sv, t, T);
    n.rollG.gain.setTargetAtTime(k * 0.22 * sv * sv * tun * (inside ? 0.55 : 1), t, T);
    n.rollF.frequency.setTargetAtTime(500 + 900 * sv, t, T);
    n.clackG.gain.setTargetAtTime(k * 0.12 * sv * (inside ? 1 : 0.6), t, T);
    n.clackLfo.frequency.setTargetAtTime(Math.max(0.5, v / 12.5), t, T);
    n.squealG.gain.setTargetAtTime(k * 0.012 * clamp(o.curve || 0, 0, 1) * sv, t, T);
  },
});
