// 修复轮 3（S33 / U15）：三个模式共用的一张键位表 + 键位自定义。纯数据和纯函数，不依赖 DOM / three，可在 node 里测试。
//
// 以前公交驾驶（input.js）、城市漫游（explore/input.js）、地铁驾驶（metro/drive_input.js）各写一张表，
// 同一个功能在三个模式里键不一样：帮助 F1 / H / H，视角 C / C / V，喇叭 Space / H / X，远光 H / K。
// 现在：
//   1) 三张表都搬到这里（DEFAULT_KEYS），三个输入类只查表；
//   2) 公共功能（SHARED）在所有有这个功能的模式里用同一个主键，改键时三个模式一起改；
//   3) 玩家的改键存在 settings.keyBinds 里：{ 'shared:camera': 'KeyV', 'bus:frontDoor': 'KeyI' }。
// 油门 / 刹车 / 转向（W A S D、方向键、Shift）和地铁的主控手柄是“按住”的轴，仍然写死，不能改，也不能把别的功能改到这些键上。

/** 各模式：物理键 code → 动作名 */
export const DEFAULT_KEYS = {
  bus: {
    KeyQ: 'indicatorL', KeyX: 'indicatorR', KeyE: 'indicatorR', KeyZ: 'hazard', KeyO: 'frontDoor', KeyP: 'rearDoor',
    KeyK: 'highBeam', KeyL: 'lights', KeyC: 'camera', KeyR: 'gearToggle', KeyN: 'gearN', KeyM: 'map',
    Escape: 'pause', Pause: 'pause', KeyF: 'handbrake', KeyB: 'rearCam', KeyU: 'trolleyPoles', KeyV:'cabPower', KeyI:'cabStart', F1: 'help', KeyH: 'horn', Space: 'horn',
  },
  explore: {
    KeyE: 'interact', KeyF: 'exit', KeyG: 'summon', KeyB: 'bike', KeyV: 'view', KeyC: 'camera',
    KeyM: 'phone', KeyY: 'metroMap', F1: 'help', Escape: 'pause', KeyR: 'gearR', KeyN: 'gearN', KeyP: 'gearP',
    KeyQ: 'indicatorL', KeyX: 'indicatorR', KeyZ: 'hazard', KeyL: 'lights', KeyK: 'highBeam', KeyH: 'horn',
    Digit1: 'pick1', Digit2: 'pick2', Digit3: 'pick3', Digit4: 'pick4', Digit5: 'pick5', Digit6: 'pick6', Digit0: 'pick0',
    KeyT: 'time',
  },
  metro: {
    KeyW: 'notchUp', ArrowUp: 'notchUp', KeyS: 'notchDown', ArrowDown: 'notchDown',
    Digit0: 'notch0', Numpad0: 'notch0', Digit1: 'notchB7', Numpad1: 'notchB7', Digit2: 'notchFB', Numpad2: 'notchFB',
    Space: 'eb', KeyF: 'ack', ShiftLeft: 'vigilance', ShiftRight: 'vigilance', KeyR: 'reverser', KeyM: 'mode', Enter: 'atoStart', NumpadEnter: 'atoStart',
    KeyQ: 'doorL', KeyE: 'doorR', KeyZ: 'doorClose', KeyH: 'horn', KeyX: 'horn', KeyB: 'announce', KeyL: 'lights', KeyK: 'wiper',
    KeyT: 'turnback', KeyC: 'camera', KeyV: 'camera', KeyN: 'dmi', KeyG: 'curve', F1: 'help', Escape: 'pause', End: 'end',
  },
};
export const MODES = ['bus', 'explore', 'metro'];
export const MODE_LABEL = { bus: '公交驾驶', explore: '城市漫游', metro: '地铁驾驶' };

/** 公共功能：同一个功能，在有它的每个模式里主键相同。actions 给出各模式里对应的动作名（没有这个功能的模式不写）。 */
export const SHARED = [
  { id: 'pause', label: '暂停', code: 'Escape', actions: { bus: 'pause', explore: 'pause', metro: 'pause' }, locked: true },
  { id: 'help', label: '按键说明', code: 'F1', actions: { bus: 'help', explore: 'help', metro: 'help' } },
  { id: 'camera', label: '切换视角', code: 'KeyC', actions: { bus: 'camera', explore: 'camera', metro: 'camera' } },
  { id: 'horn', label: '喇叭 / 风笛（按住）', code: 'KeyH', actions: { bus: 'horn', explore: 'horn', metro: 'horn' } },
  { id: 'lights', label: '车灯', code: 'KeyL', actions: { bus: 'lights', explore: 'lights', metro: 'lights' } },
  { id: 'highBeam', label: '远光灯', code: 'KeyK', actions: { bus: 'highBeam', explore: 'highBeam' } },
  { id: 'hazard', label: '双闪', code: 'KeyZ', actions: { bus: 'hazard', explore: 'hazard' } },
  { id: 'indicatorL', label: '左转向灯', code: 'KeyQ', actions: { bus: 'indicatorL', explore: 'indicatorL' } },
  { id: 'indicatorR', label: '右转向灯', code: 'KeyX', actions: { bus: 'indicatorR', explore: 'indicatorR' } },
];
/** 各模式自己的功能（可以单独改键）。没列在这里、也不在 SHARED 里的动作不提供改键（数字选线、地铁手柄级位等）。 */
export const MODE_ACTIONS = {
  bus: [['cabPower','驾驶台低压电源'],['cabStart','启动 / 停机'],['frontDoor', '前门'], ['rearDoor', '后门'], ['gearToggle', '前进 / 倒车'], ['gearN', '空挡'], ['handbrake', '手刹'], ['rearCam', '倒车影像'], ['trolleyPoles', '无轨电车升 / 收集电杆'], ['map', '地图']],
  explore: [['interact', '互动 / 上车'], ['exit', '下车'], ['summon', '叫车'], ['bike', '骑车'], ['view', '第一 / 第三人称'], ['phone', '城市通手机'], ['metroMap', '站内地铁线网图'], ['gearR', '倒挡'], ['gearN', '空挡'], ['gearP', '驻车挡'], ['time', '站台叫车 / 地铁快进（按住）']],
  metro: [['doorL', '开左门'], ['doorR', '开右门'], ['doorClose', '关门'], ['ack', '确认 / 缓解'], ['reverser', '方向手柄'], ['mode', '驾驶模式预选'], ['atoStart', 'ATO 发车'], ['announce', '手动报站'], ['wiper', '刮雨器'], ['turnback', '换端'], ['dmi', '大 DMI 面板'], ['curve', '推荐速度曲线']],
};
/** 轴键：写死，不能改，也不能被别的功能占用 */
export const FIXED_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Escape']);

