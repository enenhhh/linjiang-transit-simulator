// 乘坐地铁：玩家走进出入口亭（WorldQuery.metroEntryAt）→ ExploreGame.enterMetroStation(stationId, entranceIdx)
// → setState('metroPassenger', {station, entranceIdx})。全部逻辑交给 G.metroHook（src/explore/metro_ride.js 的 MetroRide）；
// 没有 hook（例如地铁模块初始化失败）时提示并回到步行。
import { PlayerState } from './states.js';
import { canReadMap, mapPrompt, openMetroMap } from './metro_map.js';

export class MetroPassengerState extends PlayerState {
  constructor(G) { super(G, 'metroPassenger'); this.hook = null; }
  enter(prev, args = {}) {
    const G = this.G;
    this.station = args.station; this.entranceIdx = args.entranceIdx ?? 0;
    this.entrance = this.station?.entrances?.[this.entranceIdx] || null;
    this.hook = G.metroHook && typeof G.metroHook.enter === 'function' ? G.metroHook : null;
    this._back = false;
    G.traffic.setPlayerCrosswalk(null);
    let ok = false;
    if (this.hook) { try { ok = this.hook.enter(G, this.station, this.entranceIdx, prev) !== false; } catch (e) { console.warn('[metroHook.enter]', e); ok = false; } }
    if (!ok) {
      this.hook = null; this._back = true;
      G.hud.banner(`${this.station?.name || ''}站 ${this.entrance?.label || ''} · 地铁暂不可用`, 3.5);
    }
  }
  exit(next, args) { this.closeMap?.(); if (this.hook) { try { this.hook.exit?.(this.G, next, args); } catch (e) { console.warn('[metroHook.exit]', e); } } this.hook = null; }
  /** 地铁逻辑结束（出站）时由 hook 调用：G.states.metroPassenger.leave({x,z,h}) */
  leave(pos, opt = {}) {
    const G = this.G, p = G.player;
    if (pos) { p.x = pos.x; p.z = pos.z; p.h = pos.h ?? p.h; p.y = G.wq.groundY(p.x, p.z); p.v = 0; }
    G.setState('onFoot', { blend: opt.blend ?? 0.6, yaw: opt.yaw });
  }
  look(dx, dy, wheel) { if (this.hook && this.hook.look) this.hook.look(this.G, dx, dy, wheel); else super.look(dx, dy, wheel); }
  update(dt, phoneOpen) {
    if (this._back) { this._back = false; this.G.setState('onFoot', { blend: 0.01 }); return; }
    this.hook?.update?.(this.G, dt, phoneOpen || !!this.closeMap);
    if (this.closeMap && !canReadMap(this.hook)) this.closeMap();
  }
  updateCamera(dt) {
    if (this.hook && this.hook.updateCamera) { this.hook.updateCamera(this.G, dt); return; }
    const p = this.G.player; this.G.xcam.thirdPerson(dt, { x: p.x, y: p.y, z: p.z }, { headY: 1.5, shoulder: 0.38 });
  }
  playerObstacle() {
    const h = this.hook && this.hook.playerObstacle && this.hook.playerObstacle(this.G);
    if (h) return h;
    const p = this.G.player; return { x: p.x, z: p.z, h: p.h, speed: 0, len: 0.6, wid: 0.6, ped: true, noHash: !!this.hook };
  }
  location() { return (this.hook && this.hook.location && this.hook.location(this.G)) || super.location(); }
  speed() { return (this.hook && this.hook.speed && this.hook.speed(this.G)) || 0; }
  hudStatus() { return (this.hook && this.hook.hudStatus && this.hook.hudStatus(this.G)) || { mode: '地铁', icon: 'metro', speed: 0, sub: this.station ? this.station.name + '站' : '' }; }
  prompts() {
    const out = this.hook?.prompts?.(this.G) || [];
    // 最后一个触控位：保留电梯、刷卡、候车和出口的优先级。
    if (canReadMap(this.hook)) out.push(mapPrompt(this.G));
    return out;
  }
  rightPanel() { return (this.hook && this.hook.rightPanel && this.hook.rightPanel(this.G)) || ''; }
  topPanel() { return (this.hook && this.hook.topPanel && this.hook.topPanel(this.G)) || ''; }
  updateAudio(dt) { this.hook?.updateAudio?.(this.G, dt); }
  touchActions(pr) { return (this.hook && this.hook.touchActions && this.hook.touchActions(pr)) || pr.filter(p => p.action).slice(0, 3).map((p, i) => ({ id: p.action, label: p.short || p.text, primary: i === 0 })); }
  mapHeading() { return this.G.xcam.yaw; }
  get view() { return this.hook ? this.hook.view : 'third'; }
  action(a, p) {
    if (this.closeMap) return true;
    if (a === 'metroMap' && canReadMap(this.hook) && !this.G.phone?.isOpen && !this.G.hud.helpOpen) {
      this.closeMap = openMetroMap(this.G, this.hook.S, () => { this.closeMap = null; });
      return true;
    }
    return !!this.hook?.action?.(this.G, a, p);
  }
}
