// 修复轮 2 的逻辑测试：纯 node，不建城市、不渲染。`npm test` 会跑。
// 每条 check 对应分析报告里的一个编号；需要城市数据的几条（地铁运行周期、电量余量、车道序号方向）在 smoke.mjs 里。
const listeners = { add: 0, remove: 0 };
globalThis.window = globalThis.window || {
  addEventListener() { listeners.add++; }, removeEventListener() { listeners.remove++; },
};

const { Input, KB_PEDAL, BUS_KEYS } = await import('../src/input.js');
const { BusPhysics } = await import('../src/physics.js');
const { BUS_TYPES } = await import('../src/vehicles.js');
const { Scoring, RULES } = await import('../src/scoring.js');
const { EnergyPack, startSoc, energyKind, SOC_LOW, SOC_LIMP, LIMP_POWER } = await import('../src/energy.js');
const { headwayAt, effectiveHeadways, trainsNeeded, setupHeadway, metroDriveCap, METRO_MAX_TRAINS, METRO_CYCLE_S } = await import('../src/metro/headway.js');
const S = await import('../src/settings.js');
const { resolveGfx, viewScaleOf, GFX } = await import('../src/gfx.js');
const { busSpeedLimit, gaugeMaxFor } = await import('../src/game.js');
const { fmtDist } = await import('../src/ui.js');
const { fmtHM, periodName } = await import('../src/menu.js');

