// 修复轮 1：配车与线网的回归检查（npm test 的一部分）。任何一条不满足就退出码 1。
//  1. 每条线的推荐车型和车队里的每种车，都不能被 busCompatibilityForLine 警告（B04）
//  2. 每种车都有自己的动力声音和设备声音档案，且互不相同
//  3. 线网：没有 <200 m 的站距、没有连着两站同名、往返站数相同（环线除外）、没有“甲乙丙站”
//  4. 运营时间：夜班线白天不运营、普通线凌晨不运营
import { buildCity } from '../src/city.js';
import * as V from '../src/vehicles.js';
import { DRIVE_SOUND, BUS_SOUND } from '../src/audio.js';
import { lineInService, serviceText } from '../src/bus_fit.js';

const city = buildCity(), { lines, stops } = city;
const fail = []; const bad = (m) => { fail.push(m); console.log('FAIL', m); };
for (const L of lines) {
  const fleet = V.busFleetForLine(L);
  if (fleet[0] !== V.busTypeForLine(L)) bad(`${L.name} 推荐车型与车队首项不一致`);
  for (const k of fleet) { if (!V.BUS_TYPES[k]) bad(`${L.name} 车队里有未知车型 ${k}`); const c = V.busCompatibilityForLine(L, k); if (c.warnings.length) bad(`${L.name} 配车 ${k} 被警告：${c.warnings[0]}`); }
  for (let s = 0; s < 12; s++) if (!fleet.includes(V.busTypeForLine(L, s))) bad(`${L.name} AI 配车超出车队`);
}
const sig = new Set(), sig2 = new Set();
for (const [k, T] of Object.entries(V.BUS_TYPES)) {
  if (!DRIVE_SOUND[T.drive]) bad(`${k} 缺动力声音档案 ${T.drive}`); if (!BUS_SOUND[T.drive]) bad(`${k} 缺设备声音档案 ${T.drive}`);
  sig.add(JSON.stringify(DRIVE_SOUND[T.drive])); sig2.add(JSON.stringify(BUS_SOUND[T.drive]));
}
const nT = Object.keys(V.BUS_TYPES).length;
if (sig.size !== nT) bad(`动力声音档案有重复（${sig.size}/${nT}）`); if (sig2.size !== nT) bad(`设备声音档案有重复（${sig2.size}/${nT}）`);
for (const L of lines) {
  const seqs = L.stopsBack.length ? [L.stops, L.stopsBack] : [L.stops];
  if (!L.loop && L.stops.length !== L.stopsBack.length) bad(`${L.name} 往返站数不同 ${L.stops.length}/${L.stopsBack.length}`);
  seqs.forEach((ids, r) => {
    if (ids.length < 2) bad(`${L.name} 站数不足`);
    const at = city.routeGeometry(L, r === 1).stopAt;            // 沿线路走的距离（不是直线距离）
    if (at.length !== ids.length) bad(`${L.name} 线路几何上的站数与站序不一致 ${at.length}/${ids.length}`);
    for (let i = 1; i < ids.length; i++) {
      const a = stops[ids[i - 1]], b = stops[ids[i]];
      if (a.name === b.name) bad(`${L.name} 连着两站同名：${a.name}`);
      if (at[i] && at[i - 1] && at[i].s - at[i - 1].s < 200) bad(`${L.name} 站距过近（${Math.round(at[i].s - at[i - 1].s)} m）：${a.name} → ${b.name}`);
    }
  });
}
for (const s of stops) if (/[甲乙丙丁戊己庚辛壬癸]站$/.test(s.name)) bad(`兜底站名：${s.name}`);
for (const L of lines) {
  if (L.type === 'night' && lineInService(L, 12)) bad(`${L.name} 夜班线中午在运营`);
  if (L.type === 'normal' && lineInService(L, 3)) bad(`${L.name} 普通线凌晨 3 点在运营`);
  if (!serviceText(L)) bad(`${L.name} 没有运营时间`);
}
const cnt = {}; for (const L of lines) cnt[V.busTypeForLine(L)] = (cnt[V.busTypeForLine(L)] || 0) + 1;
console.log('lines', lines.length, 'stops', stops.length, 'fleet', JSON.stringify(cnt));
console.log(fail.length ? `FAIL ${fail.length}` : 'OK');
process.exit(fail.length ? 1 : 0);
