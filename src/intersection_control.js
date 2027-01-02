// 路口冲突区预约（纯逻辑，不依赖 three.js）。
// 一个 id 在同一 node 最多持有一份预约；等待时不占冲突区，获准后原子占用全部冲突区。

function checkId(value, name) {
  if ((typeof value !== 'string' && typeof value !== 'number') ||
      (typeof value === 'number' && !Number.isFinite(value)) || value === '') {
    throw new TypeError(`${name} must be a non-empty string or finite number`);
  }
  return value;
}

function compareIds(a, b) {
  if (Object.is(a, b)) return 0;
  if (typeof a === typeof b && (typeof a === 'string' || typeof a === 'number')) return a < b ? -1 : 1;
  const sa = `${typeof a}:${String(a)}`, sb = `${typeof b}:${String(b)}`;
  return sa < sb ? -1 : 1;
}

function normalizeKeys(value) {
  const input = Array.isArray(value) ? value : [value];
  if (!input.length) throw new TypeError('conflictKeys must contain at least one key');
  const keys = [...new Set(input.map(key => checkId(key, 'conflict key')))];
  keys.sort(compareIds);
  return keys;
}

function sameKeys(a, b) {
  return a.length === b.length && a.every((key, i) => Object.is(key, b[i]));
}

function nonNegative(value, name) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be finite and >= 0`);
  return value;
}

export class IntersectionController {
  // 可选的几何判交函数只处理同时带 path 的请求；普通独占键保留原语义。
  constructor(pathsConflict = null, platoons = false, bypassPolicy = null) {
    this._bypassPolicy=bypassPolicy;
    this._platoons=platoons; this._time=0;
    this._pathsConflict = pathsConflict;
    this._nodes = new Map(); // node -> { records: Map(id -> record), occupancy: Map(key -> record) }
    this._epoch = 0;
    this._inStep = false; this._dirty = new Set(); this._stepEpoch = 0;
  }

  /**
   * 申请或刷新预约。重复申请是幂等的；已获准预约必须先 release 才能换冲突键。
   * @param {{node:string|number,id:string|number,conflictKeys:Array<string|number>|string|number,waitAge?:number,path?:object}} request
   * @returns {{node:string|number,id:string|number,granted:boolean,state:string,waitAge:number,conflictKeys:Array,blockedBy:Array}}
   */
  request(request) {
    return this.requestMany([request])[0];
  }

  /**
   * 同一批申请统一排序：等待年龄降序、到达批次升序、id 升序。
   * 因而同批同龄申请的结果不受数组遍历顺序影响。
   */
  requestMany(requests) {
    if (!Array.isArray(requests)) throw new TypeError('requests must be an array');
    if (!requests.length) return [];
    const normalized = requests.map(input => {
      if (!input || typeof input !== 'object') throw new TypeError('request must be an object');
      return {
        node: checkId(input.node, 'node'),
        id: checkId(input.id, 'id'),
        path: input.path,
        conflictKeys: normalizeKeys(input.conflictKeys),
        waitAge: nonNegative(input.waitAge ?? 0, 'waitAge'),
      };
    });
    // 先验证整个批次，避免中途抛错留下只写入一半的预约。
    for (const req of normalized) {
      const record = this._nodes.get(req.node)?.records.get(req.id);
      if (record?.granted && !sameKeys(record.conflictKeys, req.conflictKeys)) {
        throw new Error('release a granted reservation before changing its conflict keys');
      }
    }
    // Outside a certified batch keep the existing immediate arbitration. The
    // first transit request enrolls its node without revoking existing grants.
    if (this.scopedNodes) for (const r of normalized) if (r.path?.plan?.transit) this.scopedNodes.add(r.node);
    if (this._inStep && (!this.scopedNodes || normalized.some(r=>this.scopedNodes.has(r.node)))) {
      const epoch = this._stepEpoch;
      const out = new Array(normalized.length);
      for (let i = 0; i < normalized.length; i++) {
        const req = normalized[i];
        const { record } = this._upsert(req, epoch);
        this._dirty.add(req.node);
        out[i] = this._snapshot(record);
      }
      return out;
    }
    const epoch = ++this._epoch;
    const affected = new Set();
    for (const req of normalized) {
      this._upsert(req, epoch);
      affected.add(req.node);
    }
    for (const node of affected) this._settle(node);
    return normalized.map(req => this._snapshot(this._nodes.get(req.node).records.get(req.id)));
  }

  _upsert(req, epoch) {
    let state = this._nodes.get(req.node);
    if (!state) this._nodes.set(req.node, state = { records: new Map(), occupancy: new Map(), transit: 0 });
    let record = state.records.get(req.id);
    if (!record?.granted) {
      if (record?.path?.plan?.transit) state.transit--;
      if (req.path?.plan?.transit) state.transit++;
    }
    if (record && !record.granted) {
      record.conflictKeys = req.conflictKeys;
      record.path = req.path;
      record.waitAge = Math.max(record.waitAge, req.waitAge); // 刷新不能把等待年龄拨回去
    } else if (!record) {
      record = {
        node: req.node, id: req.id, conflictKeys: req.conflictKeys, path: req.path,
        waitAge: req.waitAge, arrival: epoch, granted: false, blockedBy: new Set(),
      };
      state.records.set(req.id, record);
    }
    return { state, record };
  }

  // 物理步批次边界：步内收集各车道头车申请，步末统一结算；步外保持立即结算语义。
  beginStep() {
    if (this._inStep) return;
    this._inStep = true;
    this._stepEpoch = ++this._epoch;
    this._dirty.clear();
  }

  endStep() {
    if (!this._inStep) return;
    this._inStep = false;
    const dirty = [...this._dirty];
    this._dirty.clear();
    for (const node of dirty) if (this._nodes.has(node)) this._settleBatch(node);
  }

  /** 增加等待年龄。年龄只决定公平顺序，绝不会绕过仍被占用的冲突区。 */
  advance(dt) {
    nonNegative(dt, 'dt'); this._time+=dt;
    for (const state of this._nodes.values()) {
      for (const record of state.records.values()) if (!record.granted) record.waitAge += dt;
    }
  }

  /** 释放车辆的所有冲突区；步内将后续放行推迟到 endStep，步外立即尝试放行后续等待者。 */
  release(node, id) {
    checkId(node, 'node'); checkId(id, 'id');
    const state = this._nodes.get(node);
    const record = state?.records.get(id);
    if (!record) return false;
    state.records.delete(id);
    if (record.path?.plan?.transit) state.transit--;
    if (record.granted) {
      for (const key of record.conflictKeys) {
        if (state.occupancy.get(key) === record) state.occupancy.delete(key);
      }
    }
    if (this._inStep && (!this.scopedNodes || this.scopedNodes.has(node))) {
      if (state.records.size) this._dirty.add(node);
      else { this._nodes.delete(node); this._dirty.delete(node); this.scopedNodes?.delete(node); }
    } else if (state.records.size) this._settle(node);
    else { this._nodes.delete(node); this.scopedNodes?.delete(node); }
    return true;
  }

  /** 查询预约快照；修改返回的数组不会改变控制器。 */
  get(node, id) {
    checkId(node, 'node'); checkId(id, 'id');
    return this._snapshot(this._nodes.get(node)?.records.get(id));
  }

  isGranted(node, id) {
    checkId(node, 'node'); checkId(id, 'id');
    return this._nodes.get(node)?.records.get(id)?.granted ?? false;
  }

  hasTransit(node) { return !!this._nodes.get(node)?.transit; }

  // A long crossing needs braking notice upstream of the normal request line.
  // A prediction can make a vehicle slow down, never grant it a reservation.
  approachBlocker(node, id, path) {
    const state = this._nodes.get(node);
    if (!state?.transit || !this._pathsConflict) return null;
    const own = state.records.get(id);
    if (own?.granted) return null;
    for (const other of state.records.values()) {
      if (own === other || !other.path?.plan?.transit) continue;
      if (!other.granted && (!other.path.draining || (own && this._compare(own, other) < 0))) continue;
      if (this._pathsConflict(path, other.path)) return other.id;
    }
    return null;
  }

  /** 当前占用某冲突区的车辆 id；空闲时返回 null。 */
  occupant(node, conflictKey) {
    checkId(node, 'node'); checkId(conflictKey, 'conflict key');
    return this._nodes.get(node)?.occupancy.get(conflictKey)?.id ?? null;
  }

  /** 调试/测试用稳定快照。 */
  snapshot(node) {
    checkId(node, 'node');
    const state = this._nodes.get(node);
    if (!state) return { node, granted: [], waiting: [] };
    const records = [...state.records.values()].sort((a, b) => this._compare(a, b));
    return {
      node,
      granted: records.filter(r => r.granted).map(r => this._snapshot(r)),
      waiting: records.filter(r => !r.granted).map(r => this._snapshot(r)),
    };
  }

  _compare(a, b) {
    return (b.waitAge - a.waitAge) || (a.arrival - b.arrival) || compareIds(a.id, b.id);
  }

  hasRequests(node) { return this._nodes.has(node); }

  contended(node,id) {
    const state=this._nodes.get(node);
    return !!state && state.records.size>=3 && !state.records.get(id)?.granted;
  }

  // 步末小批次放行：不撤销已发许可，按等待年龄、到达步序、稳定 id 排序选主车，
  // 再按实际扫掠互不冲突选可同放的有界集合。与队首同航向的相容流在固定截止时间内
  // 可加入本批（后车不续窗），窗口结束后恢复等待年龄优先，横向老队首下轮优先。
  // 任何车都不绕过已占用路径/独占键（occupancy、earlierWaiting）与公交 draining 保护。
  _settleBatch(node) {
    const state = this._nodes.get(node);
    if (!state) return;
    const waiting = [...state.records.values()].filter(r => !r.granted).sort((a, b) => this._compare(a, b));
    const earlierPaths = this._pathsConflict ? [] : null;
    const earlierWaiting = new Map();
    let pack = state.packet;
    for (const record of waiting) {
      const blockers = new Set();
      const plan = record.path?.plan || record.path;
      const inPacket = !!(pack && this._time < pack.until && Number.isFinite(plan?.heading) &&
        Number.isFinite(pack.heading) && Math.abs(Math.cos(plan.heading - pack.heading)) > .94);
      for (const key of record.conflictKeys) {
        const occupant = state.occupancy.get(key);
        if (occupant) blockers.add(occupant.id);
        const earlier = earlierWaiting.get(key);
        if (earlier) blockers.add(earlier.id);
      }
      if (record.path && earlierPaths) {
        for (const other of state.records.values()) {
          if (other.granted && other.path && this._pathsConflict(record.path, other.path)) blockers.add(other.id);
        }
        for (const other of earlierPaths) {
          if ((!inPacket || other.path.draining) && this._pathsConflict(record.path, other.path)) blockers.add(other.id);
        }
      }
      if (blockers.size) {
        if (record.path && earlierPaths) earlierPaths.push(record);
        record.blockedBy = blockers;
        for (const key of record.conflictKeys) {
          if (!earlierWaiting.has(key)) earlierWaiting.set(key, record);
        }
      } else {
        // 只在队首实际获准时开固定截止时间的新窗；后车不续窗、不开跨向窗。
        if (record === waiting[0] && (!pack || this._time >= pack.until) && Number.isFinite(plan?.heading))
          pack = state.packet = { heading: plan.heading, until: this._time + 8 };
        record.granted = true;
        record.blockedBy.clear();
        for (const key of record.conflictKeys) state.occupancy.set(key, record);
      }
    }
  }

  _settle(node) {
    const state = this._nodes.get(node);
    if (!state) return;
    const waiting = [...state.records.values()].filter(r => !r.granted).sort((a, b) => this._compare(a, b));
    const earlierPaths = this._pathsConflict ? [] : null;
    const earlierWaiting = new Map(); // key -> 更高优先级但暂时未获准的预约
    for (const record of waiting) {
      const blockers = new Set();
      // 同向/对向相容流在固定窗口内可并行使用空车道；不因后来车续时。
      // 窗口结束后恢复等待年龄优先。已有占区和扫掠轨迹冲突始终不能绕过。
      const plan=record.path?.plan||record.path;
      const pack=this._platoons && state.packet;
      const inPacket=pack && this._time < pack.until && state.records.size>=5 &&
        Number.isFinite(plan?.heading) && Math.abs(Math.cos(plan.heading-pack.heading))>.94;
      for (const key of record.conflictKeys) {
        const occupant = state.occupancy.get(key);
        if (occupant) blockers.add(occupant.id);
        const earlier = earlierWaiting.get(key);
        if (earlier && !inPacket) blockers.add(earlier.id);
      }
      // 同一轨迹仍由独占键串行化；不同轨迹按实际扫掠判冲突。
      // 高优先级等待者也保护自己的冲突区，但不拦无交集的邻道。
      if (record.path && earlierPaths) {
        for (const other of state.records.values()) {
          if (other.granted && other.path && this._pathsConflict(record.path, other.path)) blockers.add(other.id);
        }
        // An aged bus waiting for a gap has already yielded to the committed
        // stream. Do not let a fresh platoon indefinitely refill that gap.
        for (const other of earlierPaths) if ((!inPacket || other.path.draining) &&
          this._pathsConflict(record.path, other.path)) blockers.add(other.id);
      }
      if (blockers.size) {
        // A downstream tail can pin an entire queue of mutually dependent
        // waiters. Keep every granted path exclusive, but temporarily let
        // compatible traffic bypass a blocked, not-yet-granted request.
        // Age and original arrival order are preserved, no permit is revoked.
        if(this._platoons && record.path && !record.path.draining && state.records.size>=5) {
          record.blockedSince??=this._time;
          const age=this._time-record.blockedSince;
          const rule=this._bypassPolicy?.get(record.node), start=rule?.start??5, period=rule?.period??12, span=rule?.span??4;
          if(age>=start && (age-start)%period<span && [...blockers].some(id=>state.records.get(id)?.granted)){
            record.blockedBy=blockers;
            continue;
          }
        }
        if (record.path && earlierPaths) earlierPaths.push(record);
        record.blockedBy = blockers;
        // 不让后来者在某个空闲键上插队，避免前车等待期间被持续“绕前”而饥饿。
        for (const key of record.conflictKeys) {
          if (!earlierWaiting.has(key)) earlierWaiting.set(key, record);
        }
      } else {
        // 仅在队首实际获准时开新窗；老队首仍未获准时不按计时器续窗。
        if (this._platoons && state.records.size>=5 && record===waiting[0] &&
            (!pack || this._time>=pack.until) && Number.isFinite(plan?.heading))
          state.packet={heading:plan.heading,until:this._time+8};
        record.granted = true;
        record.blockedBy.clear();
        for (const key of record.conflictKeys) state.occupancy.set(key, record);
      }
    }
  }

  _snapshot(record) {
    if (!record) return null;
    return {
      node: record.node,
      id: record.id,
      granted: record.granted,
      state: record.granted ? 'granted' : 'waiting',
      waitAge: record.waitAge,
      conflictKeys: [...record.conflictKeys],
      blockedBy: [...record.blockedBy].sort(compareIds),
    };
  }
}

export default IntersectionController;