// 固定缩放和紧急制动不参与改键，旧存档中的冲突绑定也不能遮住这些操作。
function reserved(targets, code) {
  if (targets.some(([m]) => m === 'bus') && ['Equal','Minus','NumpadAdd','NumpadSubtract'].includes(code)) return '该键用于公交视角缩放';
  if (targets.some(([m]) => m === 'metro') && code === 'Space') return '空格用于地铁紧急停车';
  return '';
}

const NAMES = { Escape: 'Esc', Space: 'Space', Enter: 'Enter', NumpadEnter: 'Num Enter', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt', Equal: '+', Minus: '-', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`', Tab: 'Tab', Backspace: '⌫', Pause: 'Pause', End: 'End', Home: 'Home', Insert: 'Ins', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn' };
/** 物理键 code → 显示用的短名字：KeyC → C，Digit1 → 1，Numpad1 → Num 1 */
export function keyLabel(code) {
  if (!code) return '未设置';
  if (NAMES[code]) return NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return 'Num ' + code.slice(6);
  return code;
}

const sharedOf = (id) => SHARED.find(f => f.id === id);
/** 改键记录的键名 → [模式, 动作] 列表 */
function targetsOf(bindId) {
  const [scope, name] = String(bindId).split(':');
  if (scope === 'shared') { const f = sharedOf(name); return f ? Object.entries(f.actions) : []; }
  return MODES.includes(scope) && name ? [[scope, name]] : [];
}

/** 套上玩家改键之后的表：code → 动作。binds 就是 settings.keyBinds。 */
export function keysFor(mode, binds = null) {
  const map = { ...(DEFAULT_KEYS[mode] || {}) };
  if (!binds) return map;
  for (const id of Object.keys(binds)) {
    const code = binds[id]; if (!code || FIXED_CODES.has(code)) continue;
    const targets = targetsOf(id);
    if (reserved(targets, code)) continue;
    for (const [m, action] of targets) {
      if (m !== mode) continue;
      for (const c of Object.keys(map)) if (map[c] === action) delete map[c];   // 这个动作原来的键（含别名）全部让出
      map[code] = action;                                                          // 新键原来的功能被顶掉
    }
  }
  return map;
}
/** 某个动作当前的主键（没有就是 ''）。主键 = 默认主键还在就用它，否则第一个 */
export function codeOf(mode, action, binds = null) {
  const map = keysFor(mode, binds), codes = Object.keys(map).filter(c => map[c] === action);
  if (!codes.length) return '';
  const f = SHARED.find(q => q.actions[mode] === action);
  return f && codes.includes(f.code) ? f.code : codes[0];
}
export const keyOf = (mode, action, binds = null) => keyLabel(codeOf(mode, action, binds));

/**
 * 改键。bindId：'shared:<公共功能>' 或 '<模式>:<动作>'。返回 { ok, reason, displaced }。
 * displaced：因为这次改键被顶掉、现在没有键了的功能（[{ mode, action }]），界面上要提示。
 */
export function rebind(binds, bindId, code) {
  const targets = targetsOf(bindId);
  if (!targets.length) return { ok: false, reason: '没有这个功能' };
  if (String(bindId).startsWith('shared:') && sharedOf(String(bindId).slice(7)).locked) return { ok: false, reason: '这个键不能改' };
  if (!code) return { ok: false, reason: '没有按键' };
  if (FIXED_CODES.has(code)) return { ok: false, reason: `${keyLabel(code)} 是油门 / 刹车 / 转向 / 暂停用的键，不能占用` };
  const reason = reserved(targets, code);
  if (reason) return { ok:false, reason };
  const before = {}; for (const m of MODES) before[m] = keysFor(m, binds);
  const modes = new Set(targets.map(([m]) => m));
  for (const id of Object.keys(binds)) {
    if (binds[id] === code && id !== bindId && targetsOf(id).some(([m]) => modes.has(m))) delete binds[id];
  }
  binds[bindId] = code;
  const displaced = [];
  for (const m of MODES) {
    const after = keysFor(m, binds), had = new Set(Object.values(before[m])), has = new Set(Object.values(after));
    for (const a of had) if (!has.has(a)) displaced.push({ mode: m, action: a });
  }
  return { ok: true, displaced };
}
export function resetBinds(binds) { for (const k of Object.keys(binds)) delete binds[k]; return binds; }

/** 检查：公共功能在各模式里的主键是否一致（测试用）。返回不一致的列表 */
export function sharedConflicts(binds = null) {
  const bad = [];
  for (const f of SHARED) {
    const codes = Object.entries(f.actions).map(([m, a]) => [m, codeOf(m, a, binds)]);
    if (new Set(codes.map(c => c[1])).size > 1) bad.push({ id: f.id, codes });
  }
  return bad;
}
