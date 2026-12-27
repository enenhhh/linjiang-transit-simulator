// 脚本司机（CM 人工驾驶的规则型自动司机）：用于 node 检查脚本与截图工具快进。只通过 DriveSession 的司机接口操作（手柄级位 / 开关门 / 发车）。
// 速度跟踪：目标 = min(ATP 允许 − 6 km/h, 前方限速与停车点的 0.62 m/s² 制动曲线)；进站：按所需减速度选择 B1–B7，最后 1 m 内低速对标。

export function scriptDriver(S, opt = {}) {
  const aPlan = opt.aPlan ?? 0.62;
  let k = 0;
  return function step() {
    const t = S.train, d = t.dmi || {}, v = t.v;
    if (++k % 300 === 0) S.vigilance();          // 约每 10 s 按一次警惕按钮
    if (t.state !== 'run') return;
    const stop = t.path.stops[t.stopIdx];
    const D = stop ? stop.d - t.d : 1e9;
    const Dm = t.ma != null ? t.ma - t.d - 6 : 1e9;
    const Dt = Math.min(D, Dm);
    const vPerm = (d.vPermit ?? 40) / 3.6;
    let vAim = Math.max(0, vPerm - (opt.margin ?? 6) / 3.6);
    if (opt.vCap) vAim = Math.min(vAim, opt.vCap / 3.6);
    for (const T of t.prof.targets) { if (T.d <= t.d) continue; if (T.d - t.d > 2000) break; vAim = Math.min(vAim, Math.sqrt(Math.max(0, (T.v - 4 / 3.6) ** 2 + 2 * aPlan * Math.max(0, T.d - t.d - 25)))); }
    const vStopCurve = Math.sqrt(2 * aPlan * Math.max(0, Dt - 0.15));
    let n;
    if (Dt < 1.2 && v < 0.6) n = Dt > 0.25 ? (v < 0.25 ? 1 : 0) : -3;
    else if (v >= vStopCurve - 0.4 && Dt < 1500) {
      const aReq = v * v / (2 * Math.max(0.05, Dt - 0.15));
      if (v < 0.4 && Dt > 1.2) n = 1;
      else n = -Math.max(1, Math.min(7, Math.ceil(aReq / (1 / 7) - 0.15)));
      if (aReq < 0.08 && v > 0.5) n = 0;
    } else {
      const err = Math.min(vAim, vStopCurve) - v;
      n = err > 2 ? 4 : err > 0.8 ? 2 : err > 0.2 ? 1 : err > -0.3 ? 0 : -Math.min(7, Math.ceil(-err * 2.5));
    }
    S.setNotch(n);
  };
}

/** 站停处理：开门（门使能侧）→ 等上下客 / 计划发车 → 关门 → 门锁闭后发车。返回当前阶段 */
export function stationStep(S, o = {}) {
  const t = S.train;
  if (t.state === 'run') return 'run';
  const st = t.path.stops[t.stopIdx];
  if (st.terminal && t.alightLeft < 0.5 && t.doors.closedLocked && t.tState > 5 && S.phase === 'terminal') return 'terminal';
  if (!t.doors.anyOpen && !t.doors.closedLocked) return 'moving';
  const key = S.openKey();
  if (t.doors.closedLocked && S._apOpened !== key) {
    if (t.dmi && t.dmi.doorEnable && (t.dmi.doorEnable.left || t.dmi.doorEnable.right)) { S.doorOpen(t.dmi.doorEnable.left ? 'left' : 'right'); S._apOpened = key; }
    return 'open';
  }
  if (t.doors.anyOpen) {
    const r = S.curRow, ready = t.alightLeft < 0.5 && (t.boardLeft < 0.5 || t.tState > 28) && t.tState > (o.minDwell ?? 12) && (st.terminal || !r || r.planDep == null || S.ops.time > r.planDep - 8 || o.noWait);
    if (ready) S.doorClose();
    return 'dwell';
  }
  if (t.doors.closedLocked && S._apOpened === key && !st.terminal) {
    if (S.mode === 'ATO') { S.setNotch(0); S.atoStart(); }
    else S.setNotch(2);
    return 'depart';
  }
  return 'wait';
}

/** 出车检查：方向手柄向前 + 确认模式，推进到检查完成 */
export function prepare(S, dt = 1 / 30, hour) {
  for (let i = 0; i < 4 && S.reverser !== 1; i++) S.reverserCycle();
  S.ack();
  for (let i = 0; i < 400 && !S.prep.done; i++) S.update(dt, hour != null ? { timeOfDay: hour } : {});
  return S.prep.done;
}
