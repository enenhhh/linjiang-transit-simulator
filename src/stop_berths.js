// 公交站台泊位：同一物理站台按到队顺序分配前、后泊位，避免所有车瞄准同一点。
export function assignStopBerths(entries, stopS, { gap = 3.5, maxBerths = 3 } = {}) {
  const active = entries.filter(e => e && e.distance > -35 && e.distance < 110)
    .sort((a, b) => a.distance - b.distance || String(a.id).localeCompare(String(b.id)));
  const out = new Map(); let previous = null;
  for (let i = 0; i < active.length; i++) {
    const e = active[i];
    // 静止车辆的位置不能随前车离开或车号排序跳变。分区泊位若被占用，
    // 先沿车道等待，等车头能对准自己的候车区后才开门。
    const target = stopS + (e.offset || 0);
    const limit = previous ? previous.s - (previous.length + (e.length || 12)) * 0.5 - gap : Infinity;
    const s = e.parked ? stopS - e.distance : Math.min(target, limit);
    const assigned = { s, berth: i, queue: active.length };
    if (!e.parked && (i>=maxBerths||target-s>32||e.zoned&&target-s>1.4)) assigned.hold = true;
    out.set(e.id, assigned);
    previous = { s, length: e.length || 12 };
  }
  return out;
}
