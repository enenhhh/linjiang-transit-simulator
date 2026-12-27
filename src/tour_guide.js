// 游线的停站、乘客导览和城市通手册共用一份索引。segment 是从前一站开向本行车站，
// 不代表观景点就是下车点。地标取自 city_landmarks；没有假设开园时间或杜撰的年代。
const point = (from, stop, title, copy, landmark = '', drop = '') => ({ from, stop, title, copy, landmark, drop });
const TOURS = new Map([
  ['游1', {
    short: '古城滨江', welcome: '这一圈会经过南门城楼、文峰塔，两次跨过沧澜江。',
    farewell: '古城滨江之旅到这里就结束了，欢迎再来临江。',
    places: [
      point('东大街凤凰巷口', '状元坊东', '东大街', '东大街的红砖楼之间，藏着不少灰瓦小院。看一看，哪座院门上也盖着小屋顶？'),
      point('环城路华安弄口', '老城南门', '南门城楼', '老城的南门是一座跨街城楼。南大街从楼下穿过，楼上还有两重屋檐。', 'gate', '南门城楼'),
      point('县前街东', '文峰塔', '文峰塔', '数一数文峰塔的飞檐，一共有七层。每层都有八个角，越往上，檐角就越靠近塔心。', 'pagoda'),
      point('滨江北路狮子巷口', '滨江南路中段', '光明桥', '这一程，光明桥把我们从江北送到江南。过了桥，车子就沿着沧澜江南岸往西走。'),
      point('滨江南路中段', '大剧院地铁站', '临江大剧院', '临江大剧院的两片白色屋顶，一大一小，像是江水在岸边留下的两枚贝壳。', 'opera'),
      point('滨江南路江南路口', '游乐园南', '欢乐谷', '欢乐谷的摩天轮有二十四个吊厢。六种颜色依次排开，绕一圈，正好重复四次。', 'wheel', '欢乐谷'),
      point('和平路秋实东路口', '水岸小区', '凤凰山电视塔', '回到江北，抬头找找凤凰山电视塔。青蓝色的观景台上，一长一短的羽翼像凤凰正要展翅。', 'tv'),
      point('中山路石桥路口', '玉带河东路西林路口', '玉带河', '中山桥下的河叫玉带河。沿着它向南走，河水最后汇进了沧澜江。'),
      point('西门地铁站', '老街', '西大街', '从西门回到老街，沿街的房子矮了下来。灰瓦屋顶和红砖墙，是这里最熟悉的颜色。'),
    ],
  }],
  ['游2', {
    short: '新区地标', welcome: '从宽阔的中轴大道到江边的大剧院，一路看看临江的新城。',
    farewell: '新区地标之旅回到了滨江广场，谢谢您一路同行。',
    places: [
      point('滨江广场', '世纪大道地铁站', '中轴大道', '我们正沿中轴大道向东南行驶。这条路从江边出发，一直通向新区的体育中心。'),
      point('中轴大道锦绣大道口', '万象城地铁站', '万象城', '万象城有一座弧形的玻璃中庭。门前两块大屏，一左一右，像一本打开的画册。', 'mall'),
      point('中轴大道光明东巷口', '奥体中心', '体育中心', '体育中心的看台围成椭圆。白色的顶棚向场内伸展，中间留出一整片天空。', 'stadium', '体育中心'),
      point('锦绣府东门', '二环路中段', '二环路', '这一段二环路从新区东边绕过，往北直通科技大桥。我们会在过江之前转向会展中心。'),
      point('会展东路开元西路口', '博览中心东', '会展中心', '会展中心的五座展厅肩并肩，屋顶折出五个尖角。找入口时，可以认准门前的高塔。', 'expo', '会展中心'),
      point('滨江东地铁站', '图书城南', '沧澜江南岸', '现在是滨江南路。沿江走的这段路，河岸在哪里拐弯，车道就跟着在哪里拐弯。'),
      point('滨江南路中段', '大剧院地铁站', '临江大剧院', '临江大剧院建在一片浅水池里。两座演出厅的屋顶一高一低，像两道凝住的浪。', 'opera'),
    ],
  }],
]);
export function tourProgram(line) { return line?.type === 'tourist' && line.loop ? TOURS.get(line.name) : undefined; }

// 两条都是单向环线；编排变更、绕路或更名时不把旧游记挂到不相干的新区间。
// 只在建行程或打开详情时扫一次站序。路过的桥、河并不在游戏里新增虚假站点。
export function tourItinerary(city, line) {
  const program = tourProgram(line);
  if (!program || !line.stops?.length) return [];
  const stops = line.stops.map(id => city.stops[id]);
  return stops.flatMap((stop, index) => {
    const from = stops[(index + stops.length - 1) % stops.length];
    const place = program.places.find(p => p.stop === stop?.name && p.from === from?.name);
    if (!place) return [];
    if (place.landmark && !city.landmarks?.some(m => m.id === place.landmark && Math.hypot(m.x - stop.x, m.z - stop.z) < 700)) return [];
    return [{ ...place, stopId:stop.id, fromId:from.id, index }];
  });
}

// 单个车程只建一个调度器。地图/车门/换乘/转向都比导览重要：没有足够的
// 空档就略过本段，不排队，不在靠站或换乘后补说。驾驶和上车共用同一套判断。
export class TourNarrator {
  constructor(city, line, geo) {
    this.line = line;
    this.geo = geo;
    this.places = new Map(tourItinerary(city, line).map(p => [p.stopId, p]));
    this.played = new Set();
    this.last = -Infinity;
  }
  update(ann, index, lap, distance, speed, now, approachDistance) {
    const at = this.geo.stopAt, next = at[index], place = this.places.get(next?.stopId);
    if (!place || ann.busStyle === 'brief') return;
    if (this.lap !== lap) { this.lap = lap; this.played.clear(); }
    if (this.played.has(place) || !(speed >= 2) || now - this.last < 32 || ann.busy || ann.paused || ann.audio?.paused) return;
    const prev = at[(index + at.length - 1) % at.length];
    if (prev?.stopId !== place.fromId) return;
    const span = next.s - prev.s + (index ? 0 : this.geo.length);
    // 先离站、播完站名，再进入余裕充足的行车区间。按本段预计朗读时长为预报站留空。
    const reserve = approachDistance + Math.max(9, speed) * (2 + place.copy.length / 3.6);
    if (!(span - distance > 105 && distance > reserve && distance <= Math.max(460, span * .72))) return;
    if (ann.announceTour?.(this.line, place)) {
      this.played.add(place);
      this.last = now;
    }
  }
}
