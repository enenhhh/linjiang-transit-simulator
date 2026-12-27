// 有轨电车主控制器。触屏与键盘共用级位和牵引联锁。
import { NOTCH_MIN, NOTCH_MAX, notchLabel } from '../metro/notches.js';
import { clamp, setNotch } from './ops.js';

const RANGE = NOTCH_MAX - NOTCH_MIN;
const marker = notch => ((NOTCH_MAX - notch) * 100) / RANGE + '%';
const presets = { notch0: 0, notchB7: -7, notchFB: -8 };
export class TramMaster {
  constructor(state) {
    this.state = state;
    const el = (this.el = document.createElement('div'));
    el.className = 't1-master';
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-orientation', 'vertical');
    el.setAttribute('aria-label', '主控手柄，上推牵引，下拉制动，松手保持');
    el.setAttribute('aria-valuemin', NOTCH_MIN);
    el.setAttribute('aria-valuemax', NOTCH_MAX);
    el.tabIndex = 0;
    this.track = document.createElement('div');
    this.track.className = 't1-track';
    el.append(this.track);
    for (let notch = NOTCH_MAX; notch >= NOTCH_MIN; notch--) {
      const tick = document.createElement('span');
      tick.textContent = notchLabel(notch);
      tick.style.top = marker(notch);
      tick.dataset.n = notch;
      tick.className = notch > 0 ? 'pull' : notch === 0 ? 'zero' : notch === NOTCH_MIN ? 'fast' : 'service';
      this.track.append(tick);
    }
    this.grip = document.createElement('b');
    this.track.append(this.grip);
    state.el.append(el);
    this.refresh();
    const startDrag = (id, clientY, event) => {
        if (state.G.paused || this.pointer != null) return;
        if (event.cancelable) {
          event.preventDefault();
        }
        event.stopPropagation();
        this.pointer = id;
        this.held = null;
        this.rect = this.track.getBoundingClientRect();
        const current = state.t.notch,
          onGrip = event.target === this.grip;
        this.offset = onGrip
          ? clientY - this.rect.top - (this.rect.height * (NOTCH_MAX - current)) / RANGE
          : 0;
        onGrip || this.seek(clientY);
      },
      moveDrag = (id, clientY, event) => {
        if (this.pointer === id) {
          if (event.cancelable) {
            event.preventDefault();
          }
          this.seek(clientY);
        }
      },
      endDrag = id => {
        if (this.pointer === id) {
          this.pointer = null;
        }
      };
    el.addEventListener('pointerdown', event => {
      event.pointerType === 'touch' ||
        event.button !== 0 ||
        (startDrag(event.pointerId, event.clientY, event),
        this.pointer === event.pointerId && el.setPointerCapture(event.pointerId));
    });
    el.addEventListener('pointermove', event => moveDrag(event.pointerId, event.clientY, event));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      el.addEventListener(type, event => endDrag(event.pointerId));
    el.addEventListener(
      'touchstart',
      event => {
        const touch = event.changedTouches[0];
        startDrag('t' + touch.identifier, touch.clientY, event);
      },
      { passive: false }
    );
    el.addEventListener(
      'touchmove',
      event => {
        for (const touch of event.changedTouches) moveDrag('t' + touch.identifier, touch.clientY, event);
      },
      { passive: false }
    );
    for (const type of ['touchend', 'touchcancel'])
      el.addEventListener(type, event => {
        for (const touch of event.changedTouches) endDrag('t' + touch.identifier);
      });
  }
  seek(clientY) {
    const progress = clamp((clientY - this.offset - this.rect.top) / Math.max(1, this.rect.height), 0, 1);
    this.select(Math.round(NOTCH_MAX - progress * RANGE));
  }
  select(notch) {
    const state = this.state,
      train = state.t;
    if (state.G.paused) return;
    const previous = train.notch,
      auto = train.auto;
    if (!setNotch(train, notch)) {
      if (state.timer <= 0 || state.msg !== this.lastWarn) {
        this.lastWarn = train.panic
          ? '请先缓解紧急制动'
          : train.phase === 'ready'
            ? '终点站，请先折返'
            : train.phase === 'parked'
              ? '到站停稳，请先开门'
              : '车门未锁闭，牵引封锁';
        state.notice(this.lastWarn, 1.3);
      }
      this.held = null;
      return;
    }
    if (train.notch !== previous) {
      state.sound?.detent(train.notch);
    }
    if (train.auto !== auto) {
      state.controls();
      state.notice('已接管　CM 手动驾驶', 1.65);
    }
    this.refresh();
  }
  key(code, action, down) {
    return down
      ? this.state.G.paused
        ? false
        : Object.hasOwn(presets, action)
          ? ((this.held = null), this.select(presets[action]), true)
          : action !== 'notchUp' && action !== 'notchDown'
            ? false
            : ((this.held = code),
              (this.delta = action === 'notchUp' ? 1 : -1),
              (this.wait = 0.35),
              this.select(this.state.t.notch + this.delta),
              true)
      : (code ? this.held === code && (this.held = null) : this.reset(), false);
  }
  update(dt) {
    if (this.held && (this.wait -= dt) <= 0) {
      this.wait += 0.2;
      this.select(this.state.t.notch + this.delta);
    }
    const pad = this.state.G.input.pad;
    if (pad) {
      const notch = pad.lt > 0.1 ? -Math.round(pad.lt * 7) : pad.rt > 0.12 ? Math.round(pad.rt * 4) : 0;
      if (notch !== (this.pad || 0)) {
        this.pad = notch;
        this.select(notch);
      }
    }
  }
  reset() {
    this.pointer = null;
    this.held = null;
    this.pad = 0;
  }
  refresh() {
    const train = this.state.t,
      notch = train.panic ? NOTCH_MIN : train.notch;
    if (!(notch === this.n && this.eb === train.panic)) {
      this.n = notch;
      this.eb = train.panic;
      this.grip.style.top = marker(notch);
      this.grip.textContent = train.panic ? 'EB' : notchLabel(notch);
      this.grip.className =
        train.panic || notch === NOTCH_MIN ? 'fast' : notch < 0 ? 'service' : notch > 0 ? 'pull' : 'zero';
      for (const tick of this.track.querySelectorAll('span'))
        tick.classList.toggle('active', +tick.dataset.n === notch);
      this.el.setAttribute('aria-valuenow', notch);
      this.el.setAttribute(
        'aria-valuetext',
        train.panic
          ? '紧急制动'
          : notch === 0
            ? '0 惰行'
            : notchLabel(notch) + (notch > 0 ? ' 牵引' : ' 制动')
      );
    }
  }
}
