// 地铁广播 / 报站 / 提示音：中英文文本（字幕始终显示），语音交给 audio.js 的 Announcer（有 zh-CN TTS 时播报中文），
// 提示音（报站“叮咚”、开门提示、关门“嘀嘀嘀”、闸机）与列车环境声（进站轰鸣、车内运行声）在 audio.js 末尾的 BusAudio 扩展方法里。
import { stationLabel } from './service.js';
import { metroApproachText, metroDepartText } from './destination_pa.js';
const lineName = (id) => `${id}号线`;
const sideEn = (s) => (s === 'left' ? 'left' : 'right');
const xferZh = (ls) => (ls && ls.length ? `，可换乘${ls.map(lineName).join('、')}` : '');
const xferEn = (ls) => (ls && ls.length ? ` Transfer to Line ${ls.join(', Line ')}.` : '');

export class MetroAnnouncer {
  /**
   * @param ann   audio.js Announcer（可为 null：只出字幕）
   * @param audio BusAudio（可为 null：不出提示音）
   * @param pinyin 站名拼音函数（英文播报用）
   */
  constructor(ann, audio, pinyin) {
    this.ann = ann; this.audio = audio; this.py = pinyin || ((s) => s);
    this.onCaption = null;      // ({zh, en, dur}) => void
    this.muted = false;         // 快进时静音（只保留字幕）
    this.log = [];              // 最近的广播（测试 / 截图用）
  }
  get busy() { return !!this.ann?.busy; }
  _tone(name) { if (this.muted || !this.audio) return; try { this.audio[name]?.(); } catch (e) { /* ignore */ } }
  say(zh, en, o = {}) {
    const item = { zh, en, t: Date.now(), kind: o.kind || '' };
    this.log.push(item); if (this.log.length > 40) this.log.shift();
    try { this.onCaption && this.onCaption({ zh, en, dur: o.dur || Math.max(4, zh.length * 0.22 + 1.5) }); } catch (e) { /* ignore */ }
    if (o.chime) this._tone('playMetroChime');
    if (!this.muted && this.ann && this.ann.enabled !== false) {
      const go = () => {
        // 叮咚期间若车门警告等新广播已经触发，不得再回头打断它。
        if (this.muted || this.log[this.log.length - 1] !== item) return;
        try { this.ann.say(zh, { priority: o.priority || 2, chime: false }); } catch (e) { /* ignore */ }
      };
      if (o.chime && this.audio && this.audio.ctx) setTimeout(go, 900); else go();
    }
  }
  // ---------- 站台 ----------
  arriving(toward, service = null) {
    if (service) {
      const type = service.express ? '大站快车' : '普通车';
      const kind = service.express ? 'express' : 'local';
      const zh = service.terminal ? `${type}即将到达终点站，本次列车只下不上，请勿上车`
        : `开往${toward}方向的${type}即将进站，请站在黄色安全线以内候车`;
      const en = service.terminal ? 'Terminating train. Please do not board.'
        : `The ${kind} train to ${this.py(toward)} is arriving. Please stand behind the yellow line.`;
      this.say(zh,en,{chime:true,kind:'arriving',priority:2});
      return;
    }
    this.say(`开往${toward}方向的列车即将进站，请站在黄色安全线以内候车，注意列车与站台之间的空隙`,
      `The train to ${this.py(toward)} is arriving. Please stand behind the yellow line and mind the gap.`, { chime: true, kind: 'arriving', priority: 2 });
  }
  platformDoors(toward, service = null) {
    this._tone('playMetroDoorOpen');
    if (service) {
      const type = service.express ? '大站快车' : '普通车';
      const stop = service.next ? `，下一站，${service.next}` : '';
      const enStop = service.next ? ` Next stop: ${this.py(service.next)}.` : '';
      this.say(`本次列车是开往${toward}的${type}${stop}，请先下后上`,
        `This is a${service.express?'n express':' local'} train to ${this.py(toward)}.${enStop} Please let passengers exit first.`,
        {kind:'board',priority:2});
      return;
    }
    this.say(`本次列车开往${toward}，请先下后上，注意安全`, `This train is bound for ${this.py(toward)}. Please let passengers exit first.`, { kind: 'board', priority: 1 });
  }
  doorsClosing(inTrain) {
    this._tone('playMetroDoorWarn');
    this.say('车门即将关闭，请勿上下车', 'The doors are closing. Please stand clear of the doors.', { kind: 'closing', priority: 3, dur: 3.5 });
    void inTrain;
  }
  // ---------- 车内 ----------
  depart(o) {   // {lineId, dest, next, side, transfers, first}
    const type = o.lineId === 10 ? (o.express ? '大站快车' : '普通车') : '';
    const zh = metroDepartText(o.lineId, o.dest, o.next, o.side, o.transfers, o.first, type);
    const en = `${o.first ? `Welcome aboard Line ${o.lineId}. ` : ''}This ${type ? (o.express ? 'express ' : 'local ') : ''}train is bound for ${this.py(o.dest)}. The next station is ${this.py(o.next)}. Doors will open on the ${sideEn(o.side)}.${xferEn(o.transfers)}`;
    this.say(zh, en, { chime: true, kind: 'depart', priority: 2 });
  }
  approaching(o) {   // {next, side, transfers, terminal, guide}
    const zh = metroApproachText(o.next, o.side, o.transfers, o.guide, o.terminal);
    const { exit, hub, airport, outside } = o.guide || {};
    const station = this.py(o.next);
    let en = o.terminal ? `Terminus: ${station}.` : `Next stop: ${station}.`;
    if (o.side) en += ` Doors open on the ${sideEn(o.side)}.`;
    en += xferEn(o.transfers);
    if (exit) en += ` ${airport ? 'Terminal' : hub === '临江西站' ? 'Linjiang West Railway Station' : 'Railway station'}: Exit ${exit.replace('口','')}.`;
    if (outside) en += ` For Line ${outside.line}, leave via Exit ${outside.label.replace('口','')} and re-enter.`;
    if (o.terminal) en += ' All passengers please exit.';
    this.say(zh, en, { chime:true, kind:o.terminal ? 'terminal' : 'approach', priority:o.terminal ? 3 : 2 });
  }
  sight(text) { this.say(text, '', { kind:'sight', priority:1 }); }
  terminal(name, transfers) {
    this.say(`终点站，${stationLabel(name)}到了${xferZh(transfers)}，请全体乘客带好随身物品下车，感谢您乘坐地铁`, `This is the terminal station, ${this.py(name)}.${xferEn(transfers)} All passengers please exit the train. Thank you for travelling with us.`, { chime: true, kind: 'terminal', priority: 3 });
  }
  clearing() { this.say('本次列车终点站已到，请您尽快下车，列车将清客折返', 'This train terminates here. Please exit the train.', { kind: 'clear', priority: 3, dur: 3.5 }); }
  hold() { this.say('列车运行中，请站稳扶好', 'Please hold the handrail.', { kind: 'hold', priority: 1, dur: 3 }); }
  // ---------- 站厅 ----------
  gate(ok, fare) {
    this._tone(ok ? 'playMetroGateOk' : 'playMetroGateErr');
    void fare;
  }
}
