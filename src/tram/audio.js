// 电车牵引、车轮、手柄、警铃和沿线声场。复用游戏混音器。
import { clamp, SPEC, pos, pose } from './ops.js';

const unit = i => clamp(i, 0, 1);
const setParam = (param, value, time, fade = 0.055) => param.setTargetAtTime(value, time, fade);
const TAU = Math.PI * 2;
export class TramAudio {
  constructor(mix) {
    this.mix = mix;
    this.c = mix.ctx;
    this.sources = new Set();
    this.buses = [];
    this.noiseOffset = 0;
    this.readyAt = -1;
    const e = (o, a = 0) => {
      let r = o;
      if (a && !mix.wayside && this.c.createStereoPanner) {
        r = this.c.createStereoPanner();
        r.pan.value = a;
        r.connect(o);
        this.buses.push(r);
      }
      const l = this.gain(r, 1);
      this.buses.push(l);
      return l;
    };
    this.drive = e(mix.gEngine, -0.09);
    this.rail = e(mix.gAmbient, 0.08);
    this.fx = e(mix.gFx, -0.37);
    this.hand = e(mix.gFx, -0.28);
    this.pa = e(mix.gVoice);
    this.gong = e(mix.warningG || mix.gAmbient);
    const s = () => this.loop(this.drive),
      n = (o, a) => this.loop(this.rail, o, a);
    this.field = s();
    this.gear = s();
    this.carrier = s();
    this.sideband = s();
    this.regen = s();
    this.flange = this.loop(this.rail);
    this.flange2 = this.loop(this.rail);
    this.body = n(125, 1.1);
    this.railbed = n(580, 0.78);
    this.air = n(2350, 0.58);
    this.shoes = n(1700, 1.5);
    this.fan = n(395, 1.3);
    this.slide = this.loop(this.fx, 840, 0.8);
    this.servo = this.loop(this.fx);
    this.thud = this.impact(0.19, 84, 172);
    this.tick = this.impact(0.058, 355, 1160);
    this.lastClick = this.lastGong = -10;
  }
  gain(target, value = 0) {
    const node = this.c.createGain();
    node.gain.value = value;
    node.connect(target);
    return node;
  }
  keep(node) {
    this.sources.add(node);
    node.onended = () => {
      this.sources.delete(node);
      node.disconnect();
    };
    return node;
  }
  loop(target, noise, type) {
    const ctx = this.c,
      gain = this.gain(target);
    let source, r;
    if (noise) {
      source = ctx.createBufferSource();
      source.buffer = this.mix.white;
      source.loop = true;
      const l = ctx.createBiquadFilter();
      l.type = 'bandpass';
      l.frequency.value = noise;
      l.Q.value = type;
      source.connect(l);
      l.connect(gain);
      r = l.frequency;
    } else ((source = ctx.createOscillator()), source.connect(gain), (r = source.frequency));
    this.keep(source);
    if (noise) {
      source.start(0, (this.noiseOffset += 0.3271) % this.mix.white.duration);
    } else {
      source.start();
    }
    return (l, c, h, d) => {
      setParam(r, c, l, 0.038);
      setParam(gain.gain, h, l, d);
    };
  }
  impact(duration, frequency, decay) {
    const ctx = this.c,
      buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate),
      data = buffer.getChannelData(0),
      r = this.mix.white.getChannelData(0);
    for (let l = 0; l < data.length; l++) {
      const c = l / ctx.sampleRate,
        h = c / duration;
      data[l] =
        Math.min(1, c * 1400) *
        (0.69 * Math.sin(TAU * frequency * c) * Math.exp(-6 * h) +
          0.32 * Math.sin(TAU * decay * c) * Math.exp(-11 * h) +
          0.37 * r[l] * Math.exp(-25 * h));
    }
    return buffer;
  }
  hit(target, time, buffer, volume, rate = 1) {
    const source = this.keep(this.c.createBufferSource());
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(this.gain(target, volume));
    source.start(time);
  }
  ring(target, time, frequency, volume, decay, attack = 0.004) {
    const gain = this.gain(target),
      oscillator = this.keep(this.c.createOscillator());
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume, time + attack);
    gain.gain.exponentialRampToValueAtTime(1e-5, time + decay);
    oscillator.start(time);
    oscillator.stop(time + decay + 0.01);
  }
  vent(target, time, level) {
    const source = this.keep(this.c.createBufferSource()),
      filter = this.c.createBiquadFilter(),
      gain = this.gain(this.rail);
    source.buffer = this.mix.white;
    filter.type = 'bandpass';
    filter.Q.value = 0.83;
    filter.frequency.setValueAtTime(3120, target);
    filter.frequency.exponentialRampToValueAtTime(735, target + level);
    source.connect(filter);
    filter.connect(gain);
    gain.gain.setValueAtTime(0, target);
    gain.gain.linearRampToValueAtTime(time, target + 0.026);
    gain.gain.exponentialRampToValueAtTime(1e-4, target + level);
    source.start(target);
    source.stop(target + level);
  }
  detent(notch, time = this.c.currentTime) {
    time - this.lastClick < 0.026 ||
      ((this.lastClick = time),
      this.hit(
        this.hand,
        time,
        this.tick,
        notch === 0 ? 0.124 : 0.083,
        notch === 0 ? 0.68 : notch < 0 ? 0.84 : 1.04
      ),
      (notch === 0 || notch === -8) && this.hit(this.hand, time + 0.019, this.thud, 0.055, 1.62));
  }
  bell(time = this.c.currentTime) {
    if (!(time - this.lastGong < 0.62)) {
      this.lastGong = time;
      for (const index of [0, 1]) {
        const s = time + index * 0.307,
          n = index ? 0.82 : 1;
        this.hit(this.gong, s, this.tick, 0.095 * n, 1.4);
        for (const [o, a, r] of [
          [594, 0.071, 2.9],
          [596.6, 0.042, 2.5],
          [942, 0.054, 2.05],
          [1427, 0.042, 1.62],
          [2128, 0.031, 1.04],
          [3091, 0.017, 0.72],
        ])
          this.ring(this.gong, s, o, a * n, r);
      }
    }
  }
  approach(time = this.c.currentTime) {
    this.ring(this.gong, time, 880, 0.036, 0.32, 0.012);
    this.ring(this.gong, time + 0.14, 659, 0.039, 0.43, 0.012);
  }
  chime(time = this.c.currentTime) {
    for (const [offset, hz] of [
      [0, 783.99],
      [0.205, 587.33],
    ]) {
      this.ring(this.pa, time + offset, hz, 0.054, 0.96, 0.022);
      this.ring(this.pa, time + offset, hz * 2, 0.013, 0.74, 0.018);
    }
  }
  update(train, view, time = this.c.currentTime) {
    if (this.dead || this.mix.paused) return;
    const doorMoving = train.phase === 'closing' || train.phase === 'opening',
      phaseChanged = train.phase !== this.phase;
    if (time < this.readyAt && !phaseChanged && view === this.view && train.panic === this.eb) return;
    this.readyAt = time + 0.037;
    const speed = train.v,
      ratio = unit(speed / 16.67),
      rolling = unit(speed / 0.72),
      outside = view === 1,
      cab = view === 0;
    if (view !== this.view) {
      this.view = view;
      setParam(this.drive.gain, outside ? 1.05 : cab ? 0.85 : 0.69, time, 0.135);
      setParam(this.rail.gain, outside ? 1.22 : cab ? 0.73 : 0.95, time, 0.135);
      setParam(this.hand.gain, cab ? 1 : outside ? 0.1 : 0.13, time, 0.08);
      setParam(this.fx.gain, outside ? 0.78 : cab ? 0.68 : 1.12, time, 0.115);
      setParam(this.gong.gain, outside ? 1.1 : cab ? 0.78 : 0.48, time, 0.115);
      setParam(this.pa.gain, outside ? 0.28 : cab ? 0.72 : 1, time, 0.115);
    }
    if (phaseChanged) {
      if (doorMoving) {
        this.hit(this.fx, time, this.tick, 0.125, 0.68);
        this.hit(this.fx, time + 0.05, this.thud, 0.062, 1.36);
        this.beepAt = time;
      }
      if (
        (this.phase === 'closing' && train.phase === 'ready') ||
        (this.phase === 'opening' && train.phase === 'open')
      ) {
        this.hit(this.fx, time, this.thud, 0.133, 0.93);
        this.hit(this.fx, time + 0.044, this.tick, 0.11, 0.72);
      }
      this.phase = train.phase;
    }
    if (train.phase === 'closing' && time >= this.beepAt && train.door > 0.09) {
      this.ring(this.fx, time, 1110, 0.046, 0.31, 0.014);
      this.ring(this.fx, time, 2220, 0.011, 0.19, 0.012);
      this.beepAt = time + 0.405;
    }
    const doorLevel = doorMoving ? 0.28 + 0.72 * Math.sin(Math.PI * train.door) : 0;
    this.servo(time, (train.phase === 'closing' ? 255 : 205) + doorLevel * 225, doorLevel * 0.026, 0.027);
    this.slide(time, 610 + doorLevel * 645, doorLevel * 0.109, 0.033);
    if (train.panic && !this.eb) {
      this.vent(time, 0.22, 0.96);
      this.hit(this.fx, time, this.thud, 0.18, 0.68);
    }
    this.eb = train.panic;
    if (speed > 1.35) {
      this.rolling = true;
    }
    if (this.rolling && speed < 0.095) {
      this.rolling = false;
      this.vent(time, 0.109, 0.72);
      this.hit(this.rail, time + 0.038, this.thud, 0.074, 0.88);
    }
    const traction = unit(train.a / SPEC.accel),
      brake = unit((-train.a - 0.08) / SPEC.brake),
      regen = brake * unit((speed - 0.45) / 2.6),
      load = Math.sqrt(traction + 0.68 * regen),
      doppler = this.doppler || 1,
      motorHz = 11.7 * speed * doppler,
      carrierHz = (315 + 35.6 * speed) * doppler,
      ripple = 1 + 0.048 * Math.sin(TAU * time * 5.3) + 0.035 * Math.sin((TAU * train.distance) / 2.06);
    this.field(time, 54 * doppler + motorHz, load * 0.054 + rolling * 0.004);
    this.gear(
      time,
      (65 + 28.1 * speed) * doppler,
      (rolling * (0.006 + 0.012 * ratio) + load * 0.025) * ripple
    );
    this.carrier(time, carrierHz, load * (0.014 + 0.013 * (1 - ratio)) * ripple);
    this.sideband(time, carrierHz + 2.05 * motorHz + 0.85, load * 0.009);
    this.regen(time, (181 + 35.7 * speed) * doppler, regen * 0.031);
    let curve = 0;
    if (speed > 0.5) {
      const rearHeading = pos(train.s - 5).h,
        frontHeading = pos(train.s + 5).h;
      curve = unit((Math.abs(Math.sin(frontHeading - rearHeading)) - 0.027) * 5.4) * unit(speed / 3);
    }
    const squeal = curve * (0.74 + 0.19 * Math.sin(29 * time) + 0.07 * Math.sin(51 * time));
    this.flange(time, 1020 + 6.5 * speed + 7 * Math.sin(17 * time), squeal * 0.014);
    this.flange2(time, 1517 + 9 * speed + 11 * Math.sin(14 * time), squeal * 0.008);
    this.fan(time, 385, outside ? 0.023 : 0.058);
    this.body(time, 86 + speed * 6, Math.sqrt(ratio) * 0.32);
    this.railbed(time, 270 + 39 * speed, Math.sqrt(ratio) * 0.138 + 0.038 * curve);
    this.air(time, 1250 + 51 * speed, ratio * ratio * 0.071);
    this.shoes(time, 1025 + 136 * speed, rolling * brake * unit((4.5 - speed) / 3) * 0.107);
    const yielding = train.permit === '行人优先';
    if (train.auto && yielding && !this.yieldPed && speed > 1.2 && time - this.lastGong > 6) {
      this.bell(time);
    }
    this.yieldPed = yielding;
    const distance = train.distance;
    if (this.distance != null && distance > this.distance && distance - this.distance < 6) {
      for (const axle of [0, 1.86, 10.3, 12.16, 20.6, 22.46])
        if (Math.floor((distance - axle) / 47.5) !== Math.floor((this.distance - axle) / 47.5)) {
          const gain = axle < 3 ? (cab ? 1 : 0.55) : axle < 14 ? (cab ? 0.47 : 1) : cab ? 0.21 : 0.57;
          this.hit(
            this.rail,
            time,
            this.thud,
            (0.062 + 0.09 * ratio) * gain * rolling,
            0.87 + 0.25 * ratio + (axle % 1) * 0.08
          );
        }
    }
    this.distance = distance;
  }
  dispose() {
    this.dead = true;
    for (const bus of this.buses) bus.disconnect();
    for (const source of this.sources) {
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
  }
}
export class TramWayside {
  constructor(audio) {
    this.audio = audio;
    this.wait = 0;
  }
  reset() {
    if (this.sound) {
      this.sound.dispose();
      this.sound = null;
      this.car = null;
      this.level.disconnect();
      this.filter.disconnect();
      this.pan?.disconnect();
    }
    this.wait = 0;
  }
  update(dt, scene) {
    const trams = scene.trams,
      listener = scene.listener;
    if (!trams || trams.focal || scene.metro || scene.station || !listener) {
      if (this.sound) {
        this.reset();
      }
      return;
    }
    if ((this.wait -= dt) > 0) return;
    let nearest = 78,
      train = null,
      relX = 0,
      relZ = 0,
      radialSpeed = 0;
    for (const candidate of trams.nearbyCars || []) {
      if (candidate.finished) continue;
      const position = pose(candidate),
        dx = position.x - listener.x,
        dz = position.z - listener.z;
      if (Math.abs(dx) > 96 || Math.abs(dz) > 96) continue;
      const sin = Math.sin(position.h),
        cos = Math.cos(position.h),
        along = sin * dx + cos * dz,
        clamped = clamp(along, -13, 13),
        distance = Math.hypot(dx - sin * clamped, dz - cos * clamped, (listener.y || 0) - 1.5);
      if (distance < nearest) {
        nearest = distance;
        train = candidate;
        relX = dx;
        relZ = dz;
        radialSpeed = (candidate.v * along) / Math.max(1, Math.hypot(dx, dz));
      }
    }
    if (!train) {
      this.reset();
      this.wait = 0.18;
      return;
    }
    const mixer = this.audio,
      ctx = mixer.ctx,
      now = ctx.currentTime;
    if (!this.sound) {
      this.pan = ctx.createStereoPanner?.();
      this.pan?.connect(mixer.gAmbient);
      this.level = mixer._gain(0, this.pan || mixer.gAmbient);
      this.filter = mixer._filter('lowpass', 4400, 0.54, this.level);
      const output = this.filter;
      this.sound = new TramAudio({
        ctx: ctx,
        white: mixer.white,
        wayside: true,
        gFx: output,
        gEngine: output,
        gAmbient: output,
        gVoice: output,
      });
    }
    this.wait = 0.067;
    if (this.car !== train) {
      this.car = train;
      this.sound.phase = null;
      this.sound.rolling = false;
      this.sound.distance = train.distance;
      this.sound.lastGong = -10;
    }
    const u = scene.camera?.matrixWorld?.elements;
    if (this.pan && u) {
      setParam(
        this.pan.pan,
        clamp((relX * u[0] + relZ * u[2]) / (Math.hypot(relX, relZ) + 5), -0.87, 0.87),
        now,
        0.09
      );
    }
    setParam(this.filter.frequency, (scene.cabin ? 1380 : 6400) / (1 + 0.042 * nearest), now, 0.09);
    setParam(
      this.level.gain,
      ((scene.cabin ? 0.25 : 0.91) * (1 - nearest / 78)) / (1 + (nearest * nearest) / 330),
      now,
      0.095
    );
    this.sound.doppler = 343 / (343 + radialSpeed);
    this.sound.update(train, 1, now);
  }
}
