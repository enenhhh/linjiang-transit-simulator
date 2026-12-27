// 步行模式下进楼、换层、视角与交互的入口。
import { visitSites, insidePlan, moveInside } from './visit_sites.js';
import { disposeModel, entrance, buildFloor } from './visit_interior.js';
import { LiftRide } from './visit_lift.js';

const PI = Math.PI;
const clamp = (i, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, i));
export class BuildingVisit {
  constructor(state) {
    this.state = state;
    this.G = state.G;
    this.sites = visitSites(this.G.city);
    this.floors = [];
    this.inside = false;
  }
  approach() {
    if (this.inside) return;
    const { player, scene } = this.G;
    let nearest,
      limit = 77;
    for (const a of this.sites) {
      if (Math.abs(a.x - player.x) > 100 || Math.abs(a.z - player.z) > 100) continue;
      const r = a.local(player),
        l = Math.hypot(r.x, r.z - a.front);
      if (l < limit) {
        nearest = a;
        limit = l;
      }
    }
    if (this.site !== nearest) {
      disposeModel(this.entry);
      this.entry = null;
      this.site = nearest;
      if (nearest) {
        this.entry = entrance(nearest);
        scene.add(this.entry);
      }
    }
    this.atDoor = false;
    if (!nearest) return;
    const site = nearest.local(player);
    this.atDoor = Math.abs(site.x) < 2.65 && site.z >= nearest.front - 0.1 && site.z <= nearest.front + 4.6;
  }
  place(t, e, s, heading) {
    const { G: o, site } = this,
      player = o.player;
    Object.assign(player, site.point(t, e), {
      y: s,
      h: heading + site.rot,
      v: 0,
      vy: 0,
      kx: 0,
      kz: 0,
      stagger: 0,
      edgeHint: null,
    });
    o.xcam.yaw = player.h;
    o.xcam.fpPitch = 0;
    o.xcam._blendT = 1;
    o.avatar.position.set(player.x, s, player.z);
    o.avatar.rotation.set(0, player.h, 0);
  }
  select(index) {
    const site = this.site;
    if (site.wood) {
      if (!this.floors.length)
        for (let n = 0; n < site.levels.length; n++) {
          const o = buildFloor(site, n);
          this.G.scene.add(o.root);
          this.floors.push(o);
        }
      this.plan = this.floors[index];
    } else
      (disposeModel(this.plan?.root),
        (this.plan = buildFloor(site, index)),
        this.G.scene.add(this.plan.root));
    this.page = Math.floor(index / 12);
    this.index = index;
    this.G.world.visitInside = !this.plan.out;
  }
  enter() {
    if (!this.atDoor || this.inside) return;
    const { G: t, state, site } = this;
    this.savedView = state.view;
    this.inside = true;
    this.atDoor = false;
    this.zoom = false;
    state.near = {};
    state.onCw = null;
    state.onRoad = false;
    state.platformPA.leave();
    t.traffic.setPlayerCrosswalk(null);
    if (t.busWait) {
      t.setBusWait(null);
    }
    this.select(0);
    state.view = 'first';
    t.avatar.visible = false;
    this.place(0, this.plan.front - 1.55, this.plan.h, PI);
    t.hud.toast(site.wood ? '向前走到旋梯旁，选择要去的楼层' : '向前走到电梯前，选择要去的楼层');
  }
  outside() {
    const site = this.site;
    if (!site || !this.inside) return;
    const distance = site.wood ? 12.4 : site.front + 2.45,
      point = site.point(0, distance);
    this.place(0, distance, this.G.wq.groundY(point.x, point.z), 0);
    this.state.view = this.savedView;
    this.G.avatar.visible = this.savedView !== 'first';
    this.clear();
    this.approach();
    this.state._scanT = 0;
  }
  clear() {
    if (this.floors.length) {
      this.floors.forEach(n => disposeModel(n.root));
      this.floors = [];
    } else {
      disposeModel(this.plan?.root);
    }
    this.ride?.dispose?.();
    disposeModel(this.entry);
    this.ride = this.entry = this.plan = this.cabin = this.site = null;
    this.inside = this.atDoor = this.zoom = false;
    if (this.G.world) {
      this.G.world.visitInside = false;
    }
  }
  point() {
    return this.site.local(this.G.player);
  }
  get atLift() {
    const { x: t, z: e } = this.point();
    return this.site.wood
      ? Math.hypot(t, e) < Math.min(4.15, this.plan.front - 1)
      : Math.abs(t) < 2.9 && e >= 2.45 && e < 5.65;
  }
  get exitDoor() {
    const { x: t, z: e } = this.point();
    return !this.index && Math.abs(t) < 2.8 && e > this.plan.front - 2.75;
  }
  get byWindow() {
    const { x: t, z: e } = this.point(),
      plan = this.plan;
    return (
      this.index > 0 &&
      (plan.radius
        ? Math.hypot(t, e) > plan.radius - 2
        : Math.abs(t) > plan.width - 2 || Math.abs(e) > plan.depth - 2)
    );
  }
  to(index) {
    if (
      this.ride ||
      !this.inside ||
      !this.atLift ||
      !Number.isInteger(index) ||
      index === this.index ||
      !this.site.levels[index]
    )
      return;
    if (!this.site.wood) {
      this.ride = new LiftRide(this, index);
      return;
    }
    const fromIndex = this.index,
      site = this.site,
      fromHeight = this.plan.h,
      toHeight = site.levels[index][1];
    this.ride = {
      from: fromIndex,
      target: index,
      h0: fromHeight,
      h1: toHeight,
      t: 0,
      seconds: Math.abs(index - fromIndex) * 3.85,
      view: this.state.view,
    };
    this.state.view = 'first';
    this.G.avatar.visible = false;
    this.zoom = false;
    this.place(0, 1.27, fromHeight, (PI / 2) * Math.sign(index - fromIndex));
    this.G.world.visitInside = true;
  }
  advance(dt) {
    const ride = this.ride,
      site = this.site,
      { G: n } = this;
    if (!site.wood) {
      ride.advance(dt);
      return;
    }
    ride.t = Math.min(ride.seconds, ride.t + dt);
    const o = ride.t / ride.seconds,
      a = ride.from + (ride.target - ride.from) * o,
      r = Math.min(5, Math.floor(a)),
      l = 2 * PI * a,
      c = site.levels[r][1] + (site.levels[r + 1][1] - site.levels[r][1]) * (a - r),
      h = 1.29 * Math.sin(l),
      d = 1.29 * Math.cos(l);
    Object.assign(n.player, site.point(h, d), {
      y: c,
      h: site.rot + l + (Math.sign(ride.target - ride.from) * PI) / 2,
    });
    n.xcam.yaw = n.player.h;
    n.xcam.fpPitch = ride.target > ride.from ? 0.13 : -0.32;
    if (o < 1) return;
    {
      this.select(ride.target);
      this.ride = null;
      this.state.view = ride.view;
      this.place(0, 2.74, ride.h1, 0);
      n.avatar.visible = ride.view !== 'first';
      n.hud.toast(site.name + ' · ' + site.levels[ride.target][0] + '    ' + Math.round(ride.h1) + ' 米');
    }
  }
  move(t, e) {
    const start = this.point(),
      end = this.site.local({ x: t, z: e }),
      point = moveInside(this.plan, start, end.x, end.z);
    if (Math.hypot(point.x - this.G.player.x, point.z - this.G.player.z) > 0.001) {
      this.zoom = false;
    }
    return point;
  }
  camera(dt) {
    const { G: e, state, plan } = this,
      camera = e.xcam,
      player = e.player;
    if (this.zoom || state.view === 'first' || this.ride)
      ((e.avatar.visible = false),
        camera.firstPerson(
          dt,
          {
            x: player.x,
            y:
              player.y +
              e.avatar.userData.height * 0.93 +
              0.017 * Math.sin(player.phase * 2) * Math.min(1, player.v / 2),
            z: player.z,
          },
          { fov: this.zoom ? 31 : 76 }
        ));
    else {
      const r = camera.yaw - this.site.rot,
        l = this.point(),
        c = clamp(camera.pitch, -0.35, 0.68);
      let h = 0;
      for (
        let u = 0.12;
        u <= Math.min(4.4, camera.dist) &&
        !(
          !insidePlan(plan, l.x - u * Math.sin(r), l.z - u * Math.cos(r), 0.13) ||
          1.55 + u * Math.tan(c) > plan.head - 0.19
        );
        u += 0.12
      )
        h = u;
      e.avatar.visible = h > 0.56;
      const d = Math.sin(camera.yaw),
        f = Math.cos(camera.yaw);
      camera._apply(
        dt,
        player.x - h * d,
        player.y + 1.55 + h * Math.tan(c),
        player.z - h * f,
        player.x + 1.2 * d,
        player.y + 1.47,
        player.z + 1.2 * f,
        68
      );
    }
  }
  status() {
    const site = this.site,
      ride = this.ride,
      player = this.G.player;
    if (ride && !site.wood)
      return {
        mode: site.name + ' · 客梯',
        icon: 'walk',
        liftFloor: ride.floor + 1,
        sub:
          ride.label +
          ' · ' +
          Math.round(player.y) +
          ' m' +
          (ride.phase === 'move' ? ' · ' + ride.speed.toFixed(1) + ' m/s' : ''),
      };
    const n = ride ? '旋梯 → ' + site.levels[ride.target][0] : site.levels[this.index][0];
    return {
      mode: site.name,
      icon: 'walk',
      speed: player.v * 3.6,
      sub: n + ' · ' + Math.round(player.y) + ' m',
    };
  }
  prompts() {
    if (!this.inside)
      return [
        { key: 'E', text: '进入' + this.site.name, action: 'interact', short: '进入' + this.site.name },
      ];
    const site = this.site;
    if (this.ride?.selecting)
      return [
        { action: 'liftMenu', text: this.ride.menu ? '收起楼层' : '全部楼层' },
        { action: 'interact', key: 'E', text: '出电梯' },
      ];
    if (this.ride?.phase === 'close')
      return [
        { action: 'reopen', short: '重新开门', text: '重新开门' },
        { action: 'finishVisitRide', short: '跳过行程', text: '正在关门' },
      ];
    if (this.ride && !site.wood)
      return [
        {
          action: 'finishVisitRide',
          short: this.ride.userBoard && this.ride.target === this.ride.from ? '快进' : '跳过行程',
          text: this.ride.label + ' · ' + site.levels[this.ride.target][0],
        },
      ];
    if (this.ride)
      return [
        {
          action: 'finishVisitRide',
          short: '跳过行程',
          text:
            (site.wood ? '旋梯' : '电梯') +
            (this.ride.h1 > this.ride.h0 ? '上行' : '下行') +
            '  ·  ' +
            Math.round(this.G.player.y) +
            ' 米',
        },
      ];
    if (this.exitDoor)
      return [{ key: 'E', text: site.highrise ? '返回街道' : '返回广场', action: 'interact' }];
    if (this.atLift) {
      const a = this.index === site.levels.length - 1 ? this.index - 1 : this.index + 1;
      if (!site.wood) return [{ key: 'E', action: 'boardLift', text: '进电梯' }];
      const r = [
        {
          key: 'E',
          text: (a > this.index ? '上楼' : '下楼') + ' · ' + site.levels[a][0],
          action: 'interact',
          short: a > this.index ? '上楼' : '下楼',
          touch: false,
        },
      ];
      if (this.index > 0 && a > this.index) {
        r.push({ text: '下一层', action: 'visitDown', short: '下楼', touch: false });
      }
      if (this.index > 1) {
        r.push({ text: '回首层', action: 'visitGround' });
      }
      return r;
    }
    if (this.byWindow) return [{ key: 'E', text: this.zoom ? '收起望远镜' : '望远镜', action: 'interact' }];
    const ride = this.point(),
      s = Math.round(Math.hypot(ride.x, ride.z - (site.wood ? 2.7 : 3.42)));
    return [
      {
        text:
          (site.wood ? '中央旋梯' : '中央电梯正面') +
          ' · ' +
          s +
          ' m' +
          (this.index ? '' : '   /   正门可返回广场'),
        dim: true,
      },
    ];
  }
  panel() {
    if (!this.inside || (this.ride ? !(this.ride.selecting && this.ride.menu) : !this.atLift)) return '';
    const site = this.site;
    if (site.highrise) {
      const e = site.levels.length,
        s = this.page * 12,
        n = Math.min(e, s + 12),
        o = (c, h) =>
          '<button data-a="visitFloor" data-id="' +
          c +
          '" aria-label="' +
          site.levels[c][0] +
          '" ' +
          (c === this.index ? 'disabled' : '') +
          '>' +
          h +
          '</button>',
        a = (c, h) =>
          '<button data-a="visitPage" data-id="' +
          c +
          '" ' +
          (s + c * 12 < 0 || s + c * 12 >= e ? 'disabled' : '') +
          '>' +
          h +
          '</button>',
        r = site.tower
          ? [
              [0, '1F 大堂'],
              [77, '78F 酒店'],
              [107, '108F 观景'],
            ]
          : [
              [0, '1F 大堂'],
              [2, '3F 客房'],
              [e - 1, e + 'F 餐厅'],
            ];
      let l = '';
      for (let c = s; c < n; c++) l += o(c, c + 1);
      return (
        '<div class="xp-card visit-panel high-lift"><h3>' +
        site.levels[this.index][0] +
        '</h3><div class="lift-links">' +
        r.map(c => o(...c)).join('') +
        '</div><div class="lift-pages">' +
        a(-1, '◀') +
        '<span>' +
        (s + 1) +
        ' – ' +
        n +
        ' F</span>' +
        a(1, '▶') +
        '</div><div class="lift-keys">' +
        l +
        '</div></div>'
      );
    }
    return (
      '<div class="xp-card visit-panel"><h3>' +
      (site.wood ? '旋梯登塔' : '选择楼层') +
      '</h3>' +
      site.levels
        .map(
          ([e, s], n) =>
            '<button type="button" class="row' +
            (this.index === n ? ' on' : '') +
            '" data-a="visitFloor" data-id="' +
            n +
            '" ' +
            (this.index === n ? 'disabled' : '') +
            '><b>' +
            e +
            '</b><span>' +
            Math.floor(s) +
            ' m</span></button>'
        )
        .reverse()
        .join('') +
      '</div>'
    );
  }
  action(action, event) {
    if (!this.inside)
      return (this.approach(), action === 'interact' && this.atDoor ? (this.enter(), true) : false);
    if (this.ride) {
      const s = this.ride;
      return action === 'reopen' && s.phase === 'close'
        ? (s.reopen(), true)
        : (s.selecting
            ? (action === 'liftMenu' && (s.menu = !s.menu),
              action === 'visitPage' &&
                (this.page = clamp(
                  this.page + Number(event.id),
                  0,
                  Math.floor((this.site.levels.length - 1) / 12)
                )),
              action === 'visitFloor' && s.choose(Number(event.id)),
              action.startsWith('pick') && s.choose(Math.max(0, Number(action.slice(4)) - 1)),
              (action === 'exit' || action === 'interact') && s.choose(this.index))
            : (action === 'finishVisitRide' || action === 'interact') &&
              (this.site.wood ? this.advance(s.seconds) : s.skip()),
          true);
    }
    if ((action === 'boardLift' || action === 'interact') && !this.site.wood && this.atLift)
      return ((this.ride = new LiftRide(this, null)), true);
    if (action.startsWith('pick') && this.atLift) {
      const s = Number(action.slice(4));
      this.to(s === 0 ? 0 : s - 1);
    }
    return action === 'camera' || action === 'view'
      ? ((this.state.view = this.state.view === 'first' ? 'third' : 'first'),
        (this.zoom = false),
        (this.G.xcam.fpPitch = 0),
        true)
      : (action === 'visitPage' &&
          this.atLift &&
          (this.page = clamp(
            this.page + Number(event.id),
            0,
            Math.floor((this.site.levels.length - 1) / 12)
          )),
        action === 'visitFloor' && this.to(Number(event.id)),
        action === 'visitDown' && this.to(this.index - 1),
        action === 'visitGround' && this.to(0),
        action === 'exit' && this.atLift && this.index > 0
          ? (this.to(0), true)
          : ((action === 'interact' || action === 'exit') &&
              (this.exitDoor
                ? this.outside()
                : this.atLift
                  ? this.to(this.index === this.site.levels.length - 1 ? this.index - 1 : this.index + 1)
                  : this.byWindow
                    ? (this.zoom = !this.zoom)
                    : this.G.hud.toast('靠近中央升降区选择楼层，首层正门可离开')),
            true));
  }
}
