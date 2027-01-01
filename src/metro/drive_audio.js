import { buildMetroSound, metroImpact, updateMetroSound } from './sound.js';
import { metroApproachText, metroDepartText } from './destination_pa.js';
import { stationLabel } from './service.js';
import { install as installMetroTraction } from './traction.js';
// 地铁驾驶音效：WebAudio 程序化合成，挂在 BusAudio 的 AudioContext 与分类音量总线上（engine/ambient/fx/master）。
// VVVF 牵引逆变器（异步调制 → 同步多脉冲 → 单脉冲，音调随速度分段变化）、电机/齿轮啸叫、轮轨滚动噪声（隧道内更响更闷）、
// 隧道活塞风、曲线轮缘尖啸、过道岔“咔哒”、制动缓解排气、开关门提示音与蜂鸣、ATP 报警、警惕报警、风笛、手柄操作声。
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class MetroAudio {
  constructor(bus, {trainFirst = null} = {}) {
    this.bus = bus; this._context = bus?.ctx; this.transients = new Set(); this.tractionMode = 'stock'; this.ok = false; this.nodes = []; this._alarmT = 0; this._buzzT = 0; this._wipT = 0; this._brakeHeld = false;
    if (!this._context || this._context.state === 'closed') return;
    try { this._build(); this.ok = true; }
    catch (e) { this.dispose(); console.warn('[metro audio]', e); return; }
    if (trainFirst !== null) {
      try { installMetroTraction(this, {trainFirst}); }
      catch (error) {
        // If partial WebAudio wiring failed, release it before a clean original graph.
        this.dispose(); delete this.update; this.tractionMode = 'stock';
        try { this._build(); this.ok = true; }
        catch (e) { this.dispose(); console.warn('[metro audio fallback]', e); }
        console.warn('[metro V1 unavailable]', error);
      }
    }
  }
  get ctx() { return this._context; }
  _n(x) { this.nodes.push(x); return x; }
  _osc(type, f, dest) { const o = this._n(this.ctx.createOscillator()); o.type = type; o.frequency.value = f; if (dest) o.connect(dest); o.start(); return o; }
  _gain(v, dest) { const g = this._n(this.ctx.createGain()); g.gain.value = v; if (dest) g.connect(dest); return g; }
  _filt(type, f, q, dest) { const x = this._n(this.ctx.createBiquadFilter()); x.type = type; x.frequency.value = f; x.Q.value = q; if (dest) x.connect(dest); return x; }
  _noise(buf) { const s = this._n(this.ctx.createBufferSource()); s.buffer = buf; s.loop = true; s.start(); return s; }
  _build() {
    const bus = this.bus;
    this.out = this._gain(0, bus.gEngine);
    this.amb = this._gain(0, bus.gAmbient);
    buildMetroSound(this);
    this.dmG = this._gain(0, this.spatial);
    this.dm = this._osc('sine', 265, this.dmG);
    this.slide = this._gain(0, this.spatial);
    this._noise(bus.white).connect(this._filt('bandpass', 1180, 1.5, this.slide));
    this.cmpG = this._gain(0, this.spatial);
    this._noise(bus.brown).connect(this._filt('bandpass', 147, 3, this.cmpG));
    this._cmpT = 26 + Math.random() * 23;
    this._cmpOn = 0;
    this.hornG = this._gain(0, bus.gMaster);
    const hf = this._filt('bandpass', 700, 0.9, this.hornG);
    this._osc('sawtooth', 311, hf);
    this._osc('sawtooth', 370, hf);
  }
  // —— 一次性 ——
  _beep(f, t, dur, vol, type = 'sine', dest) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; o.connect(g); g.connect(dest || this.bus.gFx); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.setValueAtTime(vol, t + Math.max(0.012, dur - 0.03)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); this._trackTransient(o,g); o.start(t); o.stop(t + dur + 0.05); }
  _burst(t, dur, vol, type, f, q = 1, dest) { const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.bus.white; fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl); fl.connect(g); g.connect(dest || this.bus.gFx); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); this._trackTransient(s,fl,g); s.start(t, Math.random()); s.stop(t + dur + 0.05); }
  _trackTransient(source, ...nodes) {
    const entry = {source, nodes};
    this.transients.add(entry);
    source.onended = () => {
      this.transients.delete(entry);
      try { source.disconnect(); } catch {}
      for (const node of nodes) { try { node.disconnect(); } catch {} }
    };
  }
  _live() { return this.ok && this.ctx && this.bus.ctx === this.ctx && !this.bus.paused && this.ctx.state === 'running'; }
  impact(level, delay = 0) {
    metroImpact(this, level, delay);
  }
  click(level = 1, delay = 0) {
    this.impact(clamp(level, 0.05, 1.2) * 0.62, delay);
  }
  notch() { if (!this._live()) return; const t = this.ctx.currentTime; this._burst(t, 0.035, 0.18, 'bandpass', 2200, 3); this._beep(620, t, 0.03, 0.05, 'square'); }
  button() { if (!this._live()) return; const t = this.ctx.currentTime; this._burst(t, 0.03, 0.12, 'highpass', 3000, 1); }
  airRelease(level = 0.25) {
    if (!this._live()) return;
    const now = this.ctx.currentTime;
    now - (this._releaseAt ?? -1) < 0.55 ||
      ((this._releaseAt = now),
      this._burst(now, 0.39, level * 0.65, 'bandpass', 1600, 0.72, this.spatial),
      this._burst(now + 0.046, 0.78, level * 0.39, 'bandpass', 3340, 0.86, this.spatial));
  }
  doorChime() {
    if (this._live()) {
      this.bus.playMetroDoorOpen?.();
    }
  }
  doorThump() {
    if (!this._live()) return;
    const now = this.ctx.currentTime;
    this._burst(now, 0.2, 0.39, 'lowpass', 370, 0.82, this.spatial);
    this._burst(now + 0.055, 0.12, 0.21, 'bandpass', 1350, 1.15, this.spatial);
    this._beep(106, now, 0.073, 0.052, 'sine', this.spatial);
  }
  reject() { if (!this._live()) return; const t = this.ctx.currentTime; this._beep(440, t, 0.18, 0.2, 'square'); this._beep(330, t + 0.2, 0.25, 0.2, 'square'); }
  confirm() { if (!this._live()) return; const t = this.ctx.currentTime; this._beep(1568, t, 0.12, 0.12, 'sine'); }
  setHorn(on) { if (!this.ok || !this.ctx) return; this.hornG.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, on ? 0.02 : 0.06); }

  /** 每帧：s = {v(m/s), Ftr, Fe, Fair, tunnel, elevated, inside, curvR, warn, eb, vig, buzzer, doorsMoving, brake, wiper, dt} */
  update(state) {
    if (!this._live()) return;
    const now = this.ctx.currentTime,
      dt = state.dt || 0.016,
      n = this.source !== state.sourceId || this.platform !== !!state.platform;
    updateMetroSound(this, state, now);
    const o = state.doorState,
      a = state.doorsMoving;
    if (!n && this.lastDoor === 'closing' && o === 'closed') {
      this.doorThump();
    }
    if (!n && this.lastDoor === 'opening' && o === 'open') {
      metroImpact(this, 0.21);
    }
    if (!n && this.lastDoor !== o && a) {
      this.airRelease(0.085);
    }
    this.lastDoor = o;
    const r = Math.sin(Math.PI * (state.doorK ?? 0.5));
    this.dm.frequency.setTargetAtTime(160 + 130 * r, now, 0.065);
    this.dmG.gain.setTargetAtTime(a ? 0.005 + 0.006 * r : 0, now, 0.055);
    this.slide.gain.setTargetAtTime(a ? 0.06 + 0.074 * r : 0, now, 0.065);
    if (this._cmpOn > 0) {
      this._cmpOn -= dt;
      if (this._cmpOn <= 0) {
        this.cmpG.gain.setTargetAtTime(0, now, 0.18);
        this._cmpT = 49 + Math.random() * 30;
      }
    } else {
      if ((state.k ?? 1) > 0.15 && (this._cmpT -= dt) < 0) {
        this._cmpOn = 6 + Math.random() * 3;
        this.cmpG.gain.setTargetAtTime(0.058, now, 0.45);
      }
    }
    if (state.buzzer && !this._buzzT) {
      this.bus.playMetroDoorWarn?.();
    }
    this._buzzT = !!state.buzzer;
    if (state.eb || state.warn || state.vig) {
      this._alarmT -= dt;
      if (this._alarmT <= 0) {
        if (state.eb) {
          this._alarmT = 0.6;
          this._beep(1250, now, 0.28, 0.16, 'square');
          this._beep(950, now + 0.3, 0.28, 0.16, 'square');
        } else {
          if (state.vig) {
            this._alarmT = 0.4;
            this._beep(780, now, 0.3, 0.18, 'sawtooth');
          } else {
            this._alarmT = 0.35;
            this._beep(1650, now, 0.12, 0.13, 'sine');
          }
        }
      }
    } else {
      this._alarmT = 0;
    }
    if (state.wiper) {
      this._wipT -= dt;
      if (this._wipT <= 0) {
        this._wipT = 1.3;
        this._burst(now, 0.25, 0.05, 'bandpass', 900, 1.2);
      }
    }
  }
  dispose() {
    if (this.ok) {
      this.bus.stopMetroDoorTone?.();
    }
    for (const { source, nodes } of this.transients) {
      source.onended = null;
      try { source.stop(); } catch {}
      try { source.disconnect(); } catch {}
      for (const node of nodes) { try { node.disconnect(); } catch {} }
    }
    this.transients.clear();
    for (const s of this.nodes) {
      try {
        if (s.stop) {
          s.stop();
        }
      } catch {}
      try {
        s.disconnect();
      } catch {}
    }
    this.nodes = [];
    this.ok = false;
  }
}

/** 地铁报站文本 */
export const MetroAnn = {
  depart: metroDepartText,
  approach: metroApproachText,
  arrive: (name, side, transfers) => `${stationLabel(name)}到了，开${side === 'left' ? '左' : '右'}侧门${transfers?.length ? `，换乘${transfers.join('、')}的乘客请在本站下车` : ''}。下车时请注意列车与站台之间的空隙。`,
  closing: () => '车门即将关闭，请勿上下车。',
  terminal: (name, transfers) => `终点站，${name}到了${transfers?.length ? `，可换乘${transfers.join('、')}` : ''}。请全体乘客带好随身物品，依次下车。感谢您乘坐临江地铁。`,
  skip: (name, next) => `各位乘客，由于列车越过停车位置，本站${name}不停车，需要在本站下车的乘客，请在下一站${next || ''}下车换乘返回。给您带来不便，敬请谅解。`,
  clear: () => '本次列车终点站已到，请所有乘客下车，列车将清客折返。',
};
