// Public-facing labels are aliases, never inputs to the railway layout or stop IDs.
export const WEST_AIRPORT_BRAND = '西站机场线';
export const WEST_AIRPORT_LINK = '临江西站 ↔ 机场航站楼';
export const WEST_AIRPORT_ACTUAL = '西江站接临江西站，列车实际从科教园始发';
export function metroDisplayStop(name, { short = false } = {}) {
  if (name !== '西江') return name;
  return short ? '西江 · 临江西站' : '临江西站（地铁西江站）';
}
