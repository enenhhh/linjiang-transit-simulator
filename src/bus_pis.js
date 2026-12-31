// 车内乘客信息：驾驶和乘坐共用。与车头/车尾的营运、制动、方向牌分离。
import { stopEnglish } from './pinyin.js';

export const CHARTER_LINE = '如需包车服务，请咨询临江公共交通有限公司';
export const CHARTER_PHONE = '0XXX-8XXX-XXXX'; // 虚构城市，不公布可拨打的私人号码。
export const PROTECT = '请保护好老人和小孩，以免摔伤。';
export const DANGER = '请勿携带危险品上车！';
export const CIVIC = '创建文明城市，从有序排队、礼让乘车做起。';
const interludes = [CIVIC, CHARTER_LINE + '。电话：' + CHARTER_PHONE, null, PROTECT, DANGER];

const pad = n => String(n).padStart(2, '0');
export function busClock(tod) {
  const m = Math.floor((Number.isFinite(tod) ? tod : 0) * 60 + 1e-7);
  return pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);
}
// 每局用本地开局日期，跨模拟午夜才进一天；不让固定光照下独自走动的调度钟改变日期。
export class BusCalendar {
  constructor(start = new Date()) {
    this.local = start;
    this.setDay();
  }
  setDay() {
    const d = this.local;
    this.stamp = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  date(tod, auto) {
    if (auto && this.prev >= 23.9 && tod < .1) {
      this.local.setDate(this.local.getDate() + 1);
      this.setDay();
    }
    this.prev = tod;
    return this.stamp;
  }
}

export const modernScreen = type => /^(city_electric_6m|e12|e10|b18[fr]?|h12|c12)$/.test(type);
export const ledSpeed = modern => modern ? 56 : 46; // 点阵列 / 秒；旧版内外共用 22
export function cabinCaption(info, insert = -1) {
  const { mode, cur, next, bell, date, tod } = info;
  if (mode === 'off') return { label: '', text: '非营运' };
  if (mode === 'dropoff') return { label: '车辆到场', text: '请带好随身物品，全部下车' };
  if (mode === 'doors') return { label: '请注意', text: '车门即将关闭' };
  if (mode === 'terminal') return { label: '终点站', text: (cur || next || '') + '  请带好随身物品，全部下车' };
  if (mode === 'dwell') return { label: '本站', text: (cur || next || '') + ' 到了  请留意车门' };
  if (!next) return { label: '', text: '本线路服务已结束' };
  if (bell) return { label: '停车请求', text: next + '  请提前做好下车准备' };
  if (mode === 'arrive') return { label: '即将到站', text: next + '    Arriving at ' + stopEnglish(next) + '.' };
  if (insert < 0) return { label: '下一站', text: next + '    The next stop is ' + stopEnglish(next) + '.' };
  const i = insert % interludes.length;
  return { label: ['公益', '包车', '', '提示', '安全'][i], text: interludes[i] ?? (date + ' ' + busClock(tod)) };
}

// 站名滚完整一次再插播一条，随即回到站名。短站距打断插播时，不从第一条公益广告重来。
export class CabinCycle {
  constructor() { this.cursor = 0; }
  step(info, dt, done) {
    const { mode, next, cur, line, dest, bell } = info;
    const swap = this.line !== line || this.dest !== dest;
    if (swap || this.mode !== mode || this.next !== next || this.cur !== cur || this.bell !== bell) {
      if (swap) this.cursor = 0;
      Object.assign(this, { mode, next, cur, line, dest, bell });
      this.insert = -1;
    } else if (done) {
      this.insert = mode === 'run' && !!next && !bell && this.insert < 0 ? this.cursor++ : -1;
    } else {
      this.elapsed += dt;
      if (this.insert >= 0 && this.insert % interludes.length === 2 &&
          (this.minute !== Math.floor(info.tod * 60 + 1e-7) || this.date !== info.date)) {
        this.minute = Math.floor(info.tod * 60 + 1e-7);
        this.date = info.date;
        return cabinCaption(info, this.insert);
      }
      return null;
    }
    this.elapsed = 0;
    this.minute = Math.floor(info.tod * 60 + 1e-7);
    this.date = info.date;
    return cabinCaption(info, this.insert);
  }
}
