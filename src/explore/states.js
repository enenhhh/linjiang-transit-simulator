// 玩家状态基类。ExploreGame 每帧调用：look() → update() → playerObstacle() → updateAudio() → updateCamera()，
// HUD 每 0.12 s 调用：hudStatus() / prompts() / rightPanel() / topPanel() / pedSignal() / driveHud()
export class PlayerState {
  constructor(G, name) { this.G = G; this.name = name; }
  /** prev: 上一个状态对象（可能为 null），args: 切换参数 */
  enter(prev, args) {}
  /** next: 下一个状态（dispose 时为 null） */
  exit(next, args) {}
  /** 鼠标/触屏拖动、手柄右摇杆（像素等效）、滚轮 */
  look(dx, dy, wheel) {
    const c = this.G.xcam;
    if (dx || dy) c.orbit(dx * 0.0052, dy * 0.0042);
    if (wheel) c.zoom(1 + wheel * 0.1);
  }
  update(dt, phoneOpen) {}
  updateCamera(dt) {}
  /** 交给 traffic.update 的玩家描述（AI 感知用） */
  playerObstacle() { const p = this.G.player; return { x: p.x, y: p.y || 0, height: 1.8, z: p.z, h: p.h, speed: 0, len: 0.6, wid: 0.6, ped: true }; }
  location() { const p = this.G.player; return { x: p.x, y: p.y || 0, z: p.z, h: p.h }; }
  speed() { return 0; }
  hudStatus() { return { mode: '', speed: 0 }; }
  /** 交互提示：[{key, text, action, short}]，第一个带 action 的是触屏主按钮 */
  prompts() { return []; }
  action(name, payload) { return false; }
}
