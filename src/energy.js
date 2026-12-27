// 车载能量（修复轮 2 · S25）：纯逻辑，不依赖 three，可在 node 里测试。
// 以前“电量”只是装饰：从 90% 起算，把已耗电量设成电池容量的两倍车照样加速，显示值被钳在 0%。
// 现在：出车电量随时段变化；空调等辅助负载耗电；低电量报警 → 限功率 → 耗尽断牵引；无轨电车在线网下充电。
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * 车型用的是哪种能量。只决定仪表标签和提示文字，数值模型相同（都折算成 kWh）。
 * 机场大巴（drive: 'coach'）是带两挡变速箱的纯电动车，归 ev。
 */
export function energyKind(type = {}) {
  if (type.trolley) return 'trolley';
  const d = type.drive;
  if (d === 'hybrid') return 'hybrid';
  if (d === 'fcell') return 'h2';
  return 'ev';
}
export const ENERGY_LABEL = { ev: '电量', trolley: '车载电池', hybrid: '能量', h2: '氢量' };
export const ENERGY_EMPTY = { ev: '电量耗尽', trolley: '车载电池耗尽', hybrid: '燃料和电量耗尽', h2: '氢气耗尽' };

/**
 * 出车时的电量（0–1）。白班车清晨满电出场，跑到深夜剩四成；夜班车傍晚补过电。
 * 06:00 ≈ 95%，08:00 ≈ 89%，12:00 ≈ 76%，17:30 ≈ 59%，20:00 ≈ 51%，23:30 ≈ 40%。
 */
export function startSoc(tod = 8) {
  const h = ((+tod % 24) + 24) % 24;
  if (h < 5) return 0.85 - h * 0.05;
  return clamp(0.98 - (h - 5) / 19 * 0.6, 0.38, 0.98);
}

export const SOC_LOW = 0.15, SOC_LIMP = 0.08, LIMP_POWER = 0.35;

export class EnergyPack {
  /** type: BUS_TYPES 里的一项；tod: 出车时刻 */
  constructor(type = {}, tod = 8) {
    this.kind = energyKind(type);
    this.cap = type.battery || 300;                 // kWh
    this.soc0 = startSoc(tod);
    this.used = 0;                                  // 出车以来净消耗 kWh（回收、充电为负）
    this.auxScale = clamp((type.length || 12) / 12, 0.6, 1.6);   // 辅助负载按车长折算
    this.auxKW = 0; this.charging = false;
    this._last = 0;                                 // 上一次读到的物理层累计能耗
    this.level = 'ok';
  }
  get soc() { return clamp(this.soc0 - this.used / this.cap, 0, 1); }
  rebaseMeter() { this._last = 0; }
  get kWh() { return this.soc * this.cap; }
  /** 牵引可用功率系数：正常 1，低于 8% 限到 35%，耗尽为 0 */
  get powerScale() { const s = this.soc; return s <= 0 ? 0 : s < SOC_LIMP ? LIMP_POWER : 1; }

  /**
   * 每帧调用。physKWh：物理层的累计牵引能耗（BusPhysics.energyKWh，含回收）；
   * env：{ weather, timeOfDay, onWire(无轨电车搭着线), lights }。返回 level 是否变化。
   */
  step(dt, physKWh, env = {}) {
    const d = physKWh - this._last; this._last = physKWh;
    // 辅助负载：转向泵、气泵、控制器 3 kW；空调按天气和时段；灯光 0.6 kW
    const h = ((+(env.timeOfDay ?? 12) % 24) + 24) % 24, w = env.weather || 'clear';
    const ac = w === 'rain' || w === 'fog' ? 5 : (h >= 11 && h < 17 ? 9 : h >= 7 && h < 20 ? 6 : 4);
    this.auxKW = env.auxOn === false ? 0 : (3 + ac + (env.lights ? 0.6 : 0)) * this.auxScale;
    const aux = this.auxKW * dt / 3600;
    if (this.kind === 'trolley' && env.onWire) {
      // 搭着线：牵引和辅助都由线网供电，同时以 60 kW 给车载电池补电，补到 95% 为止
      this.charging = this.soc < 0.95;
      if (this.charging) this.used -= 60 * dt / 3600;
    } else { this.charging = false; this.used += d + aux; }
    const lim = (this.soc0 - 1) * this.cap;           // 充电 / 回收不会超过 100%
    if (this.used < lim) this.used = lim;
    const s = this.soc, prev = this.level;
    this.level = s <= 0 ? 'empty' : s < SOC_LIMP ? 'limp' : s < SOC_LOW ? 'low' : 'ok';
    return this.level !== prev;
  }
  /** 按最近的平均能耗估算续航（km）。kWhPerKm 缺省按 1.2 */
  rangeKm(kWhPerKm = 1.2) { return this.kWh / Math.max(0.3, kWhPerKm); }
}
