import { serviceHours } from "./bus_fit.js";
// 试点只改指定班次的基准班距，不改线路常规时刻、车辆大小或全网系数。
// rev=false 为去程；61 去开发区、63 回东港；社区 7 加班只投原内环，外环按基准发车。
const PEAK_EXTRAS = new Map([
  ['社区7', { base: 300, rev: false }],
  ['61路', { base: 480, rev: false }],
  ['63路', { base: 480, rev: true }],
]);
const isPeak = t => (t >= 7 && t < 9) || (t >= 17 && t < 19);
const extraFor = (line, rev) => {
  const extra = PEAK_EXTRAS.get(line.name);
  return extra && extra.rev === !!rev ? extra : null;
};

/** 游戏秒，未乘高峰 0.8 / 夜间 2.0 系数，非加班方向保持原值。 */
export function peakBaseHeadway(line, tod = 12, rev = false) {
  if (line.extensionPeakBase && isPeak(tod)) return Math.min(line.headway || 600, line.extensionPeakBase);
  // 119 早进工业园、晚回北岗；社区34 早入大学城、下午放学优先向西疏散。
  // 放学跨过17点时，全局开始乘0.8，换算回基准后仍保持4分钟。
  if (line.name === '119路' && isPeak(tod) && !!rev === (tod >= 17)) return 450;
  if (line.name === '社区34') {
    if (rev && tod >= 7 && tod < 9) return 300;
    if (!rev && tod >= 16 && tod < 17.25) return tod < 17 ? 240 : 300;
  }
  return (isPeak(tod) && extraFor(line, rev)?.base) || line.headway || 600;
}

/** 调度和到站估算共用的现实秒班距。是否发车由 bus_fit 的 lineInService 判断。 */
export function busHeadway(line, tod = 12, timeScale = 4, rev = false) {
  const ts = Math.max(1, Math.min(4, timeScale || 4));
  const factor = isPeak(tod) ? 0.8 : (tod >= 22.5 || tod < 5.5) && line.type !== 'night' ? 2 : 1;
  return Math.max(40, peakBaseHeadway(line, tod, rev) * factor / ts);
}

/** 面向乘客的计划间隔按游戏时钟标示，秒数不四舍五入到整分钟。 */
export function formatBusFrequency(line, rev = false) {
  const minutes = s => Math.floor(s / 60) + ' 分' + (s % 60 ? ' ' + s % 60 + ' 秒' : '');
  const peak = minutes(busHeadway(line, 8, 4, rev) * 4);
  if (line.pilotExpress) return '试点大站车 · 仅高峰 ' + peak + '一班';
  const base = minutes(line.headway || 600);
  if (line.extensionPeakBase) return '高峰 '+peak+'一班 · 平峰 '+base;
  if (line.name === '119路') return (rev ? '晚高峰 ' : '早高峰 ') + '6 分 · 平峰 ' + base;
  if (line.name === '社区34') return (rev ? '早高峰 ' : '16:00–17:15 ') + '4 分 · 平峰 ' + base;
  if (extraFor(line, rev)) return '试点高峰 ' + peak + ' · 平峰 ' + base;
  if (line.type === 'bridge') return '高峰 ' + peak + '一班';
  if (line.brtPeakExtra?.[Number(!!rev)]?.length) return '基准班距 ' + base + ' · 定点高峰加班';
  return '基准班距 ' + base;
}

// 场站调度与城市通共用单方向的参考运行时长。
export const fleetRunSeconds=(length,count)=>Math.max(90,(Math.max(500,length)-160)/7.6+count*8);
const DAY = 86400;
const scheduleCache = new WeakMap();
/** Service-day seconds shared by dispatch and passengers. Night can exceed midnight. */
export function busTimetable(line, rev = false, regularOnly = false) {
  if (!line) return [];
  let pair = scheduleCache.get(line);
  if (!pair) scheduleCache.set(line, pair = []);
  const slot = Number(!!rev);
  function selected() {
    const regular=pair[slot], extra=line.brtPeakExtra?.[slot];
    if(regularOnly||!extra?.length)return regular;
    if(pair[slot+2])return pair[slot+2];
    // A supplemental trip must actually fit between two existing trips.
    const all=[...regular];
    for(const t of extra){
      const i=regular.findIndex(x=>x>t);
      if(!Number.isInteger(t)||i<=0||t-regular[i-1]<90||regular[i]-t<90||all.includes(t))throw Error('B3高峰加班间隙与原班表不符 '+t);
      all.push(t);
    }
    return pair[slot+2]=Object.freeze(all.sort((a,b)=>a-b));
  }
  if (pair[slot]) return selected();
  const departures = [];
  for (const [start, end] of serviceHours(line)) {
    const a = Math.round(start * 3600), b = Math.round(end * 3600);
    const shift = line.name === '1路' && !rev ? 0 :
      Math.min(240, 30 * ((Number(line.id || 0) * 7 + slot * 11) % 9));
    const cuts=[a,...[7,9,16,17,17.25,19,22.5,24,29.5].map(h=>h*3600).filter(t=>t>a&&t<b),b];
    for (let q=0;q<cuts.length-1;q++) {
      const step=Math.round(busHeadway(line,(cuts[q]%DAY)/3600,1,rev));
      for (let t=cuts[q]+shift;t<cuts[q+1];t+=step) {
        if (departures.length && t-departures.at(-1)<step*.52) continue;
        departures.push(t);
      }
    }
  }
  // 只调恰好相撞的班次，且不得跨越半小时的时段边界或挤掉另一班。
  // 线路班表是调度、城市通和车队共同的数据源；只在首次构造时处理。
  const terminal=line.terminalSlot;
  if (terminal && (rev?line.stopsBack:line.stops)?.[0]===terminal.stop) {
    for (let i=0;i<departures.length;i++) {
      const t=departures[i], shifted=t+terminal.offset;
      if (terminal.occupied.includes(t) && !terminal.occupied.includes(shifted) &&
          Math.floor(shifted/1800)===Math.floor(t/1800) &&
          (!i || shifted-departures[i-1]>=180) &&
          (i+1===departures.length || departures[i+1]-shifted>=180)) departures[i]=shifted;
    }
  }
  pair[slot] = Object.freeze(departures); return selected();
}
