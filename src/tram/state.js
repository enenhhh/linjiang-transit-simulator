import { TramMaster } from './master.js';
import {tramStationInfo} from './public_info.js';
import { TramAudio } from './audio.js';
import { OVERSPEED, displaySpeed, nextRestriction } from './ops.js';
import {THREE} from './model.js';
import {terminal,stops,pos,pose,clamp,command,endIndex} from './ops.js';
const CAMERA_ICON =
  '<svg viewBox="0 0 24 24"><path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/></svg>';
const HUD_ICON = '<svg viewBox="0 0 24 24"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/></svg>';
const BELL_ICON =
  '<svg viewBox="0 0 24 24"><path d="M5 14V10a7 7 0 0 1 14 0v4l2 3H3Zm5 6q2 2 4 0M12 3V1"/></svg>';

const names=['驾驶台','车外','车厢','靠窗座位'];
const pad=n=>String(n).padStart(2,'0');
const L=(key,label,c='')=>'<button data-tram="'+key+'" class="'+c+'">'+label+'</button>';
// A green board for a preceding train is not this train's permission.
// Obstacle braking and emergency indications always take precedence.
const runningLimits = new Set(['线路放行', '弯道限速', '路口限速', '渡线']);

export class TramState{
 constructor(G){this.G=G;this.name='tram'}
 enter(previous, config) {
    const s = this.G,
      net = (this.net = s.traffic.trams);
    // An actual boarding holds a reference to the open car. A quick
    // start may reuse it but may never displace a different service.
    const i=config.index??0;
    // Materialize all in-service trains before adding a practice car.
    // An in-flight train must never be sent back to the depot by a quick start.
    if(!config.car&&!net.seeded&&Number.isFinite(s.tod))net.seed(s.tod);
    this.t=config.car || net.add(i,config.dir||1,config.role!=='manual',true);
    if(!this.t){
      const p=pos(stops[i].s);
      Object.assign(s.player,{x:p.x,z:p.z,h:p.h,y:.485,v:0});
      s.setState('onFoot',{yaw:p.h,blend:0});
      s.states.onFoot.tramRequest={index:i,dir:config.dir||1,role:config.role};
      s._arrivalTip=stops[i].name+' · 轨道占用，留在站台等候上车，走开可取消';
      s.hud.toast(s._arrivalTip);
      return;
    }
    if(config.car&&config.role==='manual')this.t.auto=false;
    if(!config.car&&this.t.operation==='scheduled'&&this.t.phase==='open'){
      // Retain the former direct-start boarding window at the terminus.
      this.t.hold=Math.max(this.t.hold,i===0||i===stops.length-1?9:12);
    }
    s.audio.tramWayside?.reset();
    this.oldCamera = [s.camera.fov, s.camera.near];
    this.timeScale = s.timeScale;
    s.timeScale = 1;
    this.ride = config.role === 'ride';
    this.clean = false;
    const o = this.t;
    net.focal = o;
    net.event = (ev, h) => this.event(ev, h);
    this.z = -2.22;
    this.eyeSide = this.eyeFore = 0;
    this.eyeSection = null;
    this.routeOpen = false;
    s.input.onSceneTap = () => {
      if (this.clean) {
        this.action('hud');
      }
    };
    this.msg = '';
    this.timer = 0;
    this.walk = 0;
    this.setView(this.ride ? 2 : 0);
    s.avatar.visible = false;
    Object.assign(s.player, pose(o), {
      y: 0,
      v: 0,
    });
    this.el = document.createElement('div');
    this.el.className = 'tram-hud ' + (this.ride ? 't1-passenger' : 't1-driver');
    s.hud.el.classList.add('t1mode');
    s.hud.el.append(this.el);
    const a =
      '<div class="t1-status t1-panel"><div class="t1-gauge"><strong></strong><small>km/h</small><b></b></div><div class="t1-txt"><strong></strong><small></small></div></div>';
    this.el.innerHTML =
      '<div class="t1-top"><div class="t1-panel t1-run"><button data-tram="route" title="全线站点与附近交通">T1</button><div><strong></strong><small></small></div></div>' +
      (this.ride ? '' : a) +
      '<div class="t1-panel t1-time"><span></span>' +
      (this.ride ? '' : L('time', 'CM') + L('camera', CAMERA_ICON) + L('hud', HUD_ICON)) +
      L('pause', 'Ⅱ') +
      '</div></div><div class="t1-bottom">' +
      (this.ride ? a : '') +
      '<div class="t1-controls"></div></div><div class="t1-msg" hidden></div><div class="t1-route" hidden></div>';
    this.lastPoint = null;
    this.alarmUntil = -1;
    this.alarming = false;
    this.ride ||
      this.el.insertAdjacentHTML(
        'beforeend',
        '<div class="t1-advice" hidden><b></b><div><strong></strong><small></small></div><i></i></div>'
      );
    this.handle = this.ride ? null : new TramMaster(this);
    if(this.handle)this.el.insertAdjacentHTML('beforeend','<div class="t1-steps">'+L('notchUp','牵引 ▲')+L('notchDown','制动 ▼')+L('notch0','惰行 0')+'</div>');
    if (this.handle) {
      s.input.onMaster = (code, action, down) => {
        if(down && !s.paused && ['doorL','doorR','doorClose'].includes(action)){
          if(action==='doorR'||(action==='doorClose')===(this.t.phase==='open'))this.action('interact');
          return true;
        }
        return this.handle.key(code,action,down);
      };
    }
    this.sound = null;
    this.audioWait = 0;
    this.updateAudio(0);
    this.q = c => this.el.querySelector(c);
    this.el.addEventListener('click', c => {
      const h = c.target.closest('[data-tram]');
      if (!h || s.paused) return;
      const d = h.dataset.tram;
      if (this.handle && ['notchUp','notchDown','notch0'].includes(d)) {
        this.handle.select(d==='notch0'?0:this.t.notch+(d==='notchUp'?1:-1));
      } else if (d === 'pause') {
        s.togglePause();
      } else {
        this.action(d);
      }
    });
    this.el.addEventListener('pointerdown', c => {
      const h = c.target.closest('button');
      if (!h || s.paused) return;
      const d = h.dataset.tram;
      if (['forward', 'back'].includes(d)) {
        h.setPointerCapture(c.pointerId);
        h.classList.add('pressed');
        if (d === 'forward' || d === 'back') {
          this.walk = d === 'forward' ? 1 : -1;
        }
        h.onlostpointercapture = () => {
          h.classList.remove('pressed');
          this.walk = 0;
        };
      }
    });
    this.controls();
    this.refresh();
    this.updateCamera(0);
  }
 exit() {
    if (!this.el) return;
    const t = this.G;
    this.cancelInput();
    t.input.onMaster = null;
    this.handle = null;
    this.endAlarm();
    this.sound?.dispose();
    this.sound = null;
    this.el.remove();
    this.el = null;
    t.hud.el.classList.remove('t1mode');
    if (this.t) {
      this.t.nextSign = '';
      this.t.auto = true;
      this.t.panic = this.t.trip = this.t.over = false;
      this.t.above = 0;
      this.t.notch = this.t.lever = 0;
    }
    const driver = this.net.view.models.get(this.t)?.driver;
    if (driver) {
      driver.visible = true;
    }
    this.net.focal = null;
    this.net.event = null;
    [t.camera.fov, t.camera.near] = this.oldCamera;
    t.camera.updateProjectionMatrix();
    t.timeScale = this.timeScale;
    t.input.onSceneTap = null;
    t.audio.update({
      inside: false,
      speed: 0,
      motorLoad: 0,
    });
  }
  cancelInput() {
    this.walk = 0;
    this.handle?.reset();
  }
 setView(view) {
    this.view = view;
    this.pitch = [0.207, 0.147, 0.026, 0.065][view];
    this.yaw = [0, -0.65, 0, 1.235][view];
    this.zoom = 1;
    this.walk = 0;
  }
 controls() {
    const train = this.t;
    let buttons = '';
    if (this.ride)
      ((buttons =
        L('camera', names[this.view] + ' ↻') +
        L('hud', '净屏') +
        L('seat', this.view === 3 ? '起身' : '就座') +
        L('exit', '下车', 'go')),
        this.view === 2 && (buttons += L('back', '后退') + L('forward', '前进', 'go')));
    else {
      const n = this.q('[data-tram=time]');
      n.textContent = train.auto ? 'ATO 自动' : 'CM 手动';
      n.title = train.auto ? '接管电车 (T)' : '交给 AI 驾驶 (T)';
      n.classList.toggle('ato', train.auto);
      const o = train.i === endIndex(train.dir);
      if (!train.auto && train.phase !== 'run') {
        if (train.phase === 'ready' && o) {
          buttons += L('gearR', '换端折返', 'go');
        } else {
          if (train.phase !== 'opening') {
            buttons += L(
              'interact',
              train.phase === 'open' ? '关门' : train.phase === 'closing' ? '重开门' : '开门',
              'go'
            );
          }
        }
      }
      buttons +=
        L('horn', BELL_ICON, 't1-bell') +
        L('space', train.panic ? '缓解' : '急停', 'eb' + (train.panic ? ' pressed' : ''));
      this.handle.refresh();
    }
    this.controlPhase = train.phase;
    this.q('.t1-controls').innerHTML = buttons;
    const s = {
      hud: '净屏，轻触画面恢复',
      camera: '切换视角 (C)',
      horn: '警铃 (H)',
      space: '紧急制动 / 缓解 (空格)',
      pause: '暂停',
      route: '线路与周边交通 (M)',
    };
    for (const n of this.el.querySelectorAll('button')) {
      const o = s[n.dataset.tram];
      if (o) {
        n.title = o;
        n.setAttribute('aria-label', o);
      }
    }
  }
 notice(s,n=3){this.msg=s;this.timer=n;this.q('.t1-msg').textContent=s;this.q('.t1-msg').hidden=false}
 event(event, train) {
    const s = this.G,
      name = stops[train.i].name;
    if (event === 'trip') {
      this.cancelInput();
      this.controls();
      this.refresh();
    }
    if (event === 'open') {
      this.sound?.chime();
    }
    if (event === 'stop' || event === 'reverse') {
      this.cancelInput();
    }
    if (!this.ride && this.controlPhase !== train.phase) {
      this.controls();
    }
    if (this.routeOpen && ['depart', 'reverse', 'open'].includes(event)) {
      this.route(true);
    }
    if (event === 'reverse') {
      this.z = -this.z;
      this.notice('已换端　往 ' + terminal(train).name);
    }
    if (event === 'depart' || event === 'near' || event === 'open') {
      const c =
          event === 'depart'
            ? '下一站，' + name
            : event === 'near'
              ? name + '，即将到站'
              : name + '，到了。';
      s.ann?.say?.(c, {
        flush: true,
        priority: 2,
      });
    }
  }
 route(show){
  const r=this.q('.t1-route'),t=this.t;
  this.routeOpen=show;r.hidden=!show;if(!show)return;
  const rows=stops.map((st,i)=>{
   const info=tramStationInfo(this.G.city,i),m=info?.metro?.[0],mw=info?.metroWalks?.[0],bus=info?.bus?.flatMap(b=>b.lines)||[],walk=info?.walks?.[0];
   return '<div class="'+(i===t.i?'here':(i-t.i)*t.dir<0?'past':'')+'"><b>'+pad(i+1)+'</b><strong>'+st.name+'</strong><span>'+(walk?'步行接驳 '+walk.name+' · '+Math.round(walk.m)+' m<br>':'')+(mw?'步行接驳地铁 '+mw.name+' '+mw.label+' · '+Math.round(mw.m)+' m<br>':m?'附近地铁 '+m.name+' '+m.label+' · '+m.m+' m<br>':'')+[...new Set(bus)].join('　')+'</span></div>';
  });
  if(t.dir<0)rows.reverse();
  r.innerHTML='<header><b>T1　江南文体线</b>'+L('route','关闭')+'</header><small>沿线接驳 · 周边交通</small>'+rows.join('');
  r.scrollTop=Math.max(0,r.querySelector('.here').offsetTop-126)
 }
 action(action, event = {}) {
    if (event.down === false) return;
    const s = this.G,
      train = this.t;
    if (action === 'help' && event.code !== 'KeyH') {
      this.notice(
        this.ride
          ? 'W / S 走动 · C 视角 · F 下车 · M 线路 · 0 净屏'
          : 'W / S 调级 · 0 惰行 · 1 B7 · 2 FB · E 车门 · Q 开 · Z 关 · 空格急停 · T 模式 · H 铃 · R 折返 · C 视角',
        6
      );
      return;
    }
    if (action === 'route' || action === 'phone') {
      this.route(!this.routeOpen);
      return;
    }
    if (action === 'hud' || action === (this.ride ? 'pick0' : 'pick6')) {
      this.cancelInput();
      this.clean = !this.clean;
      this.el.classList.toggle('t1-clean', this.clean);
      return;
    }
    if (action === 'view' || action === 'camera' || action === 'seat' || /^pick[1234]$/.test(action)) {
      let a =
        action === 'seat'
          ? this.view === 3
            ? 2
            : 3
          : action.startsWith('pick')
            ? +action[4] - 1
            : (this.view + 1) % 4;
      this.setView(a);
      this.controls();
      return;
    }
    if (this.ride) {
      if (action === 'exit' || action === 'interact') {
        if (train.stopped < 0 || train.door < 0.96) {
          this.notice('请在到站开门后下车');
          return;
        }
        const pt = pos(train.s),
          r = pt.x + Math.cos(pt.h) * 0.93,
          l = pt.z - Math.sin(pt.h) * 0.93;
        Object.assign(s.player, {
          x: r,
          z: l,
          h: pt.h,
          y: 0.49,
          v: 0,
        });
        s.setState('onFoot', {
          lastTram:train,
          yaw: pt.h,
          blend: 0,
        });
        s.hud.toast(stops[train.i].name + ' · 已下车');
        return;
      }
      return;
    }
    if (action === 'horn') {
      this.sound?.bell();
      return;
    }
    if (action === 'time') {
      this.cancelInput();
      if (!command(train, 'auto')) return this.notice('超速制停后请先缓解', 1.5);
      this.controls();
      this.notice(train.auto ? 'AI 已接管' : '手动驾驶　上推牵引 · 回 0 惰行 · 下拉制动');
    }
    if (action === 'interact') {
      if (command(train, 'door')) {
        this.cancelInput();
        this.controls();
      } else {
        this.notice(train.stopped < 0 ? '行驶中禁止开门' : '请等待乘客上下车', 1.6);
      }
    }
    if (action === 'space') {
      this.cancelInput();
      if (!command(train, 'panic')) return this.notice('列车停稳后才能缓解', 1.5);
      this.controls();
      this.refresh();
    }
    if (action === 'gearR') {
      if (command(train, 'reverse')) {
        this.net.complete(train);
        this.event('reverse', train);
      } else {
        this.notice('到达终点，完成上下客并关门后折返');
      }
    }
  }
 look(dx, dy, zoom) {
    this.yaw += dx * (this.view === 0 ? -0.004 : 0.004);
    this.pitch = clamp(this.pitch + dy * 0.003, -1.1, 1.1);
    if (this.view === 0) {
      this.yaw = clamp(this.yaw, -1.4, 1.4);
    }
    this.zoom = clamp(this.zoom + zoom * 0.065, 0.55, 1.6);
  }
 location(){return {...pose(this.t),y:0}}
 speed(){return this.t.v}
 playerObstacle(){return {...this.location(),speed:0,noHash:true,len:0,wid:0}}
 update(dt, phone) {
    const s = this.G,
      train = this.t;
    if (!phone) this.handle?.update(dt);
    if (this.ride && this.view === 2 && !phone) {
      const a = s.input.move();
      this.z = clamp(
        this.z + dt * 2 * (this.walk || a.y * Math.cos(this.yaw) + a.x * Math.sin(this.yaw)),
        -11.92,
        11.92
      );
    }
    Object.assign(s.player, pose(train));
    if (this.timer > 0 && (this.timer -= dt) <= 0) {
      this.q('.t1-msg').hidden = true;
    }
    if ((this.cool = (this.cool || 0) - dt) <= 0) {
      this.cool = 0.1;
      this.refresh();
    }
  }
 updateAudio(dt = 0) {
    const audio = this.G.audio;
    if (!(audio != null && audio.ctx) || audio.paused || audio.ctx.state !== 'running') return;
    this.sound || (this.sound = new TramAudio(audio));
    if (this.sound.view !== this.view || (this.audioWait -= dt) <= 0) {
      this.audioWait = 0.25;
      audio.update({
        inside: this.view !== 1,
        speed: 0,
        motorRpm: 0,
        motorLoad: 0,
        ready: false,
        raining: this.G.weather === 'rain',
      });
    }
    const s = this.t;
    this.sound.update(s, this.view);
    if (!this.ride && !s.auto && (s.over || (s.trip && s.v > 0.01))) {
      const n = audio.ctx.currentTime;
      if (n >= this.alarmUntil) {
        const o = audio.playBusSafetyWarning('overspeed', {
          inside: true,
        });
        this.alarming = o > 0;
        this.alarmUntil = n + (o ? o + 0.6 : 0.25);
      }
    } else this.endAlarm();
  }
  endAlarm() {
    if (this.alarming) {
      this.G.audio.stopBusSafetyWarning();
    }
    this.alarming = false;
    this.alarmUntil = -1;
  }
  advice() {
    const train = this.t,
      query = this.q,
      panel = query('.t1-advice'),
      warning = train.trip || train.over;
    this.el.classList.toggle('t1-overspeed', warning);
    const o = nextRestriction(train);
    train.nextSign =
      !warning && o && train.permit === '线路放行'
        ? '前方 ' + o.kmh + ' · ' + Math.ceil(o.dist) + ' m'
        : '';
    const a = train.phase === 'run' && train.lever > 0 && train.v * 3.6 >= train.limit - 5;
    if (train.auto || (!warning && !o && !a)) {
      panel.hidden = true;
      return;
    }
    let r,
      l,
      c,
      h = 1,
      d = 'normal';
    if (warning)
      ((d = 'alarm'),
        (r = train.trip ? 'EB' : String(train.limit)),
        (l = train.trip ? '超速制停' : '超速 +' + (displaySpeed(train) - train.limit).toFixed(1) + ' km/h'),
        (c = train.trip
          ? train.v > 0.001
            ? '紧急制动中 · 停稳后缓解'
            : '已停稳 · 点缓解或按空格'
          : train.above
            ? '制停倒计时 ' + (OVERSPEED.grace - train.above).toFixed(1) + ' s'
            : '请减速至 ' + train.limit + ' km/h'),
        train.above && !train.trip && (h = clamp(1 - train.above / OVERSPEED.grace, 0, 1)));
    else if (o) {
      const { drop: f, point: u, kmh: p, dist: m, brake: g, advice: A, horizon: y } = o;
      r = String(p);
      h = clamp(m / y, 0, 1);
      l = (f ? (p === 20 ? '前方弯道' : '前方路口') : '限速上调') + '　' + Math.ceil(m) + ' m';
      d = f ? (g ? 'brake' : 'caution') : 'normal';
      c = f
        ? g
          ? '建议 ' + A + ' 制动'
          : a
            ? '收牵引 · 准备减速'
            : train.v * 3.6 > p
              ? '准备减速'
              : '保持限速内运行'
        : '通过后可提速';
      if (f && u !== this.lastPoint && this.sound && train.v > 0.5) {
        this.sound.approach();
        this.lastPoint = u;
      }
    } else ((r = String(train.limit)), (l = '接近限速'), (c = '建议回 0 惰行'), (d = 'caution'));
    panel.hidden = false;
    panel.dataset.level = d;
    panel.querySelector('b').textContent = r;
    panel.querySelector('strong').textContent = l;
    panel.querySelector('small').textContent = c;
    panel.querySelector('i').style.transform = 'scaleX(' + h + ')';
  }

