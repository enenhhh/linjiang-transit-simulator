// 站厅导向是静态建筑标识，不依赖玩家是否开启导航。h 是乘客走向正面的航向，
// 反面按 h+π 重新投影；出口只按它接入的闸机、通道口分组，不按地面亭方位猜。
import { frameOf } from './render_util.js';
import { entranceShafts, gateLinePlan, hallColumns } from './entrance_clearance.js';

const PI = Math.PI;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const face = (routes, dir, title = '出口') => {
  const groups = [];
  for (const r of routes) {
    const arrow = dir(r);
    let g = groups.find(g => g.arrow === arrow);
    if (!g) groups.push(g = { arrow, labels: [] });
    g.labels.push(r.displayLabel || r.label);
  }
  const order = ['left', 'up', 'back', 'right'];
  groups.sort((a, b) => order.indexOf(a.arrow) - order.indexOf(b.arrow));
  return { title, groups };
};
const onward = (routes, title) => face(routes, () => 'up', title);
const train = (lineId, title = '进站') => ({ lineId, title });
const side = v => v > 0 ? 'right' : 'left';
function heading(h, dx, dz) {
  const forward = dx * Math.sin(h) + dz * Math.cos(h);
  const right = -dx * Math.cos(h) + dz * Math.sin(h);
  return Math.abs(right) > Math.abs(forward) ? side(right) : forward > 0 ? 'up' : 'back';
}

// 梯口/通道口朝向取实际连接点；高架塔用二层门洞而不是地面塔心。
// gate 为 walk.entranceGateGeom()，towers 取自同一批 towerPlan，避免绘制和碰撞分叉。
function destinations(st, halls, gate, towers) {
  return st.entrances.filter(e => !e.closed).map(e => {
    const hall = halls.get(e.joins?.lineId ?? st.lines[0]), { F, c } = hall;
    const direct = !!e.joins?.paid;
    let x, z, h, kind;
    if (e.kind === 'tower') {
      const { T } = towers.find(t => t.E === e);
      [x, z] = T.F.P(T.a1 + 3.0, (T.doorIn[0] + T.doorIn[1]) / 2);
      h = T.F.h + PI; kind = 'tower';
    } else if (e.joins.inside) {
      const K = frameOf(e.kiosk.x, e.kiosk.z, e.kiosk.h);
      [x, z] = K.P(gate.a, 0); h = K.h; kind = direct ? 'direct' : 'stair';
    } else {
      const q = F.L(e.passage.at(-1).x, e.passage.at(-1).z);
      // 共用一处侧墙洞口的折线可能朝不同方向分岔，入口牌必须正对站厅。
      const endWall = Math.abs(q.u) > c.u1 - 3;
      const u = endWall ? Math.sign(q.u) * (c.u1 - 1.2) : q.u;
      const v = endWall ? q.v : Math.sign(q.v) * (c.v1 - 1.2);
      [x, z] = F.P(u, v); h = F.h + (endWall ? (u > 0 ? 0 : PI) : -Math.sign(v) * PI / 2);
      kind = 'passage';
    }
    const { u, v } = F.L(x, z);
    const end = e.joins?.end ?? (Math.sign(u) || 1);
    // 付费区的第一目标是正确的闸机。独立闸机前留出约 1.5 m 的绕行空间。
    const [gx, gz] = direct ? [x - Math.sin(h) * 1.5, z - Math.cos(h) * 1.5] : F.P(end * c.paid.u1, 0);
    const xfer=st.streetTransfer?.label===e.label ? ' · 出站换乘'+st.streetTransfer.line+'号线' : '';
    return { passage: e.passage, label: e.label, displayLabel:e.label+xfer, lineId: c.lineId, end, x, z, h, u, v, direct, kind, gx, gz };
  });
}

