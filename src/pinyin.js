// 公交站名的英文（拼音）——车内 LCD 报站屏的“Next Stop”用。
// 地铁站名用字在 metro/render_util.js 的 PY 里，这里补上公交站名多出来的字。
import { PY } from './metro/render_util.js';

const MORE = {};
const add = (str) => { for (const tok of str.trim().split(/\s+/)) MORE[tok[0]] = tok.slice(1); };
add(`交jiao 总zong 晓xiao 风feng 家jia 顺shun 口kou 荷he 塘tang 苑yuan 朝chao 阳yang 地di 玉yu 村cun 福fu 泽ze 老lao 街jie 巷xiang 状zhuang 元yuan
坊fang 金jin 茂mao 步bu 行xing 财cai 富fu 红hong 旗qi 春chun 晖hui 龙long 里li 丰feng 收shou 枢shu 纽niu 人ren 主zhu 贡gong 箭jian 轴zhou 音yin
厅ting 广guang 天tian 海hai 棠tang 庭ting 百bai 合he 梧wu 桐tong 星xing 河he 御yu 景jing 部bu 联lian 络luo 架jia 辅fu 向xiang 花hua 康kang 小xiao
区qu 岭ling 博bo 雅ya 振zhen 兴xing 二er 珠zhu 松song 枫feng 林lin 升sheng 双shuang 溪xi 嘉jia 幸xing 翠cui 竹zhu 政zheng 通tong 图tu 书shu 馆guan
泉quan 融rong 秋qiu 实shi 览lan 开kai 际ji 胜sheng 利li 紫zi 薇wei 游you 艺yi 术shu 当dang 铺pu 弄long 官guan 汇hui 杏xing 鸣ming 槐huai 荫yin
绿lü 洲zhou 水shui 岸an 安an 居ju 锦jin 绣xiu 化hua 盛sheng 前qian 香xiang 进jin 后hou 汽qi 配pei 智zhi 造zao 集ji 装zhuang 箱xiang 码ma 头tou
物wu 流liu 产chan 业ye 怡yi 柏bai 域yu 清qing 德de 茶cha 方fang 鼎ding 禾he 电dian 子zi 建jian 设she 发fa 创chuang 材cai 料liao 芙fu 蓉rong 湾wan
观guan 澜lan 名ming 长chang 寿shou 桂gui 求qiu 是shi 致zhi 远yuan 石shi 团tuan 结jie 辰chen 云yun 栖qi 时shi 代dai 米mi 县xian 布bu 仓cang 隍huang
庙miao 碧bi 波bo 带dai 永yong 柳liu 议yi 迎ying 宾bin 达da 保bao 税shui 球qiu 樱ying 桃tao 厦sha 稻dao 樟zhang 骄jiao 润run 兰lan 亭ting 晨chen
育yu 才cai 蓝lan 凌ling 荆jing 复fu 济ji 档dang 案an 莲lian 友you 谊yi 瑞rui 丽li 翡fei 悦yue 仁ren 月yue 丹dan 望wang 至zhi 善shan 岗gang 镇zhen
沿yan 速su 甲jia 王wang 乙yi 丙bing 丁ding 戊wu 己ji 庚geng 辛xin 壬ren 癸gui 李li 庄zhuang 先xian 锋feng 白bai 朗lang 诗shi 上shang 教jiao 打da
铜tong 钟zhong 盐yan 树shu 匠jiang 银yin 田tian 弘hong 毅yi 服fu 务wu 接jie 驳bo`);
// 1606：覆盖支路、社区和新增终点。旧表遇到生字会吞掉半个站名，如“师范大学”只剩 University。
add(`板ban 黄huang 瑶yao 峰feng 狮shi 桑sang 墨mo 池chi 美mei 正zheng 祥xiang 笔bi 听ting 涛tao 师shi 范fan 梅mei 玄xuan 武wu 荣rong 晴qing 川chuan 宜yi 涵han
旺wang 杨yang 画hua 眉mei 庆qing 太tai 酒jiu 仙xian 沧cang 浪lang 漱shu 扬yang 帆fan 藤teng 笃du 隆long 宁ning 霞xia 飞fei 灵ling 祖zu 榴liu 延yan 三san
知zhi 鹤he 采cai 鸿hong 运yun 社she 牛niu 尚shang 千qian 揽lan 怀huai 堂tang 虹hong 启qi 熙xi 昭zhao 同tong 马ma 牡mu 芳fang 篱li 定ding 申shen 鹂li 如ru
意yi 秀xiu 菊ju 普pu 惠hui 临lin 鸡ji 剑jian 朱zhu 雀que 澄cheng 鹭lu 药yao 晏yan 叶ye 燕yan 归gui 孔kong 日ri 腾teng 九jiu 曲qu 静jing 岳yue 赤chi
忠zhong 信xin 格ge 诚cheng 成cheng 雪xue 沙sha 纸zhi 棋qi 盘pan 琴qin 台tai 枕zhen 贤xian 薰xun 韶shao 鹿lu 鸳yuan 鸯yang 立li`);
const ALL = { ...MORE, ...PY };
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : '');
/** 一段汉字 → 拼音词（两字一词连写，首字母大写） */
export function py(str) {
  const sy = [...str].map(c => ALL[c] || (/[0-9A-Za-z]/.test(c) ? c : ''));
  const out = []; const step = sy.length === 3 ? 3 : 2;
  for (let i = 0; i < sy.length; i += step) out.push(cap(sy.slice(i, i + step).join('')));
  return out.filter(Boolean).join(' ');
}
// 后缀按意思翻译，其余音译
const SUFFIX = [
  ['公交总站', 'Bus Terminal'], ['公交枢纽', 'Transit Hub'], ['地铁站', 'Metro Station'], ['高铁站', 'Railway Station'], ['火车站', 'Railway Station'],
  ['客运站', 'Coach Station'], ['总站', 'Terminal'], ['医院', 'Hospital'], ['大学', 'University'], ['中学', 'Middle School'],
  ['小学', 'Primary School'], ['公园', 'Park'], ['广场', 'Square'], ['机场', 'Airport'], ['图书馆', 'Library'], ['体育馆', 'Gymnasium'], ['博物馆', 'Museum'],
  ['新村', 'Xincun'], ['小区', 'Community'], ['大桥', 'Bridge'], ['码头', 'Wharf'],
];
const DIR = { 东: 'East', 南: 'South', 西: 'West', 北: 'North' };
const ROAD = { 大道: 'Ave', 大街: 'St', 路: 'Rd', 街: 'St', 巷: 'Alley', 弄: 'Ln' };
const cache = new Map();
/** 站名 → 英文显示，例如 “光明大道财富路口” → “Guangming Ave / Caifu Rd Intersection”，“状元坊东” → “Zhuangyuan Fang East” */
export function stopEnglish(name) {
  if (!name) return '';
  let v = cache.get(name); if (v != null) return v;
  let s = name, tail = '';
  if (/[路街道巷弄]口$/.test(s)) { tail = 'Intersection'; s = s.slice(0, -1); }          // “路口”只去掉“口”，后一条路名保留
  else for (const [k, en] of SUFFIX) if (s.endsWith(k) && s.length > k.length) { tail = en; s = s.slice(0, -k.length); break; }
  let dir = '';
  if (!tail && s.length > 2 && DIR[s[s.length - 1]]) { dir = DIR[s[s.length - 1]]; s = s.slice(0, -1); }
  // 交叉口：“A大道B路(口)” 拆成两条路
  const parts = []; let rest = s;
  const roadRe = /^(.+?)(大道|大街|[东南西北中]?路|街|巷|弄)/;
  while (rest) {
    const m = rest.match(roadRe);
    if (!m || m[0].length < 2) { parts.push(py(rest)); break; }
    const kind = m[2], base = m[1];
    const d = kind === '中路' ? 'Middle ' : kind.length === 2 && kind[1] === '路' ? DIR[kind[0]] + ' ' : '';
    const en = ROAD[kind] || 'Rd';
    parts.push(`${py(base)} ${d}${en}`.replace(/\s+/g, ' ').trim());
    rest = rest.slice(m[0].length);
  }
  v = parts.filter(Boolean).join(' / ') + (dir ? ' ' + dir : '') + (tail ? ' ' + tail : '');
  v = v.trim() || name;
  cache.set(name, v); return v;
}
export const _pinyinChars = ALL;
