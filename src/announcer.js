// 共用语音出口：公交、地铁和步行导航复用同一个浏览器引擎。
// 公交广播按“最新阶段”替换，司机转弯只在空档播放，永不排成过期指令。
import { busAnnouncementInfo } from './bus_announcements.js';

export class Announcer {
  constructor(audio = null) {
    this.audio = audio;
    this.onBeforePlayback = null; // 在报站提示音或语音之前切断其它播报
    this.onSubtitle = null; // (text, meta)；meta 仅公交广播有值
    this.enabled = true; this.busStyle = 'standard';
    this.queue = []; this.busy = false; this.current = null;
    this.synth = (typeof window !== 'undefined' && window.speechSynthesis) || null;
    this.voice = null;
    if (this.synth) {
      this._onVoices = () => this._pickVoice();
      this._pickVoice();
      try {
        if (this.synth.addEventListener) this.synth.addEventListener('voiceschanged', this._onVoices);
        else this.synth.onvoiceschanged = this._onVoices;
      } catch {}
    }
  }
  get playbackBusy() { return !!this.current?.audioPending; }
  setBusStyle(style) {
    this.busStyle = style === 'brief' ? 'brief' : 'standard';
    if (this.busStyle === 'brief' && this.current?.meta?.kind === 'guide') this.cancelBus();
  }
  setVoice(enabled) {
    this.enabled = !!enabled;
    if (this.enabled) return;
    // 关闭人声时保留正在显示的站名，不再等待可能永远不来的语音回调。
    this.queue.length = 0;
    const item = this.current;
    this._cancel();
    if (item?.meta) this.say(item.text, { meta: item.meta, chime: false, priority: item.priority });
  }
  setPaused(on) {
    this.paused = !!on;
    if (on) this.cancelDriverTurn();
    const item = this.current; if (!item) return;
    for (const t of item.timers.values()) {
      if (on && t.id != null) {
        clearTimeout(t.id); t.id = null;
        t.ms = Math.max(0, t.ms - (Date.now() - t.start));
      } else if (!on && t.id == null) this._arm(item, t);
    }
  }
  dispose() {
    this.disposed = true; this.queue.length = 0; this._cancel(); this.enabled = false; this.onSubtitle = this.onBeforePlayback = null;
    if (this.synth && this._onVoices) {
      try {
        if (this.synth.removeEventListener) this.synth.removeEventListener('voiceschanged', this._onVoices);
        else if (this.synth.onvoiceschanged === this._onVoices) this.synth.onvoiceschanged = null;
      } catch {}
    }
    this._onVoices = null;
  }

  // 兼容地铁与步行导航：同优先级维持 FIFO；高优先级丢弃更旧的同级队列。
  say(text, opt = {}) {
    if (this.disposed || !text) return false;
    const { priority = 1, chime = false, meta = null, gain = 1, isValid = null } = opt;
    if (this.current?.driver) this.cancelDriverTurn();
    if (meta) {
      // 候车站外广播不得盖住步行导航或已开始的地铁广播。
      if (meta.channel === 'exterior' && ((this.current && !this.current.meta) || this.queue.some(q => !q.meta))) return false;
      if (this.current?.meta?.kind === meta.kind && this.current.text === text &&
          Date.now() - this.current.created < 1200) return false;
      // 一次车门动作只有一个听众：禁止同一次停靠先播车内、再排一遍车外。
      this.queue = this.queue.filter(q => !q.meta);
      if (this.current?.meta) this._cancel();
    }
    if (priority >= 2) {
      this.queue = this.queue.filter(q => q.priority >= priority);
      this._cancel();
    } else if (opt.flush) this.queue = this.queue.filter(q => q.priority > priority);
    const item = { text, priority, chime, meta, gain, isValid, created: Date.now() };
    const i = this.queue.findIndex(q => q.priority < priority);
    this.queue.splice(i < 0 ? this.queue.length : i, 0, item);
    this.queue.length = Math.min(6, this.queue.length);
    if (!this.current) this._next();
    return true;
  }