export function hallWayfinding(st, gate, towers = []) {
  const boards = [], halls = new Map(st.concourses.map(c => [c.lineId, { c, F: frameOf(c.center.x, c.center.z, c.h) }]));
  const routes = destinations(st, halls, gate, towers), elevated = st.kind === 'elevated';
  const shafts = elevated ? [] : entranceShafts(st);
  const forbidden = [];
  const block = (F, u0, u1, v0, v1) => forbidden.push({ F, u0, u1, v0, v1 });
  for (const v of st.vertical) if (v.type === 'elevator' && v.purpose === 'platform') {
    const { F } = halls.get(v.lineId), p = F.L(v.from.x, v.from.z);
    block(F, p.u - 1.4, p.u + 1.4, p.v - 1.4, p.v + 1.4);
  }
  for (const e of st.entrances) if (e.kiosk && !e.closed) {
    block(frameOf(e.kiosk.x, e.kiosk.z, e.kiosk.h), gate.a1 - .1, -4.2, -2.45, 2.45);
  }
  for (const { c, F } of halls.values()) {
    if (elevated) {
      for (const p of st.platforms) for (const o of p.openings) block(F, o.u0, o.u1, o.v0, o.v1);
    } else {
      // 与站厅立柱同一排布；即使某根柱因开孔被裁掉，也宁愿让吊牌稍稍错位。
      for (const u of hallColumns(c)) {
        for (const v of [-3.6, 3.6]) block(F, u - .48, u + .48, v - .48, v + .48);
      }
    }
  }
  // 竖井、柱和另一条线的牌子不能穿过牌面。只在建站时检查，无逐帧开销。
  function clear(x, z, h, w) {
    const dx = Math.cos(h) * w / 2, dz = -Math.sin(h) * w / 2;
    for (const { F, u0, u1, v0, v1 } of forbidden) {
      const u = (x - F.x) * F.fx + (z - F.z) * F.fz, du = dx * F.fx + dz * F.fz;
      const v = (x - F.x) * F.rx + (z - F.z) * F.rz, dv = dx * F.rx + dz * F.rz;
      if (u + Math.abs(du) < u0 || u - Math.abs(du) > u1 || v + Math.abs(dv) < v0 || v - Math.abs(dv) > v1) continue;
      // 分离轴的第三条法线为牌面正向（前两条是障碍物的 u、v）。
      if (Math.abs((u - (u0 + u1) / 2) * dv - (v - (v0 + v1) / 2) * du) <=
          (Math.abs(dv) * (u1 - u0) + Math.abs(du) * (v1 - v0)) / 2) return false;
    }
    return true;
  }
  function add(kind, lineId, end, x, z, h, w, front, back, height = .54) {
    boards.push({ kind, lineId, end, x, z, h, w, height, front, back });
    block(frameOf(x, z, h), -.55, .55, -w / 2 - .25, w / 2 + .25);
  }

  // 少数门头紧贴站厅边界，或正上方被另一个出口的斜井占据。先横移到同组
  // 可通行门道，再向来人一侧退让，避免把整块牌藏进墙里。
  function place(kind, lineId, end, x, z, h, width, front, back, height) {
    const Q = frameOf(x, z, h), { c, F } = halls.get(lineId);
    const room = (x, z, w) => {
      const p = F.L(x, z);
      return Math.abs(p.u) + .5 * w * Math.abs(Math.sin(F.h - h)) < c.u1 - .12 &&
             Math.abs(p.v) + .5 * w * Math.abs(Math.cos(F.h - h)) < c.v1 - .12;
    };
    const lateral = kind === 'split' ? 4.5 : kind === 'gate' ? 3.5 : 1.5;
    for (const w of [width, width * .8, width * .65, width * .52]) {
      for (const u of [0, -.65, -1.3, -1.95, -2.6]) for (const v of [0, -.5, .5, -1, 1, -1.5, 1.5, -2, 2, -2.5, 2.5, -3.25, 3.25, -3.5, 3.5, -4.5, 4.5]) {
        if (Math.abs(v) > lateral) continue;
        const [a, b] = Q.P(u, v);
        if (!room(a, b, w) || !clear(a, b, h, w)) continue;
        return add(kind, lineId, end, a, b, h, w, front, back, height);
      }
    }
  }

  // 先放不可任意挪动的门头。相同洞口只设一块总牌，避免多个字母完全重叠。
  const mouths = [];
  for (const r of routes) {
    const common = mouths.find(m => r.kind === 'passage' && m.r.kind === r.kind && distance(m.r, r) < .5);
    if (common) common.routes.push(r); else mouths.push({ r, routes: [r] });
  }
  for (const { r, routes: group } of mouths) {
    // 同一门洞后紧接分岔时，在门头直接标明去向；较远的岔口则在实际分流点前补一块。
    const w = 2.12 + (group.length - 1) * .43;
    let front = onward(group, r.direct ? '出站' : '出口');
    if (group.length > 1) {
      const turn = Math.min(...group.map(q => distance(q.passage.at(-1), q.passage.at(-2))));
      const branch = face(group, q => {
        const a = q.passage.at(-1), b = q.passage.at(-2), c = q.passage.at(-3);
        return c && distance(a, b) <= turn + .5 ? heading(r.h, c.x - b.x, c.z - b.z) : 'up';
      });
      if (branch.groups.length > 1) {
        if (turn < 9) front = branch;
        else {
          const a = r.passage.at(-1), x = a.x + Math.sin(r.h) * (turn - 2.4), z = a.z + Math.cos(r.h) * (turn - 2.4);
          if (clear(x, z, r.h, w)) add('corridor', r.lineId, r.end, x, z, r.h, w, branch, train(r.lineId, '站厅'), .50);
        }
      }
    }
    place(r.kind, r.lineId, r.end, r.x, r.z, r.h, w, front, train(r.lineId, r.direct ? '进站' : '站厅'), .51);
  }
  for (const { c, F } of halls.values()) {
    const lid = c.lineId, paid = c.paid.u1;
    const own = routes.filter(r => r.lineId === lid);
    for (const end of [-1, 1]) {
      const h = F.h + (end > 0 ? 0 : PI);
      const beyond = own.filter(r => r.end === end && !r.direct);
      if (!beyond.length) continue;
      const real = !elevated && st.gates.find(g => g.lineId === lid && Math.sign(g.u) === end);
      const plan = real ? gateLinePlan(F, real, c, shafts) : null;
      const gateV = plan ? plan.vA + plan.nG * plan.pitch / 2 : 0;
      const gateU = plan?.u ?? end * paid;
      const [x, z] = F.P(gateU, gateV);
      // 少数站的楼梯紧贴闸机，必须在过闸前提示转向；无可用出口时不画箭头。
      const split = (r, offset, v = 0, longitudinal = paid) => {
        const turn = r.v - v;
        return Math.abs(turn) > 2 && end * r.u - longitudinal - offset < Math.abs(turn) + 3 ? side(end * turn) : 'up';
      };
      const gateFace = face(beyond, r => split(r, 0, gateV, Math.abs(gateU)), '出站');
      place('gate', lid, end, x, z, h, 3.42, gateFace, train(lid), .56);
      const branches = beyond.filter(r => end * r.u - paid > 6);
      if (branches.length && (beyond.length > 1 || branches.some(r => end * r.u - paid > 17))) {
        const offset = Math.min(11.5, ...branches.map(r => end * r.u - paid - 1.8));
        const [a, b] = F.P(end * (paid + offset), 0);
        place('split', lid, end, a, b, h, 3.06, face(branches, r => split(r, offset)), train(lid), .51);
      }
    }
  }

  // 上楼/下楼即见总牌。十字换乘厅分别面向四个来向，按所接站厅轴线指路。
  for (const { c, F } of halls.values()) {
    const lid = c.lineId, paid = c.paid.u1, transfer = halls.size > 1;
    const directory = (h, x, z) => face(routes, r => {
      if (r.direct) return heading(h, r.gx - x, r.gz - z);
      const axis = halls.get(r.lineId).F;
      return heading(h, r.end * axis.fx, r.end * axis.fz);
    });
    for (const end of transfer ? [-1, 1] : [0]) {
      const h = F.h + (end > 0 ? PI : 0);
      // 两条近乎平行的站厅（如北环）会在轴线上互相遮挡。先保持原有总牌位置和宽度，
      // 再尝试将牌沿横向错开或缩窄；箭头始终按实际牌位重新计算，不能直接复用另一端的总牌。
      findDirectory: for (const width of [4.28, 3.84, 3.52]) for (const side of [0, -1, 1, -1.8, 1.8])
        for (const delta of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
        const near = routes.find(r => r.direct && Math.abs(r.u) < 7);
        const setback = near && !transfer ? -Math.sign(near.u) * 2.4 : 0;
        if (Math.abs(side) + width / 2 >= c.v1 - .12) continue;
        const [x, z] = F.P(end * 9 + delta + setback, side);
        if (!clear(x, z, h, width)) continue;
        add('junction', lid, end, x, z, h, width, directory(h, x, z), directory(h + PI, x, z), .56);
        break findDirectory;
      }
    }
    // 仅在中心附近有额外侧向出口的大厅保留横向导向，普通走廊不再围着同一处楼梯挂四面牌。
    if (!transfer) for (const sd of [-1, 1]) {
      if (!routes.some(r => r.direct && Math.abs(r.u) < 12 && Math.sign(r.v) === sd)) continue;
      const h = F.h + sd * PI / 2;
      for (const offset of [0, 1.3, -1.3, 2.6, -2.6]) {
        const [x, z] = F.P(offset, sd * 5.85);
        if (!clear(x, z, h, 3.0)) continue;
        add('cross', lid, sd, x, z, h, 3.0, directory(h, x, z), directory(h + PI, x, z), .49);
        break;
      }
    }
    // 楼扶梯两旁的纵向走道；高架站走中间，避免被两侧向上的楼梯截断。
    for (const end of [-1, 1]) {
      const h = F.h + (end > 0 ? 0 : PI);
      const station = paid * .58;
      // 闸机已撤的一侧不再重复「此处无出口」，只在回程走道提示折返方向。
      const noExit = !routes.some(r => r.lineId === lid && (r.direct ? end * F.L(r.gx, r.gz).u >= station - 2 : r.end === end));
      for (const v of elevated || noExit ? [0] : [-c.v1 + 2.9, c.v1 - 2.9]) {
        for (const shift of [0, 1.8, -1.8, 3.6, -3.6, 5.4, -5.4]) {
          const u = end * (station + shift), [x, z] = F.P(u, v);
          if (!clear(x, z, h, 2.74)) continue;
          const ahead = routes.filter(r => r.lineId === lid && (r.direct ? end * (F.L(r.gx, r.gz).u - u) >= -2 : r.end === end));
          const inward = routes.filter(r => !ahead.includes(r));
          const next = (list, dir) => list.length ? face(list, r => {
            const p = F.L(r.gx, r.gz);
            return r.direct && r.lineId === lid && Math.abs(p.u - u) < 5 && Math.abs(p.v - v) > 2 ? side(dir * (p.v - v)) : 'up';
          }) : face(routes, () => 'back');
          add('aisle', lid, end, x, z, h, 2.74, next(ahead, end), next(inward, -end), .48);
          break;
        }
      }
    }
  }
  // 出口通道沿用同款编号。共用走廊在分叉前合并编号，避免多块牌在同一位置闪烁。
  const paths = st.entrances.filter(e => !e.closed && e.passage?.length > 1).map(e => {
    const segments = [];
    for (let i = e.passage.length - 1; i > 0; i--) {
      const a = e.passage[i], b = e.passage[i - 1], len = distance(a, b);
      if (len < .1) continue;
      segments.push({ F: frameOf(a.x, a.z, Math.atan2(b.x - a.x, b.z - a.z)), len });
    }
    return { label: e.label, displayLabel: routes.find(r => r.label === e.label)?.displayLabel, joins: e.joins, segments };
  });
  for (const path of paths) for (const { F, len } of path.segments) {
    if (len < 13) continue;
    const count = Math.ceil(len / 52);
    for (let j = 0; j < count; j++) {
      const [x, z] = F.P(len * (j + .5) / count, 0);
      if (!clear(x, z, F.h, 1.92)) continue;
      // 贴着站厅外墙的通道已经被裁窄，跳过会嵌入这段墙的重复牌。
      if ([...halls.values()].some(hall => {
        const q = hall.F.L(x, z);
        return Math.abs(q.u) <= hall.c.u1 + 1.6 && Math.abs(q.v) <= hall.c.v1 + 1.6;
      })) continue;
      const others = paths.filter(p => p.segments.some(s => {
        if (Math.cos(s.F.h - F.h) < .90) return false;
        const q = s.F.L(x, z);
        return q.u > -.2 && q.u < s.len + .2 && Math.abs(q.v) < 1.3;
      }));
      if (boards.some(b => b.kind === 'corridor' && Math.hypot(b.x - x, b.z - z) < 9 && Math.cos(b.h - F.h) > .90)) continue;
      add('corridor', path.joins.lineId, path.joins.end, x, z, F.h, 1.92, onward(others), train(path.joins.lineId, '站厅'), .45);
    }
  }
  return boards;
}