let fails = 0, n = 0;
const check = (id, name, ok, detail = '') => {
  n++;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id.padEnd(4)} ${name}${detail ? '  → ' + detail : ''}`);
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const f2 = (v) => +(+v).toFixed(2);

// ---------------------------------------------------------------- B01 倒挡联锁
{
  const I = new Input(null, {});
  const ev = [];
  I.on('gear', (g) => ev.push('gear:' + g)); I.on('gearDenied', (why) => ev.push('denied:' + why));
  let speed = 8;
  I.canShift = (from, to) => (to === 'R' && speed > 0.5 ? '停稳后再挂倒挡' : to === 'D' && speed < -0.5 ? '停稳后再挂前进挡' : true);
  I.trigger('gearToggle');
  check('B01', '行驶中按 R：挡位不变，只发 gearDenied', I.state.gear === 'D' && ev.length === 1 && ev[0].startsWith('denied:'), ev.join(','));
  I.trigger('gear', 'R');
  check('B01', '触屏直接点 R 同样被拦', I.state.gear === 'D' && ev.length === 2);
  I.trigger('gearN');
  check('B01', '空挡随时可挂', I.state.gear === 'N');
  I.trigger('gearN'); speed = 0;
  I.trigger('gearToggle');
  check('B01', '停稳后可以挂 R', I.state.gear === 'R' && ev[ev.length - 1] === 'gear:R');
  speed = -2; I.trigger('gearToggle');
  check('B01', '倒车中不能直接挂 D', I.state.gear === 'R');
  I.dispose();

  // 第二道：物理层在车还向前走时不给倒车牵引力
  const P = new BusPhysics(BUS_TYPES.b12); P.reset(0, 0, 0); P.speed = 6;
  for (let i = 0; i < 60; i++) P.step(1 / 60, { throttle: 1, gear: 'R' }, {});
  check('B01', '6 m/s 时挂着 R 踩油门：只滑行，不反向驱动', P.speed > 5.3, `1 秒后 ${f2(P.speed)} m/s`);
}

// ---------------------------------------------------------------- B11 监听器可移除
{
  const a0 = listeners.add, r0 = listeners.remove;
  const I = new Input(null, {}); const added = listeners.add - a0; I.dispose();
  check('B11', 'Input.dispose() 移除全部 window 监听（含 blur）', added === 3 && listeners.remove - r0 === 3, `挂 ${added} 个，移除 ${listeners.remove - r0} 个`);
}

// ---------------------------------------------------------------- D05 键盘踏板
{
  const I = new Input(null, {});
  const hold = (keys, t) => { I.keys.clear(); keys.forEach(k => I.keys.add(k)); for (let i = 0; i < t * 60; i++) I.update(1 / 60); return I.state; };
  I.kbBrake = KB_PEDAL.brake.normal;
  let s = hold(['KeyS'], 1.2);
  check('D05', '单按 S：常用制动行程', near(s.brake, KB_PEDAL.brake.normal, 0.02), `brake=${f2(s.brake)}`);
  s = hold(['KeyS', 'ShiftLeft'], 0.6);
  check('D05', 'S + Shift：踩到底', s.brake > 0.97, `brake=${f2(s.brake)}`);
  s = hold([], 0.3);
  check('D05', '松开回零', s.brake === 0 && s.throttle === 0);
  s = hold(['KeyW'], 1.2);
  check('D05', '单按 W：常用油门行程', near(s.throttle, KB_PEDAL.throttle, 0.02), `throttle=${f2(s.throttle)}`);
  s = hold(['KeyW', 'ShiftRight'], 0.6);
  check('D05', 'W + Shift：地板油', s.throttle > 0.97);
  I.dispose();

  // 各难度下，键盘常用制动的峰值减速度要低于“急刹车”扣分线；踩到底则超过（紧急制动本来就该不舒服）
  const peak = (type, load, brake, thr = 0) => {
    const P = new BusPhysics(type); P.reset(0, 0, 0); P.speed = thr ? 0 : 14; let m = 0;
    for (let i = 0; i < 60 * 6; i++) { P.step(1 / 60, { throttle: thr, brake, gear: 'D' }, { loadMass: load }); if (thr ? P.speed < 12 : P.speed > 0.8) m = Math.max(m, Math.abs(P.accel)); }
    return m;
  };
  let worst = { margin: Infinity };
  for (const diff of ['easy', 'normal', 'hard']) for (const k of Object.keys(BUS_TYPES)) for (const load of [0, 4200]) {
    const a = peak(BUS_TYPES[k], load, KB_PEDAL.brake[diff]), margin = RULES[diff].comfortA - a;
    if (margin < worst.margin) worst = { margin, diff, k, load, a };
  }
  check('D05', '键盘常用制动在所有车型、各难度下都不触发“急刹车”', worst.margin > 0.05, `最紧：${worst.diff} ${worst.k} 载荷 ${worst.load} kg，${f2(worst.a)} < ${RULES[worst.diff].comfortA}`);
  const full = peak(BUS_TYPES.b12, 0, 1);
  check('D05', '踩到底（Shift）是紧急制动，超过扣分线', full > RULES.easy.comfortA, `${f2(full)} m/s²`);
  let worstT = 0, wk = '';
  for (const k of Object.keys(BUS_TYPES)) { const a = peak(BUS_TYPES[k], 0, 0, KB_PEDAL.throttle); if (a > worstT) { worstT = a; wk = k; } }
  check('D05', '键盘常用油门空载起步不触发“急加速”（困难 2.7）', worstT < RULES.hard.comfortA, `最大 ${wk} ${f2(worstT)} m/s²`);
}

// ---------------------------------------------------------------- D08 手柄扳机是模拟量
{
  const { readGamepad } = await import('../src/input.js');
  const mk = (lt, rt) => ({ connected: true, id: 'test', axes: [0.5, 0, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 6 ? lt > 0 : i === 7 ? rt > 0 : false, value: i === 6 ? lt : i === 7 ? rt : 0 })) });
  const nav = { getGamepads: () => [mk(0.2, 0.9)] };
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  const p = readGamepad();
  check('D08', '手柄扳机取模拟量（轻扣 0.2 不再被当成 0.5）', p && near(p.lt, 0.2, 0.001) && near(p.rt, 0.9, 0.001), p ? `lt=${p.lt} rt=${p.rt}` : 'null');
  const I = new Input(null, {}); I.pollPad(1 / 60); for (let i = 0; i < 60; i++) I.update(1 / 60);
  check('D08', '公交 Input 读手柄：扳机 → 踏板，摇杆 → 转向', near(I.state.brake, 0.2, 0.02) && near(I.state.throttle, 0.9, 0.02) && I.state.steer > 0.1 && I.state.source === 'gamepad', `brake=${f2(I.state.brake)} thr=${f2(I.state.throttle)} steer=${f2(I.state.steer)}`);
  I.dispose();
  if (old) Object.defineProperty(globalThis, 'navigator', old); else delete globalThis.navigator;
}

// ---------------------------------------------------------------- D07 键位：倒车影像、缩放、帮助
check('D07', '键盘有倒车影像（B）和帮助（F1）键位', BUS_KEYS.KeyB === 'rearCam' && BUS_KEYS.F1 === 'help');

// ---------------------------------------------------------------- S27 手刹 / 倒车限速
{
  const P = new BusPhysics(BUS_TYPES.b12); P.reset(0, 0, 0);
  for (let i = 0; i < 60 * 20; i++) P.step(1 / 60, { throttle: 1, gear: 'R' }, {});
  check('S27', '12 米车倒车限速约 12 km/h', P.speed < -3.2 && P.speed >= -3.55, `${f2(-P.speed * 3.6)} km/h`);
  const H = new BusPhysics(BUS_TYPES.b12); H.reset(0, 0, 0); H.speed = 10; let t = 0;
  while (H.speed > 0.1 && t < 20) { H.step(1 / 60, { handbrake: true, gear: 'N' }, {}); t += 1 / 60; }
  check('S27', '手刹（应急制动）减速度 2.5–3.8 m/s²', 10 / t > 2.5 && 10 / t < 3.8, `${f2(10 / t)} m/s²`);
  check('S27', '车型参数可覆盖', new BusPhysics({ ...BUS_TYPES.b12, handbrakeDecel: 4, reverseMaxSpeed: 2 }).handbrakeDecel === 4);
}

// ---------------------------------------------------------------- S28 评分
{
  const seen = []; const sc = new Scoring('normal', (t, p, kind) => seen.push([t, p, kind]));
  const g0 = sc.reward('平稳进站', 2);
  check('S28', '满分时加分不生效，分数不超过 100', g0 === 0 && sc.score === 100 && seen[0][1] === 0 && seen[0][2] === 'reward');
  sc.penalize('x', '测试扣分', 5, 0);
  const g1 = sc.reward('平稳进站', 2), g2 = sc.reward('平稳进站', 10);
  check('S28', '加分只补回扣掉的分，补到 100 为止', g1 === 2 && g2 === 3 && sc.score === 100, `+${g1} +${g2} → ${sc.score}`);
  check('S28', '回调带类型（warn / reward / penalty）', seen.some(x => x[2] === 'penalty') && seen.some(x => x[2] === 'reward'));
}

// ---------------------------------------------------------------- S25 电量
{
  check('S25', '出车电量随时段变化', near(startSoc(6), 0.948, 0.002) && near(startSoc(8), 0.885, 0.002) && near(startSoc(23.5), 0.396, 0.002) && startSoc(2) > 0.7, [6, 8, 12, 17.5, 20, 23.5].map(h => Math.round(startSoc(h) * 100) + '%').join(' '));
  const E = new EnergyPack(BUS_TYPES.b12, 8);
  const soc0 = E.soc;
  E.step(3600, 0, { weather: 'clear', timeOfDay: 12 });
  check('S25', '停着不动也耗电（空调等辅助负载）', E.soc < soc0 && near(E.auxKW, 12, 0.1), `一小时 ${f2((soc0 - E.soc) * E.cap)} kWh`);
  const L = new EnergyPack(BUS_TYPES.b8, 8); const events = [];
  let phys = 0;
  for (let i = 0; i < 4000 && L.level !== 'empty'; i++) { phys += 0.05; if (L.step(1, phys, {})) events.push(L.level + '@' + Math.round(L.soc * 100)); }
  check('S25', '15% 报警 → 8% 限功率 → 0% 断牵引', events.join(',').startsWith('low@1') && events.some(e => e.startsWith('limp@')) && events[events.length - 1] === 'empty@0', events.join(' → '));
  const M = new EnergyPack(BUS_TYPES.b8, 8); M.used = (M.soc0 - 0.05) * M.cap;
  check('S25', '限功率系数', M.powerScale === LIMP_POWER && new EnergyPack(BUS_TYPES.b8, 8).powerScale === 1 && SOC_LOW === 0.15 && SOC_LIMP === 0.08);
  M.used = M.soc0 * M.cap + 5;
  check('S25', '耗尽：电量 0、功率系数 0（以前车照常加速）', M.soc === 0 && M.powerScale === 0);
  // 功率系数真的作用到牵引力上
  const run = (scale) => { const P = new BusPhysics(BUS_TYPES.b12); P.reset(0, 0, 0); for (let i = 0; i < 300; i++) P.step(1 / 60, { throttle: 1, gear: 'D' }, { powerScale: scale }); return P.speed; };
  const v1 = run(1), v35 = run(LIMP_POWER), v0 = run(0);
  check('S25', '物理层按功率系数出力', v0 === 0 && v35 < v1 * 0.6 && v35 > 1, `5 秒后车速：正常 ${f2(v1)}、限功率 ${f2(v35)}、耗尽 ${f2(v0)} m/s`);
  const T = new EnergyPack(BUS_TYPES.t12, 20); const s0 = T.soc;
  T.step(600, 3, { onWire: true });
  check('S25', '无轨电车搭着线：不耗车载电池，反而充电', T.soc > s0 && T.charging, `${Math.round(s0 * 100)}% → ${Math.round(T.soc * 100)}%`);
  T.step(600, 6, { onWire: false });
  check('S25', '脱线后用车载电池', !T.charging && T.used > -10 + 2.9);
  check('S25', '仪表标签按能量类型', energyKind(BUS_TYPES.b12) === 'ev' && energyKind(BUS_TYPES.t12) === 'trolley' && energyKind(BUS_TYPES.b10) === 'hybrid' && energyKind(BUS_TYPES.h12) === 'h2' && energyKind(BUS_TYPES.c12) === 'ev');
}

// ---------------------------------------------------------------- S32 / U13 限速与量程
{
  check('S32', '快速路限速 100 / 120：公交按 80 考核，机场大巴按 100', busSpeedLimit(120, BUS_TYPES.b12) === 80 && busSpeedLimit(100, BUS_TYPES.b18) === 80 && busSpeedLimit(120, BUS_TYPES.c12) === 100 && busSpeedLimit(60, BUS_TYPES.c12) === 60 && busSpeedLimit(40, BUS_TYPES.b12) === 40);
  check('U13', '速度表量程跟车型走', gaugeMaxFor(BUS_TYPES.t12) === 80 && gaugeMaxFor(BUS_TYPES.b12) === 80 && gaugeMaxFor(BUS_TYPES.e12) === 100 && gaugeMaxFor(BUS_TYPES.c12) === 120, Object.keys(BUS_TYPES).map(k => k + ':' + gaugeMaxFor(BUS_TYPES[k])).join(' '));
  check('U13', '距离跟着单位换（英制：英尺 / 英里）', fmtDist(26).join('') === '25m' && fmtDist(1234).join('') === '1.2km' && fmtDist(50, true).join('') === '160ft' && fmtDist(100, true).join('') === '350ft' && fmtDist(3000, true).join('') === '1.9mi' && fmtDist(480, false, false).join('') === '480米', [fmtDist(26), fmtDist(1234), fmtDist(50, true), fmtDist(100, true), fmtDist(3000, true)].map(x => x.join('')).join(' '));
}

// ---------------------------------------------------------------- B08 功率读数用实际功率
{
  const P = new BusPhysics(BUS_TYPES.b18); P.reset(0, 0, 0); let peakKw = 0;
  for (let i = 0; i < 60 * 12; i++) { P.step(1 / 60, { throttle: 1, gear: 'D' }, {}); peakKw = Math.max(peakKw, P.driveForce * P.speed / 1000); }
  check('B08', '18 米车全油门时牵引功率超过 200 kW（以前读数封顶 200）', peakKw > 200 && peakKw <= BUS_TYPES.b18.maxPowerKW * 1.02, `峰值 ${Math.round(peakKw)} kW，额定 ${BUS_TYPES.b18.maxPowerKW}`);
  const Q = new BusPhysics(BUS_TYPES.b8); Q.reset(0, 0, 0); let pk = 0;
  for (let i = 0; i < 60 * 12; i++) { Q.step(1 / 60, { throttle: 1, gear: 'D' }, {}); pk = Math.max(pk, Q.driveForce * Q.speed / 1000); }
  check('B08', '8 米车峰值不超过它自己的 180 kW', pk <= 181 && pk > 120, `峰值 ${Math.round(pk)} kW`);
}

// ---------------------------------------------------------------- B03 / S15 地铁间隔
{
  const need = (h) => trainsNeeded(METRO_CYCLE_S, h);
  check('S15', '列车上限 ≥ 早高峰全网所需', METRO_MAX_TRAINS >= need(8) && need(8) > 50, `早高峰 ${need(8)} 列，平峰 ${need(11)}，夜间 ${need(22.8)}`);
  const pk = effectiveHeadways(METRO_CYCLE_S, METRO_MAX_TRAINS, 8), old = effectiveHeadways(METRO_CYCLE_S, 50, 8);
  let okNominal = true; for (const [id, hw] of pk) if (hw > headwayAt(8, id) * 1.08) okNominal = false;
  check('B03', '按运营上限，各线早高峰有效间隔 = 名义间隔（偏差 8% 内）', okNominal, [...pk].map(([id, hw]) => `${id}号线 ${f2(hw / 60)}`).join('，') + ' 分');
  check('B03', '上限 50 时间隔确实被拉长（复现原问题）', old.get(1) > headwayAt(8, 1) * 1.25, `1 号线 ${f2(old.get(1) / 60)} 分，名义 ${headwayAt(8, 1) / 60} 分`);
  check('B03', '设置页显示值与运营层同一函数', setupHeadway(1, 8, METRO_MAX_TRAINS) === pk.get(1) && setupHeadway(3, 22.8, metroDriveCap('night')) === effectiveHeadways(METRO_CYCLE_S, metroDriveCap('night'), 22.8).get(3));
  check('S15', '夜间上限覆盖全网', need(22.8) <= metroDriveCap('night') && metroDriveCap('peak') === METRO_MAX_TRAINS);
}

// ---------------------------------------------------------------- U06 视距
{
  const base = resolveGfx('medium', { viewScale: 1 }), lo = resolveGfx('medium', { viewScale: 0.5 }), hi = resolveGfx('medium', { viewScale: 1.5 });
  check('U06', '视距倍率同时作用于建筑细节半径、远裁面、车辆显示距离', lo.near < base.near && base.near < hi.near && lo.viewDist < base.viewDist && base.viewDist < hi.viewDist && lo.vehView < base.vehView && base.vehView < hi.vehView && base.near === GFX.medium.near && base.viewDist === GFX.medium.viewDist,
    `50%: ${lo.near}/${lo.viewDist}/${lo.vehView}  100%: ${base.near}/${base.viewDist}/${base.vehView}  150%: ${hi.near}/${hi.viewDist}/${hi.vehView}`);
  check('U06', '非法值回落到 100%', viewScaleOf({}) === 1 && viewScaleOf({ viewScale: 9 }) === 1.5 && viewScaleOf({ viewScale: 'x' }) === 1);
}

// ---------------------------------------------------------------- 设置：U05 / U09 / D01 / D02 及旧存档迁移
{
  const keep = JSON.stringify(S.settings);
  S.mergeStored({ rev: 10, viewDistance: 900, controlMode: 'keyboard', quality: 'low', bogus: 1 }, { lineId: 3, period: 'night' });
  check('U06', '旧存档的视距米数 → 倍率（900 m → 150%）', S.settings.viewScale === 1.5 && !('viewDistance' in S.settings) && !('bogus' in S.settings));
  check('D01', '旧存档里等于旧默认值的 controlMode → 自动', S.settings.controlMode === 'auto');
  check('U09', '旧的 bussim.metro.v1 并入主设置', S.settings.metro.lineId === 3 && S.settings.metro.period === 'night' && S.settings.metro.mode === 'CM');
  S.mergeStored({ rev: 10, controlMode: 'touch' });
  check('D01', '玩家自己选的 controlMode 保留', S.settings.controlMode === 'touch');
  check('D01', 'useTouchUI：touch → 是；keyboard → 否；auto → 看设备（node 里不是手机）', S.useTouchUI({ controlMode: 'touch' }) && !S.useTouchUI({ controlMode: 'keyboard' }) && S.useTouchUI({ controlMode: 'auto' }) === S.IS_MOBILE && S.IS_MOBILE === false);
  S.settings.busByLine = { 5: 'b18' }; S.settings.volMaster = 0.1; S.settings.metro.lineId = 4;
  const changed = S.resetSettings();
  check('U05', '恢复默认：返回改动的键，地铁配置和车型记录一并清掉', changed.includes('volMaster') && changed.includes('busByLine') && changed.includes('metro') && changed.includes('controlMode') && S.settings.volMaster === S.defaults.volMaster && Object.keys(S.settings.busByLine).length === 0 && S.settings.metro.lineId === 1, changed.join(','));
  S.settings.metro.lineId = 2;
  check('U05', '恢复出来的是副本，改它不会污染默认值', S.defaults.metro.lineId === 1 && S.METRO_DEFAULTS.lineId === 1);
  S.mergeStored(JSON.parse(keep));
}

// ---------------------------------------------------------------- U08 时间表达
check('U08', '任意时刻都能显示成 HH:MM + 时段名', fmtHM(9.5) === '09:30' && fmtHM(23.5) === '23:30' && fmtHM(0) === '00:00' && periodName(8) === '早高峰' && periodName(9.5) === '上午' && periodName(17.5) === '晚高峰' && periodName(23.5) === '深夜');

console.log(`\nround2: ${n - fails} / ${n} 通过`);
process.exit(fails ? 1 : 0);
