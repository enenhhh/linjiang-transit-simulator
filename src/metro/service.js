// 运营窗口只限制始发。已开出的末班车仍运行到终点，站点查询以实际列车为准。
export const METRO_SERVICE = Object.freeze({ first: 6, last: 23 });
export function inService(hour) {
  if (!Number.isFinite(hour)) return true;
  const h = ((hour % 24) + 24) % 24;
  return h >= METRO_SERVICE.first && h <= METRO_SERVICE.last;
}

export function stationLabel(name) {
  return !name || name.endsWith('站') ? name || '' : name + '站';
}
