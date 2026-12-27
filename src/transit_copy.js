export { loopDirection } from './bus_directions.js';
// 保留旧导出，字幕、TTS 和设置页预览使用同一套纯模板。
export { busAnnouncement, busAnnouncementInfo, busServiceIntro, stopFeature } from './bus_announcements.js';

/** 公交内外电子屏的同一套线路信息，循环线不伪造一个“终点站”。 */
export function busTripDisplay({ lineName = '公交', origin = '', destination = '', loop = false } = {}) {
  return {
    lineName: String(lineName || '公交'),
    origin: String(origin || '始发站'),
    destination: String(loop ? (/^[内外]环方向$/.test(destination) ? destination : '环线') : (destination || '终点站')),
    loop: !!loop,
  };
}

/** 转向灯亮起时的电子屏短文案（例：◁ 21 左转向）。 */
export function busTurnDisplay(lineName = '公交', turn = 'left', destination = '') {
  const arrow = turn === 'right' ? '▷' : '◁';
  const side = turn === 'right' ? '右转向' : '左转向';
  const route = String(lineName).replace(/路$/, '');
  return `${arrow} ${route} ${side}${destination ? ` · 开往 ${destination}` : ''}`;
}
