// 乘坐模式的显示文案；游戏里的分配和驾驶规则仍由 Traffic 管理。
import { HABITS } from './bus_habits.js';
export const RIDE_DRIVER_LABEL = Object.freeze({ auto: '随机司机', slow: '慢', gentle: '平缓', normal: '标准', brisk: '利落', extreme: '极猛' });
export const RIDE_DRIVER_DIMENSIONS = Object.freeze([
  ['pace', '加速 / 刹车'], ['lane', '变道意愿'], ['horn', '鸣笛意愿'],
]);
export function rideDriverText(bus) {
  const d = bus.driverStyle;
  return d ? `${HABITS[bus.habit]?.name||'司机'}：油刹 ${d.pace} · 变道 ${d.lane} · 鸣笛 ${d.horn}` : `司机：${RIDE_DRIVER_LABEL[bus.efficiency] || '标准'}`;
}
