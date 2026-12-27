// 场景只评估一段实际运营，不建新线路、不更改正式班车、票价或客流。
import { lineInService } from './bus_fit.js';

export const DUTIES = Object.freeze([
  Object.freeze({ id: 'community-am', lineName: '社区7', title: '早班接驳', desc: '用小巴跑进新区，把赶早班的乘客平稳送到下一片街区。', time: 7.75, weather: 'clear', count: 3, color: 'mint' }),
  Object.freeze({ id: 'express-rain', lineName: '快15', title: '雨中快线', desc: '晚高峰从南湖出发。湿滑路面上，平稳比赶时间更重要。', time: 17.5, weather: 'rain', count: 3, color: 'blue' }),
  Object.freeze({ id: 'night-link', lineName: 'N3', title: '夜行临江', desc: '从大学城一带出发，接送晚归的乘客。留意夜间站台和信号。', time: 23.25, weather: 'clear', count: 3, color: 'amber' }),
]);

export function resolveDuty(city, id) {
  const card = DUTIES.find(x => x.id === id);
  const line = card && city?.lines.find(l => l.name === card.lineName);
  if (!line || !lineInService(line, card.time)) return null;
  const stops = city.routeGeometry(line, false).stopAt.slice(0, card.count);
  if (stops.length < card.count || stops.at(-1).s <= stops[0].s) return null;
  return { card, line, stops, meters: stops.at(-1).s - stops[0].s };
}

export function gradeDuty(run) {
  const { completed, served, required, score, comfort, incidents } = run;
  const passed = completed && served === required && incidents === 0 && !run.stranded;
  return { ...run, passed, stars: Number(passed) + Number(passed && score >= 85) + Number(passed && comfort >= 90) };
}

const PREFIX = 'bussim.duty.v1.';
export function readDutyRecord(id, storage) {
  if (!DUTIES.some(x => x.id === id)) return null;
  try {
    const r = JSON.parse((storage || globalThis.localStorage).getItem(PREFIX + id));
    return r && Number.isInteger(r.stars) && r.stars >= 1 && r.stars <= 3 &&
      Number.isInteger(r.score) && r.score >= 0 && r.score <= 100 ? r : null;
  } catch { return null; }
}

export function saveDutyRecord(id, result, storage) {
  if (!DUTIES.some(x => x.id === id) || !result.passed ||
      !Number.isInteger(result.stars) || result.stars < 1 || result.stars > 3 ||
      !Number.isFinite(result.score)) return null;
  try {
    storage ||= globalThis.localStorage;
    const old = readDutyRecord(id, storage);
    const next = { stars: result.stars, score: Math.round(Math.min(100, Math.max(0, result.score))) };
    if (old && (old.stars > next.stars || old.stars === next.stars && old.score >= next.score)) return false;
    storage.setItem(PREFIX + id, JSON.stringify(next));
    return true;
  } catch { return null; }
}
