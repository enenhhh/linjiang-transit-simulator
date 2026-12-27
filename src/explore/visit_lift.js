// 乘梯状态机。分段处理开关门、进出厢、移动、平层与选层交互。
import { buildLift } from './visit_lift_model.js';
import { disposeModel } from './visit_interior.js';

const PI = Math.PI;
const clamp = (i, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, i));
const smooth = i => i * i * (3 - 2 * i);
const mix = (i, t, e) => i + (t - i) * e;
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const duration = {
  open: 0.9,
  board: 2.1,
  ready: 1 / 0,
  reopen: 0.9,
  close: 0.94,
  level: 0.38,
  arrive: 0.94,
  leave: 1.62,
  park: 0.88,
};
const phaseText = {
  open: '正在开门',
  board: '正在进梯',
  ready: '请选择楼层',
  reopen: '重新开门',
  close: '正在关门',
  level: '平层',
  arrive: '到达开门',
  leave: '正在出梯',
  park: '正在关门',
};
function tripProfile(distance) {
  const ramp = Math.min(3.4, Math.sqrt(distance / 2.1)),
    speed = Math.min(22, distance / ramp),
    duration = distance / speed + ramp;
  return {
    duration,
    at(seconds) {
      if (seconds >= duration) return [distance, 0];
      const edgeTime = Math.min(seconds, duration - seconds);
      if (edgeTime >= ramp) return [(seconds - 0.5 * ramp) * speed, speed];
      const angle = (PI * edgeTime) / ramp,
        distanceAlongRamp = 0.5 * speed * (edgeTime - (Math.sin(angle) * ramp) / PI);
      return [
        seconds > duration / 2 ? distance - distanceAlongRamp : distanceAlongRamp,
        0.5 * speed * (1 - Math.cos(angle)),
      ];
    },
  };
}
export class LiftRide {
  constructor(visit, target) {
    this.v = visit;
    const { G: game, site, plan } = visit;
    this.view = visit.state.view;
    this.start = visit.point();
    this.from = visit.index;
    this.h0 = plan.h;
    this.h1 = this.h0;
    this.target = this.from;
    this.speed = 0;
    this.phase = 'open';
    this.t = 0;
    this.floor = this.from;
    this.height = this.h0;
    this.car = visit.cabin = buildLift(site, this.from);
    game.scene.add(this.car);
    this.car.position.y = this.h0;
    this.x = this.start.x;
    this.z = this.start.z;
    this.pan = false;
    this.userBoard = target == null;
    this.initialYaw = game.xcam.yaw;
    this.initialPitch = game.xcam.fpPitch;
    visit.state.view = 'first';
    game.avatar.visible = false;
    visit.zoom = false;
    game.world.visitInside = true;
    plan.doors.visible = false;
    game.player.v = 0;
    this.userBoard || this.route(target);
    this.change('open');
    if (game.input) {
      this.oldTap = game.input.onSceneTap;
      game.input.onSceneTap = (x, y) => {
        if (game.paused || game.phone?.isOpen || game.hud.helpOpen || this.phase !== 'ready') return;
        const key = this.car.userData.pick(game.camera, x, y);
        if (key === 'more') {
          this.menu = !this.menu;
        } else {
          if (Number.isInteger(key)) {
            this.choose(key);
          }
        }
      };
    }
    this.render();
  }
  route(index) {
    this.target = index;
    this.h1 = this.v.site.levels[index][1];
    this.motion = tripProfile(Math.abs(this.h1 - this.h0));
    this.seconds =
      this.motion.duration +
      duration.open +
      duration.board +
      duration.close +
      duration.level +
      duration.arrive +
      duration.leave +
      duration.park;
  }
  choose(index) {
    if (!(this.phase !== 'ready' || !Number.isInteger(index) || !this.v.site.levels[index])) {
      if (index === this.from) {
        this.change('leave');
        return;
      }
      this.route(index);
      this.menu = false;
      this.change('close');
      this.render();
    }
  }
  reopen() {
    if (this.phase === 'close') {
      this.gap = 1 - smooth(this.t / duration.close);
      this.h1 = this.h0;
      this.target = this.from;
      this.userBoard = true;
      this.change('reopen');
    }
  }
  change(phase) {
    const { G: game } = this.v;
    this.phase = phase;
    this.t = 0;
    if (['open', 'close', 'arrive', 'park', 'reopen'].includes(phase)) {
      game.audio?.liftSound?.(phase);
    }
    if (phase === 'ready') {
      game.hud.toast('点轿厢按钮，或选择「全部楼层」');
    }
    if (phase === 'close') {
      game.audio?.liftSound?.('select');
    }
    if (phase === 'move') {
      this.v.plan.root.visible = false;
    }
    if (phase === 'level') {
      this.speed = 0;
      this.height = this.h1;
      this.floor = this.target;
      game.audio?.liftMotor?.(0);
      game.audio?.liftSound?.('ding', this.h1 > this.h0);
      this.v.select(this.target);
      this.v.plan.doors.visible = false;
      game.world.visitInside = true;
    }
    if (phase === 'leave') {
      this.outX = this.x;
      this.outZ = this.z;
    }
  }
  get label() {
    return this.phase === 'move'
      ? this.speed < 0.08
        ? '平层'
        : this.h1 > this.h0
          ? '上行'
          : '下行'
      : phaseText[this.phase];
  }
  get selecting() {
    return this.phase === 'ready';
  }
  render() {
    const { G: game, site } = this.v,
      height = this.height;
    Object.assign(game.player, site.point(this.x, this.z), { y: height, h: game.xcam.yaw });
    this.car.position.y = height;
    const direction = this.phase === 'move' ? Math.sign(this.h1 - this.h0) : 0,
      progress = this.h1 === this.h0 ? 0 : clamp((height - this.h0) / (this.h1 - this.h0));
    (this.phase === 'move' &&
      this.lastFloor === this.floor &&
      this.t >= this.lastDisplay &&
      this.t - this.lastDisplay < 0.12) ||
      ((this.lastFloor = this.floor),
      (this.lastDisplay = this.t),
      this.car.userData.readout({
        floor: this.floor,
        target: this.target,
        label: this.label,
        up: direction,
        speed: this.speed,
        progress: progress,
      }));
  }
  walk(dt) {
    const { G: game, site } = this.v;
    if (game.phone?.isOpen || game.hud.helpOpen) return;
    const input = game.input?.move?.();
    if (!(input != null && input.mag)) return;
    const yaw = game.xcam.yaw - site.rot,
      cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    this.x = clamp(this.x + (sin * input.y - cos * input.x) * dt * 1.55, -1.1, 1.1);
    this.z = clamp(this.z + (cos * input.y + sin * input.x) * dt * 1.55, -1.04, 1.74);
  }
  advance(dt) {
    const { G: game, site } = this.v;
    for (; dt > 1e-8 && this.v.ride === this;) {
      const phase = this.phase,
        phaseSeconds = phase === 'move' ? this.motion.duration : duration[phase],
        step = Math.min(dt, phaseSeconds - this.t);
      this.t += step;
      dt -= step;
      const fraction = clamp(this.t / phaseSeconds),
        eased = smooth(fraction);
      if (phase === 'open')
        (this.car.userData.setOpen(eased),
          (this.x = mix(this.start.x, 0, eased)),
          (this.z = mix(this.start.z, 3.42, eased)),
          this.pan ||
            ((game.xcam.yaw = this.initialYaw + wrap(site.rot + PI - this.initialYaw) * eased),
            (game.xcam.fpPitch = this.initialPitch * (1 - eased))));
      else if (phase === 'reopen') this.car.userData.setOpen(mix(this.gap, 1, eased));
      else if (phase === 'board')
        ((this.z = mix(3.42, 0.02, smooth(clamp(fraction * 1.36)))),
          this.pan || (game.xcam.yaw = site.rot + PI * (1 - smooth(clamp((fraction - 0.55) / 0.45)))));
      else if (phase === 'ready' || phase === 'close' || phase === 'move') {
        this.walk(step);
        if (phase === 'close') {
          this.car.userData.setOpen(1 - eased);
        }
        if (phase === 'move') {
          const [distance, speed] = this.motion.at(this.t),
            up = this.h1 > this.h0;
          this.height = this.h0 + (up ? distance : -distance);
          this.speed = speed;
          const levels = site.levels;
          for (; up && this.floor < this.target && this.height >= levels[this.floor + 1][1];) this.floor++;
          for (; !up && this.floor > this.target && this.height <= levels[this.floor - 1][1];) this.floor--;
          game.audio?.liftMotor?.(speed);
        }
      } else
        phase === 'arrive'
          ? this.car.userData.setOpen(eased)
          : phase === 'leave'
            ? ((this.x = mix(this.outX, 0, smooth(clamp(fraction * 2.7)))),
              (this.z = mix(this.outZ, 3.47, smooth(clamp((fraction - 0.25) / 0.75)))))
            : phase === 'park' && this.car.userData.setOpen(1 - eased);
      if (this.t >= phaseSeconds - 1e-8) {
        if (phase === 'park') {
          this.finish();
          return;
        }
        const nextPhase = {
          open: 'board',
          reopen: 'ready',
          board: this.userBoard ? 'ready' : 'close',
          close: 'move',
          move: 'level',
          level: 'arrive',
          arrive: 'leave',
          leave: 'park',
        };
        this.change(nextPhase[phase]);
      }
    }
    if (this.v.ride === this) {
      this.render();
    }
  }
  skip() {
    if (this.userBoard && this.target === this.from && ['open', 'board', 'reopen'].includes(this.phase)) {
      this.advance(4);
      return;
    }
    if (this.selecting) {
      this.change('leave');
      return;
    }
    this.finish();
  }
  dispose() {
    const { G: game } = this.v;
    if (game.input) {
      game.input.onSceneTap = this.oldTap;
    }
    game.audio?.liftMotor?.(0);
    disposeModel(this.car);
    this.v.cabin = null;
  }
  finish() {
    const visit = this.v,
      { G: e, site } = visit;
    this.dispose();
    if (visit.index !== this.target) {
      visit.select(this.target);
      e.audio?.liftSound?.('ding', this.h1 > this.h0);
    }
    visit.plan.doors.visible = true;
    visit.ride = null;
    visit.state.view = this.view;
    e.world.visitInside = !visit.plan.out;
    const n = this.pan ? e.xcam.yaw : site.rot,
      o = e.xcam.fpPitch;
    visit.place(0, 3.47, this.h1, n - site.rot);
    e.xcam.fpPitch = o;
    e.avatar.visible = this.view !== 'first';
    if (this.target !== this.from) {
      e.hud.toast(site.name + ' · ' + site.levels[this.target][0] + '    ' + Math.round(this.h1) + ' 米');
    }
  }
}