  _bus(kind, data, priority, chime) {
    const info = busAnnouncementInfo(kind, { ...data, style: this.busStyle });
    return this.say(info.text, { priority, chime, meta: info.meta, flush: true });
  }
  announceNext(stopName, lineName, dirName, terminal = false, line = null) {
    return this._bus('approach', { stopName, lineName, destination: dirName, terminal, line }, 2, true);
  }
  announceArrive(stopName, lineName, nextStop, transfers = [], line = null, stop = null) {
    return this.announceArriveInterior(stopName, lineName, nextStop, transfers, stop, line);
  }
  announceFirstDepart(nextStop, lineName, origin, dest, line = null) {
    return this._bus('welcome', { nextStop, lineName, origin, destination: dest, line }, 2, true);
  }
  announceArriveInterior(stopName, lineName = '', nextStop = '', transfers = [], stop = null, line = null) {
    return this._bus('arrive', { stop: stop || stopName, lineName, nextStop, transfers, line }, 2, false);
  }
  announceArriveExterior(lineName, dest, line = null, stop = null, options = {}) {
    if (options.platform && (this.current || this.queue.length || this.paused || this.audio?.paused ||
        this.synth?.speaking || this.synth?.pending || this.synth?.paused)) return false;
    const info = busAnnouncementInfo('exterior', { lineName, destination:dest, line, stop,
      rev:options.rev, style:this.busStyle });
    return this.say(info.text, { priority:1, meta:info.meta, flush:!options.platform,
      gain:options.gain, isValid:options.isValid });
  }
  cancelExterior() {
    this.queue = this.queue.filter(item => item.meta?.channel !== 'exterior');
    if (this.current?.meta?.channel === 'exterior') { this._cancel(); this._next(); }
  }
  announceDepartDetailed(nextStop, lineName, line = null) {
    return this._bus('depart', { nextStop, lineName, line }, 1, false);
  }
  announceTour(line, place) {
    if (!place?.copy || this.current || this.queue.length || this.paused || this.audio?.paused || this.busStyle === 'brief' ||
        this.synth?.speaking || this.synth?.pending || this.synth?.paused) return false;
    return this.say(place.copy, { priority:0, meta:{ kind:'guide', style:this.busStyle, channel:'cabin',
      lineName:line.name, stopName:place.stop, title:place.title } });
  }
  announceDepart() { return this._bus('depart', {}, 1, false); }
  announceTerminal(stopName, lineName = '公交', line = null, stop = null, transfers = []) {
    return this.announceTerminalDetailed(stopName, lineName, line, stop, transfers);
  }
  announceTerminalDetailed(stopName, lineName, line = null, stop = null, transfers = []) {
    return this._bus('terminal', { stop: stop || stopName, lineName, line, transfers }, 3, false);
  }
  announceDoorClosing(line = null, stop = null) {
    return this._bus('closing', { line, stop }, 3, false);
  }
  cancelBus() {
    this.queue = this.queue.filter(item => !item.meta);
    if (this.current?.meta) { this._cancel(); this._next(); }
  }
  /** 只说给司机。无引擎、静音或广播忙时不排队、不占乘客字幕。 */
  announceDriverTurn(text, { maxAgeMs = 1600, isValid = null } = {}) {
    const guide = this.current?.meta?.kind === 'guide';
    if (this.disposed || !text || (this.current && !guide) || this.queue.length || this.paused ||
        this.audio?.paused || !this._canSpeak() || (!guide && (this.synth.speaking || this.synth.pending)) || this.synth.paused) return false;
    const item = { text, driver: true, priority: 0, created: Date.now(), maxAgeMs, isValid };
    if (!this._validTurn(item)) return false;
    if (guide) this._cancel();  // 临近转弯，停止纯导览；正常站名和换乘仍不得抢占。
    this.queue.push(item); this._next();
    return !item.failed;
  }
  cancelDriverTurn() {
    if (this.current?.driver) { this._cancel(); this._next(); }
  }
  _validTurn(item) {
    try { return Date.now() - item.created < item.maxAgeMs && (!item.isValid || !!item.isValid()); }
    catch { return false; }
  }
  _pickVoice() {
    if (!this.synth) return;
    try {
      const vs = this.synth.getVoices() || [];
      this.voice = vs.find(v => /^zh[-_]CN/i.test(v.lang) && v.localService) ||
        vs.find(v => /^zh[-_]CN/i.test(v.lang)) || vs.find(v => /^zh/i.test(v.lang)) || null;
    } catch { this.voice = null; }
  }
  _canSpeak() {
    return this.enabled && !!this.synth && typeof SpeechSynthesisUtterance !== 'undefined' &&
      (this.audio?.voiceVolume?.() ?? 1) > 0;
  }
  _sub(text, meta) { try { this.onSubtitle?.(text, meta); } catch {} }
  _arm(item, t) {
    t.start = Date.now();
    t.id = setTimeout(() => {
      if (this.current !== item || item.timers.get(t.key) !== t) return;
      item.timers.delete(t.key); t.fn();
    }, t.ms);
  }
  _schedule(item, key, ms, fn) {
    this._drop(item, key);
    const t = { key, ms, fn, id: null };
    item.timers.set(key, t);
    if (!this.paused) this._arm(item, t);
  }
  _drop(item, key) {
    const t = item.timers.get(key); if (!t) return;
    clearTimeout(t.id); item.timers.delete(key);
  }
  _cancel() {
    const item = this.current; if (!item) return;
    this.current = null; this.busy = false;
    if (item.audioPending) this.audio?.setNarration?.(false);
    for (const t of item.timers.values()) clearTimeout(t.id);
    item.timers.clear();
    if (item.u) {
      item.u.onstart = item.u.onend = item.u.onerror = null;
      if (!item.finished) {
        try { this.synth?.cancel(); } catch {}
        this._cancelAt = Date.now(); // Chromium cancel() 后立即 speak() 可能被吞。
      }
    }
    if (item.hasCaption) this._sub('', item.meta);
  }
  _next() {
    this._cancel();
    const item = this.queue.shift();
    if (!item || this.disposed) return;
    item.timers = new Map(); this.current = item; this.busy = true;
    const audibleChime = item.chime && this.enabled && this.audio?.ctx && (this.audio.voiceVolume?.() ?? 1) > 0;
    item.audioPending = !!(audibleChime || this._canSpeak());
    if (!item.audioPending) return this._fallback(item);
    try { this.onBeforePlayback?.(item); } catch {}
    this.audio?.setNarration?.(true);
    let gap = Math.max(0, 120 - (Date.now() - (this._cancelAt || 0)));
    if (audibleChime) {
      this.audio.playChime?.(); gap = 850;
    }
    if (gap > 0 || this.paused) this._schedule(item, 'go', gap, () => this._speak(item));
    else this._speak(item);
  }
  _fallback(item) {
    if (item.audioPending) this.audio?.setNarration?.(false);
    item.audioPending = false; // 字幕还在，但不再需要独占音频。
    if (item.driver) { item.failed = true; this._next(); return; }
    if (!item.hasCaption) { item.hasCaption = true; this._sub(item.text, item.meta); }
    const duration = Math.min(6500, Math.max(2200, 750 + item.text.length * 165));
    this._schedule(item, 'display', duration, () => this._next());
  }
  _speak(item) {
    if (!item.driver && item.isValid && !item.isValid()) return this._next();
    if (!this._canSpeak() || item.driver && !this._validTurn(item)) return this._fallback(item);
    const finish = (failed, stuck = false) => {
      if (this.current !== item || item.finished) return;
      item.finished = true;
      this._drop(item, 'start'); this._drop(item, 'end');
      if (stuck) { try { this.synth.cancel(); } catch {} this._cancelAt = Date.now(); }
      if (failed) this._fallback(item); else this._next();
    };
    try {
      this._pickVoice();
      if (!this.audio?.paused && this.synth.paused) this.synth.resume();
      const u = item.u = new SpeechSynthesisUtterance(item.text);
      u.lang = 'zh-CN'; if (this.voice) u.voice = this.voice;
      u.rate = item.driver ? 1.08 : 0.99; u.pitch = 1;
      u.volume = Math.min(1, (this.audio?.voiceVolume?.() ?? 1) * (item.gain ?? 1));
      u.onstart = () => {
        if (this.current !== item || item.finished) return;
        if (item.driver && !this._validTurn(item)) return finish(true, true);
        if (!item.driver && item.isValid && !item.isValid()) return finish(false, true);
        this._drop(item, 'start');
      };
      u.onend = () => finish(false);
      u.onerror = () => finish(true);
      // 不同设备可能没有中文引擎，或挂起后没有回调。看门狗只管自己的那一条。
      const limit = item.driver ? Math.min(1600, item.maxAgeMs - (Date.now() - item.created)) : 2400;
      this._schedule(item, 'start', limit, () => finish(true, true));
      this._schedule(item, 'end', 3500 + item.text.length * 420, () => finish(false, true));
      this.synth.speak(u);
    } catch { finish(true, true); }
  }
}
