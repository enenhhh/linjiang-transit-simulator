import pkg from '../package.json' with { type: 'json' };

// npm 不允许段首补零：2026.105.2 表示 1 月 5 日第 2 版。重建不会改变已发布的编号。
export function formatRelease(version) {
  const parts = /^(\d{4})\.([1-9]\d{2,3})\.([1-9]\d?)$/.exec(version);
  if (!parts) throw new Error('版本号应为 年.月日.序号（1–99）：' + version);
  const [, year, md, serial] = parts;
  const mmdd = md.padStart(4, '0');
  const date = year + '-' + mmdd.slice(0, 2) + '-' + mmdd.slice(2);
  const time = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date)
    throw new Error('版本号日期无效：' + version);
  return year + mmdd + serial.padStart(2, '0');
}

export const GAME_VERSION = formatRelease(pkg.version);
export const releaseDefine = { 'import.meta.env.VITE_GAME_VERSION': JSON.stringify(GAME_VERSION) };
