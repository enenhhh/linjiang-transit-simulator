// 路上司机的个体差异。全部数值为本游戏的调校，不是实车参数或驾驶建议。
// “司机”在车辆生成时抽取一次；同一辆车在停车、跨路口、折返时都不重新抽签。
import { BUS_RIDE_DYNAMICS } from './bus_ride_dynamics.js';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const digit = value => Number.isInteger(value) && value >= 1 && value <= 10;
const level = d => (d - 1) / 9;
const code = d => (d.pace - 1) * 100 + (d.lane - 1) * 10 + d.horn - 1;

function mix(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

// 五个节奏倾向有重叠，同档司机的油刹也不相同。随机模式保留全部 1–10 级。
const paceBands = Object.freeze({
  slow: [1, 3], gentle: [2, 5], normal: [4, 7], brisk: [6, 9], extreme: [8, 10],
});

// 自动档保留 1–10 级。基础均匀抽样中 1–5 级的 60% 平移至 6–10 级。
// 用固定种子独立抽取，不改变手选档位，也不消耗车流随机数。
export function autoPace(pace, seed) {
  return pace <= 5 && mix(seed ^ 0x31415926) / 4294967296 < .6 ? pace + 5 : pace;
}

// 一副打乱的 10×10×10 牌。避免同屏车辆碰巧拿到相同组合；不消耗车流或乘客的随机数。
export class DriverDeck {
  constructor(seed) {
    this.seed = mix(seed); this.cursor = 0;
    this.held = new Uint16Array(1000); this.issued = new WeakMap();
    this.cards = Uint16Array.from({length:1000}, (_, i) => i);
    for (let i = 999; i > 0; i--) {
      const j = mix(this.seed + i) % (i + 1), a = this.cards[i];
      this.cards[i] = this.cards[j]; this.cards[j] = a;
    }
  }
  take(vehicle, mode = 'auto', overrides) {
    this.release(vehicle);
    const p = overrides?.pace, l = overrides?.lane, h = overrides?.horn;
    const fixed = digit(p) && digit(l) && digit(h);
    const band = Object.hasOwn(paceBands, mode) ? paceBands[mode] : null;
    let style;
    // 组合接近用尽时再遍历原始牌组，确保仍可补齐全部 1000 种。
    for (let i = 0; i < 2000; i++) {
      const k = this.cards[this.cursor++ % 1000], pace = 1 + Math.floor(k / 100);
      const biased = band ? band[0] + Math.round((band[1] - band[0]) * level(pace)) :
        i<1000 && mode==='auto' ? autoPace(pace,this.seed+k) : pace;
      style = {pace:digit(p)?p:biased, lane:digit(l)?l:1+Math.floor(k/10)%10, horn:digit(h)?h:1+k%10};
      if (fixed || !this.held[code(style)]) break;
    }
    const key = code(style);
    this.held[key]++; this.issued.set(vehicle, key);
    vehicle.driverStyle = Object.freeze(style);
    // 对相同档位、不同司机保留细小独立差异。油刹不依赖鸣笛档位，反过来也一样。
    const salt = mix(this.seed + (parseInt(String(vehicle.id).replace(/^(?:ai|bus)/, ''), 10) || 0));
    const noise = i => mix(salt + i) / 4294967296 - .5;
    const horn = level(style.horn), lane = level(style.lane), pace = level(style.pace);
    vehicle.driver = {
      pace, lane, horn, tier:band?mode:'auto',
      // Response horizon (s) and initial driveline take-up, sampled once per driver.
      previewTime: .95+.48*(1-pace)+.18*noise(12),
      takeUp: .63+.19*pace+.10*noise(13),
      take: noise(1), brake: noise(2), space: noise(3),
      laneTime: 2.95 - .83 * lane + .2 * noise(4),
      signalTime: 1.35 - .6 * lane + .14 * noise(5),
      headway: 1.1 - .38 * lane,
      patience: 8.6 - 6.1 * horn + .5 * noise(6),
      hornDelay: 3.3 - 2.5 * horn, hornCool: 26 - 17 * horn + 1.5 * noise(7),
      hornSound: Object.freeze({
        pitch: (vehicle.type === 'bus' ? .81 : vehicle.kind === 'truck' ? .72 : 1.03) + noise(8) * .13,
        duration: .17 + .27 * horn + noise(9) * .04, double: style.horn >= 8,
      }),
      coast: .15 + .13 * (1 - pace) + .035 * noise(10),
      lightSeed: mix(salt + 11),
    };
    return vehicle.driver;
  }
  release(vehicle) {
    const k = this.issued.get(vehicle);
    if (k === undefined) return;
    this.issued.delete(vehicle); this.held[k]--;
  }
}

export function tuneBusDriver(b) {
  const D = b.driver, p = D.pace;
  const trim = BUS_RIDE_DYNAMICS[b.typeKey] || BUS_RIDE_DYNAMICS.b12;
  b.speedFactor = clamp(.8 + .205 * p + D.take * .024, .79, 1);
  b.turnV = 4.7 + p * 1.56 + D.brake * .2;
  b.stopDecel = 1.03 + .56 * p + .12 * D.brake;
  b.P = { ...b.P,
    a: trim.accel * (.49 + .48 * p + .063 * D.take),
    b: 1.29 + .61 * p + .105 * D.brake,
    T: 2.08 - .53 * p + .16 * D.space, s0: 3.32 - .6 * p + D.space * .22,
    jUp: .94 + .83 * p + .16 * D.take, jDn: 1.37 + .94 * p + .21 * D.brake,
    honk: D.patience, smoothGap: true,
  };
  // 城市一般车辆仅保留旧档名作兼容标记。驾驶逻辑不再读取这些档名。
  b.efficiency = p < .2 ? 'low' : p < .53 ? 'medium' : p < .88 ? 'high' : 'extreme';
  b.pers = p < .3 ? 'calm' : p > .75 ? 'aggressive' : 'normal';
}

export function tuneCarDriver(a) {
  const D = a.driver, P = a.P, p = D.pace;
  P.a *= .77 + .45 * p; P.b *= .85 + .29 * p;
  P.T *= 1.21 - .32 * p; P.s0 *= 1.08 - .12 * p;
  P.v0 = Math.min(1, P.v0 * (.88 + .14 * p));
  P.jUp *= .78 + .44 * p; P.jDn *= .81 + .4 * p;
  P.p = .54 - .33 * D.lane; P.th = .54 - .42 * D.lane;
  P.cool = 16 - 10 * D.lane; P.honk = D.patience; P.smoothGap = true;
}

// 只给真正停过红灯的车抽一次反应时间。用司机、进口道、停车次数派生，
// 不按帧掷骰子，不污染车流随机数。后排看前车动身，不能全队同时松刹车。
// 返回可否在停止线前少留一点停车余量。负延迟绝不代表红灯放行。
export function signalStart(a, now, node, edge, d, color, redSeconds, lead) {
  let q = a._lightWait;
  if (!a.driver || d < 0 || d > 60 || a.v > .85 || (color !== 'red' && color !== 'green')) {
    if (q) a._lightWait = null;
    return false;
  }
  if (q && (q.node !== node || q.edge !== edge || (color === 'red' && q.greenAt != null))) {
    a._lightWait = q = null;
  }
  if (color === 'red') {
    if (!q && a.v < .02) {
      const head = d <= 3.5 && (!lead.obj || lead.gap > Math.max(5, d + 2));
      if (!head && !(lead.obj && lead.v < .15 && lead.gap < 9 && lead.obj.kind !== 'ped' &&
          lead.obj.kind !== 'bike' && !lead.obj.ref?.ped && Math.cos(lead.obj.h - a.h) > .9)) return false;
      const D = a.driver, visit = a._lightVisits = (a._lightVisits || 0) + 1;
      const salt = mix(D.lightSeed ^ Math.imul(node + 1, 0x85ebca6b) ^ Math.imul(edge + 1, 0x27d4eb2d) ^ visit);
      const draw = salt / 4294967296, spread = mix(salt + 1) / 4294967296;
      const delay = !head ? .12 + .18 * (1 - D.pace) + .2 * spread :
        draw > .92 - .2 * D.pace ? -(.76 + .24 * spread) :
        // 少量慢反应保留差异；头车不再凭空多等两三秒。跟车/路权仍独立约束。
        draw < .08 - .04 * D.pace ? 1.20 + .48 * spread + .12 * (1 - D.pace) :
        .30 + .35 * (1 - D.pace) + .45 * spread;
      a._lightWait = q = { node, edge, head, delay, greenAt:null, readyAt:null, clearSince:null,
        noticedIn:.22 + .21 * spread, prompted:false, lastClear:-Infinity };
    }
    return !!q && q.delay < 0 && redSeconds > 0 && redSeconds <= -q.delay &&
      d > .4 && (!lead.obj || lead.gap > Math.max(5, d + 2));
  }
  if (!q) return false;
  if (q.greenAt == null) q.greenAt = now;
  // 队尾只在这里多等自身的反应时间。前车消失、队列转移或久等时，交回原跟车器。
  if (q.readyAt == null && (q.head || !lead.obj || lead.v >= .12 || lead.gap > 9 || now - q.greenAt > 4)) {
    q.readyAt = now + Math.max(0, q.delay);
  }
  if ((q.readyAt != null && now >= q.readyAt) || a.v > .08) a._lightWait = null;
  return false;
}

// 只拦截给油，不覆盖任何让行/刹车。记录“目前只因反应慢而没动”的窗口，
// 这样喇叭不会去催礼让行人、前面堵车、未获路权或正在上下客的司机。
export function holdForStart(a, now, acc, clear) {
  const q = a._lightWait;
  if (q?.greenAt == null) return acc;
  if (q.head && clear && acc > .05) {
    q.clearSince ??= now;
    q.lastClear = now;
  } else q.clearSince = null;
  return Math.min(0, acc);
}

// 避免只按“当前车速 × 4.5 秒”探测：车速高、舒适减速度低时所需距离随速度平方增加。
export function followLook(v, P) {
  return clamp(18 + v * (P.T + 1.15) + v * v / (2 * Math.max(1.1, P.b)), 40, 156);
}

// 队列蠕行没有强制给油的速度门槛。以速度差消除追赶，以净距误差缓慢修正位置。
// 前车起步时正速度差会自然带动本车；一旦同速且车距合适，目标加速度正好为零。
// 急迫情况下保留更强的 IDM 制动。随速度、净距连续淡出，不在 2.5 m/s 不断换挡。
export function queueResponse(acc, vehicle, lead) {
  if (!lead.obj || lead.gap > 20 || Math.max(vehicle.v, lead.v) > 5.5) return acc;
  const v = vehicle.v, u = Math.max(0, lead.v), P = vehicle.P;
  const desired = P.s0 * (.86 + .14 * Math.min(1, u / 3)) + u * P.T * (.5 + .5 * u / 9);
  const gapError = lead.gap - desired;
  // 队尾停住后脚刹定住，不以每秒几厘米无限爬近。前车一动又立即解除。
  if (u < .02 && gapError < .42 && v < .6) return v > 0 ? Math.min(-.30, acc) : 0;
  const dv = u - v;
  const blend = clamp((5.5 - Math.max(v, u)) * .5, 0, 1) * clamp((20 - lead.gap) / 7, 0, 1);
  const correction = gapError * (.18 + .055 * vehicle.driver.pace) + dv * .98;
  const response = Math.min(P.a, correction);
  if (lead.gap < P.s0 * .82 || (dv < -.9 && gapError < 1.5) || acc < -P.b) {
    return Math.min(acc, response);
  }
  return acc + (response - acc) * blend;
}

// 看见慢车/队尾就先收油；接近中的净距关系由 IDM 继续约束。距离不够时不削弱原有制动。
// 仅使用可见前车的信息，不预读未来轨迹，减速度不由驾驶节奏档单独决定。
export function anticipation(v, lead, vehicle, base = Infinity) {
  if (!lead.obj) return Infinity;
  const closing = v - lead.v;
  // 仅公交主车道低速跟队提前引入预判。旧启用区内保留完整预判；
  // 过渡段只收紧既有指令，绝不混合掉更强的 IDM / 队尾约束。
  const r = lead.obj.ref;
  const low = vehicle.type === 'bus' && Number.isFinite(base) && v < 5.5 &&
    r?.type === 'car' && r.mode === 'lane' && !r.lc && !r.bike && r.e?.id === vehicle.roadEdge &&
    Math.cos(lead.obj.h - vehicle.h) > .98;
  if (!low && (v <= 2 || closing < .6)) return Infinity;
  if (low && (v <= 1.45 || closing <= 0)) return Infinity;
  const P = vehicle.P, d = Math.max(0, lead.gap), D = vehicle.driver;
  const forward = Math.min(3.4, Math.max(0, -(lead.obj.acc || 0)));
  const dv = closing + Math.min(lead.v, forward * .85);
  const catchDist = dv * dv / (2 * Math.max(1, P.b * .9));
  const comfy = P.s0 + v * P.T + catchDist + dv * (1.12 + .36 * (1 - D.pace));
  const edge = comfy + .8 * closing;
  if (d > edge + (low ? 1.5 : 0)) return Infinity;
  if (!low && d > comfy) return -D.coast;
  const goalGap = P.s0 + lead.v * P.T;
  const matching = dv * dv / (2 * Math.max(1, d - goalGap));
  const k = clamp((comfy - d) / Math.max(2, .95 * dv), 0, 1);
  const cap = -Math.max(D.coast, matching * (.3 + .7 * k));
  if (!low) return cap;
  const smooth = x => { x = clamp(x,0,1); return x*x*(3-2*x); };
  const fade = smooth((5.5-v)/1.5);
  const weight = smooth((v-1.45)/.55) * smooth(1+(closing-.6)/(.6*fade)) * smooth(1+(edge-d)/(1.5*fade));
  const forecast = d > comfy ? -D.coast + (cap+D.coast)*smooth(1-(d-comfy)/(.45*fade)) : cap;
  return base + weight*Math.min(0,forecast-base);
}

// 限速、制动能力、真实灯色约束独立于预判。t 是按信号时间倍率折算后的秒数。
// 求一段匀减速滑行到转绿时刻的末速 u：剩余距离要够以舒适制动停车。
// (v+u)t/2 + u·lag + u²/(2b) = d。实际仍逐帧重算，不提前解除停止线约束。
export function approachRed(v, d, t, vehicle, brake, margin) {
  if (!(t > 0) || !(d > margin) || v < 2.6 || d > Math.max(47, v * 10)) return Infinity;
  const D = vehicle.driver;
  if (t > 11 || d > v * (t + 4.5) + 6) {
    // Coast before the stop envelope only when red is expected to persist.
    if(t<d/Math.max(v,1)-1.0)return Infinity;
    const stop=v*v/(2*brake)+margin;
    const coastZone=stop+v*(3.65+1.05*(1-D.pace)+.35*D.space)+4;
    return d < coastZone ? -D.coast : Infinity;
  }
  const lag = .42 + .24 * (1 - D.pace);
  const K = brake * (lag + t * .5);
  const end = Math.sqrt(K * K + 2 * brake * Math.max(0, d - margin - v * t * .5)) - K;
  // 灯越近越不该“补油追绿”。若红灯很长，正常停车，不以极低速爬行消磨时间。
  return Math.min(-D.coast, Math.max(-brake, (end - v) / Math.max(.4, t)));
}

// 先收油、再渐增制动、低速松刹。只在正常靠站/停车有余量时应用；突发情况不做舒适限幅。
export function plannedStop(v, distance, a, brake, P, coast) {
  if (distance <= .06) {
    // Ease the last centimetres only for a planned stop already almost at rest.
    // A late request, past marker or material approach speed retains R5F emergency demand.
    if(distance<-.06 || v>.4 || (distance>0 && v*v>2*brake*Math.max(.02,distance)))return v>0?-Math.max(.55,v*3):0;
    return v>0?-Math.max(.13,v*2.2):0;
  }
  // Close the last part of a planned stop with v ∝ distance^(2/3).
  // This gives braking proportional to sqrt(v), gradually releasing at standstill.
  // Keep the stronger kinematic/safety branch if there is insufficient room.
  if(v>0 && v<2.8 && distance<3.6 && (a<-.08 || v*v/(2*distance)>.55*brake)){
    const need=v*v/(2*distance);
    const release=1.32-.12*clamp(v/2.8,0,1);
    return -Math.min(5,Math.max(.10,need*release));
  }
  const lag = .43 + Math.max(0, a) / P.jDn * .66;
  const need = v * v / (2 * distance);
  const reserve = v * lag + .13;
  const stop = v * v / (2 * brake) + reserve;
  if (distance <= stop || (a < -.46 && distance < stop + v * 1.4)) {
    const taper = .88 + .17 * clamp(v / 3, 0, 1);
    return -Math.min(5, Math.max(.14, need * (need > brake * 1.25 ? 1 : taper)));
  }
  if (v > 3 && distance < stop + v * 1.35) return -coast;
  // 不让远处站点截断司机的起步曲线；控制近处停车点前的补油。
  return Math.min(P.a, Math.max(0, (Math.sqrt(2 * brake * distance) - v) * .68));
}