 refresh() {
    const train = this.t,
      net = this.net,
      stop = stops[train.i],
      seconds = net.seconds ?? this.G.tod * 3600;
    if (!this.ride && this.controlPhase !== train.phase) {
      this.controls();
    }
    this.handle?.refresh();
    this.ride || this.advice();
    const text = (key, p) => {
        const m = this.q(key);
        if (m.textContent !== String(p)) {
          m.textContent = p;
        }
      },
      a = Math.abs(stop.s - train.s),
      at = train.stopped >= 0,
      pr = train.priority;
    text('.t1-run strong', (at ? '本站　' : '下站　') + stop.name + (at ? '' : '　' + Math.ceil(a) + ' m'));
    text('.t1-run small', (this.ride ? '乘坐' : '江南文体线') + '　·　往 ' + terminal(train).name);
    text(
      '.t1-time span',
      pad(Math.floor(seconds / 3600) % 24) +
        ':' +
        pad(Math.floor(seconds / 60) % 60) +
        ':' +
        pad(Math.floor(seconds) % 60)
    );
    const gauge = this.q('.t1-gauge'), hide = this.ride && !this.G.settings.showRideSpeed;
    if (gauge.hidden !== hide) gauge.hidden = hide;
    if (!hide) {
      text('.t1-gauge strong', displaySpeed(train));
      text('.t1-gauge b', train.limit);
    }
    let note =
      {
        parked: '停稳 · 请开门',
        ready: train.i === endIndex(train.dir) ? '请折返' : '车门锁闭 · 可牵引',
        open: train.auto
          ? '车门开启　' + Math.ceil(train.hold) + ' s'
          : train.hold > train.initial - 3
            ? '乘客上下车'
            : '请关门发车',
        closing: '车门关闭中',
        opening: '车门开启中',
      }[train.phase] || train.permit;
    if (train.trip) {
      note = '超速制停';
    } else {
      if (train.panic) {
        note = '紧急制动';
      } else {
        if (train.over) {
          note = '超速报警';
        } else {
          if (train.auto && train.phase === 'ready') {
            note = '车门锁闭';
          }
        }
      }
    }
    let detail;
    if (at) detail = '上 ' + train.board + '　下 ' + train.alight;
    else if (!pr) detail = pad(train.i + 1) + ' / 19 站';
    else if (train.trip || train.panic || train.over || (train.permit && !runningLimits.has(train.permit))) {
      detail = '暂缓通行';
    } else {
      const aspect = net.gateAspect?.(pr.node, train.dir);
      if (pr.ready && (!net.gateAspect || aspect === 2)) detail = '优先通行';
      else {
        detail = pr.reason || (aspect === 0 ? '等待道路放行' : '请求优先');
        if (note === '线路放行') note = '等待许可';
      }
    }
    text('.t1-txt strong', note);
    text('.t1-txt small', train.load + ' 人　' + detail);
  }
 updateCamera(dt = 0){
  const t=this.t,c=this.G.camera,idx=this.view;
  const driver=this.net.view.models.get(t)?.driver;if(driver)driver.visible=idx!==0;
  const set=(fov)=>{if(c.fov!==fov||c.near!==.044){c.fov=fov;c.near=.044;c.updateProjectionMatrix()}};
  if(idx===1){
   this.eyeSection=null;this.eyeSide=this.eyeFore=0;
   set(53);const p=pose(t,5.65*Math.cos(this.yaw)),h=p.h+this.yaw,r=this.zoom*20.68,dy=Math.sin(this.pitch)*r;
   c.position.set(p.x+r*Math.sin(h)*Math.cos(this.pitch),Math.max(.45,1.7+dy),p.z+r*Math.cos(h)*Math.cos(this.pitch));
   c.lookAt(p.x,1.64,p.z);return
  }
  const z=idx===0?12.96:idx===3?-.415:this.z;
  const k=z>5?1:z< -5?-1:0,g=this.net.view.models.get(t)?.parts[k+1].g;
  const a=pose(t,k*10),h=g?.rotation.y??a.h,x=idx===3?-.93:0,y=idx===3?1.66:idx===0?2.015:2.016;
  // Body-relative head compliance. Sample the occupied section, not
  // look input. View changes, articulation boundaries and reversals
  // are not lateral acceleration. No change to the train or its envelope.
  if(dt>0){
   const rate=this.eyeSection===k && this.eyeDir===t.dir && this.eyeView===idx ? Math.sin(h-this.eyeH)/dt : 0;
   const gain=1-Math.exp(-dt*6), flex=idx===2?.029:idx===3?.014:.008;
   this.eyeSide+=(clamp(-rate*t.v*flex,-.064,.064)-this.eyeSide)*gain;
   this.eyeFore+=(clamp(-t.a*flex,-.055,.055)-this.eyeFore)*gain;
  }
  this.eyeSection=k;this.eyeDir=t.dir;this.eyeView=idx;this.eyeH=h;
  const fore=z-10*k+this.eyeFore,side=x+this.eyeSide;
  c.position.set((g?.position.x??a.x)+Math.sin(h)*fore+side*Math.cos(h),y,(g?.position.z??a.z)+Math.cos(h)*fore-side*Math.sin(h));
  const yaw=h+this.yaw;
  c.lookAt(c.position.x+Math.sin(yaw),y-Math.tan(this.pitch),c.position.z+Math.cos(yaw));set(clamp((idx===0?67:72)*this.zoom,40,92))
 }
}
