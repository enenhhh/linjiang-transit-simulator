// 地铁轮轨与电机合成。驾驶室、乘客和站台共用声源、衰减和声像计算。
import { CONSIST } from './train.js';

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const TAU = Math.PI * 2;
const axles = CONSIST.cars.flatMap(car => car.bogies.flatMap(offset => [offset - 1.1, offset + 1.1]));
const samples = new WeakMap();
function makeSample(ctx, seed, duration, bands, impulse = false) {
  const sampleRate = 16000;
  const frames = Math.floor(duration * sampleRate),
    offset = impulse ? 0 : 3277,
    size = frames + offset,
    buffer = ctx.createBuffer(1, frames, sampleRate),
    data = buffer.getChannelData(0),
    mix = new Float32Array(size),
    band = new Float32Array(size);
  for (const [centerHz, bandwidth, amplitude] of bands) {
    const pole = Math.exp((-Math.PI * bandwidth) / sampleRate),
      feedback = 2 * pole * Math.cos((TAU * centerHz) / sampleRate),
      decay = pole * pole;
    let previous = 0,
      older = 0,
      lastNoise = 0,
      energy = 0;
    for (let j = 0; j < size; j++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1,
        sample = feedback * previous - decay * older + noise - lastNoise;
      older = previous;
      previous = sample;
      lastNoise = noise;
      band[j] = sample;
      energy += sample * sample;
    }
    const gain = amplitude * Math.sqrt(size / energy);
    for (let j = 0; j < size; j++) mix[j] += band[j] * gain;
  }
  let sumSquares = 0;
  for (let i = 0; i < frames; i++) {
    const angle = ((i / offset) * Math.PI) / 2,
      value = i < offset ? mix[i] * Math.sin(angle) + mix[frames + i] * Math.cos(angle) : mix[i];
    sumSquares += value * value;
    data[i] = value;
  }
  const normalization = 0.2 * Math.sqrt(frames / sumSquares);
  for (let i = 0; i < frames; i++) {
    const seconds = i / sampleRate;
    if (impulse) {
      const envelope = (1 - Math.exp(-seconds * 1150)) * Math.exp(-seconds * 22);
      data[i] =
        envelope *
          (data[i] * normalization +
            Math.sin(TAU * 337 * seconds) * 0.13 +
            Math.sin(TAU * 164 * seconds) * 0.19) +
        0.069 * Math.sin(TAU * 92 * seconds) * Math.exp(-seconds * 13);
    } else data[i] *= normalization;
  }
  return buffer;
}
function getSamples(ctx) {
  samples.has(ctx) ||
    samples.set(ctx, {
      floor: makeSample(ctx, 130, 4.17, [
        [65, 17, 0.85],
        [95, 29, 1],
        [130, 27, 0.58],
        [158, 24, 0.43],
        [256, 47, 0.31],
        [354, 95, 0.22],
        [480, 155, 0.14],
      ]),
      shell: makeSample(ctx, 618, 3.81, [
        [273, 38, 0.26],
        [418, 82, 0.35],
        [602, 64, 0.48],
        [644, 48, 0.85],
        [708, 64, 0.65],
        [867, 180, 0.33],
        [1160, 320, 0.13],
        [2100, 560, 0.07],
      ]),
      rail: makeSample(ctx, 491, 4.53, [
        [158, 56, 0.28],
        [295, 93, 0.5],
        [385, 106, 0.52],
        [456, 89, 0.32],
        [726, 255, 0.5],
        [1190, 377, 0.31],
        [2220, 483, 0.17],
        [3760, 820, 0.16],
      ]),
      air: makeSample(ctx, 192, 3.29, [
        [168, 95, 0.54],
        [367, 199, 0.55],
        [799, 440, 0.58],
        [1500, 500, 0.29],
        [2660, 820, 0.12],
        [4140, 950, 0.08],
      ]),
      hit: [
        makeSample(
          ctx,
          365,
          0.38,
          [
            [162, 70, 0.66],
            [361, 122, 0.8],
            [830, 340, 0.58],
            [1550, 415, 0.6],
            [2710, 520, 0.72],
            [4800, 1300, 0.43],
          ],
          true
        ),
        makeSample(
          ctx,
          88,
          0.38,
          [
            [219, 80, 0.5],
            [538, 148, 0.55],
            [1042, 300, 0.75],
            [1450, 210, 0.67],
            [2360, 333, 0.92],
            [4690, 1330, 0.52],
          ],
          true
        ),
        makeSample(
          ctx,
          711,
          0.38,
          [
            [155, 77, 0.8],
            [287, 98, 0.67],
            [799, 131, 0.75],
            [1740, 260, 0.51],
            [2010, 422, 0.89],
            [3430, 1202, 0.44],
          ],
          true
        ),
      ],
    });
  return samples.get(ctx);
}
export function trackSound(train, listener, heading = 0, cull = false) {
  const length = CONSIST.length,
    front = train.path.pointAt(train.d);
  if (
    cull &&
    (Math.abs(front.x - listener.x) > length + 160 || Math.abs(front.z - listener.z) > length + 160)
  )
    return null;
  const rear = train.path.pointAt(train.d - length),
    dx = rear.x - front.x,
    dz = rear.z - front.z,
    square = dx * dx + dz * dz,
    fraction = ((listener.x - front.x) * dx + (listener.z - front.z) * dz) / Math.max(1, square),
    clamped = clamp(fraction),
    relX = front.x + clamped * dx - listener.x,
    relZ = front.z + clamped * dz - listener.z,
    relY = front.y + clamped * (rear.y - front.y) - listener.y,
    distance = Math.hypot(relX, relZ, relY * 2),
    along = length * fraction;
  if (cull && distance >= 160) return null;
  const level = clamp(1 - distance / 160) ** 2,
    delta = clamp(fraction, 0.085, 0.915) - clamped,
    lateral = -(relX + dx * delta) * Math.cos(heading) + (relZ + dz * delta) * Math.sin(heading),
    pan = clamp(lateral / Math.max(5, Math.hypot(relX + dx * delta, relZ + dz * delta)), -1, 1) * 0.78;
  return { along, pan, k: level, distance };
}
export function doorSound(train) {
  const side = train.side,
    leaf = side.left.state !== 'closed' ? side.left : side.right;
  return {
    doorK: leaf.k,
    doorState: leaf.state,
    doorsMoving: leaf.state === 'closing' || leaf.state === 'opening',
  };
}
export function buildMetroSound(audio) {
  const ctx = audio.ctx,
    buffers = getSamples(ctx);
  audio.impulse = buffers.hit;
  audio.spatial = audio._n(ctx.createStereoPanner());
  audio.spatial.connect(audio.amb);
  audio.motorPan = audio._n(ctx.createStereoPanner());
  audio.motorPan.connect(audio.out);
  audio.reflect = audio._gain(0, audio.amb);
  for (const [s, n, o] of [
    [0.036, -0.76, 0.78],
    [0.081, 0.68, 0.58],
    [0.128, -0.17, 0.37],
  ]) {
    const a = audio._n(ctx.createDelay(0.15));
    a.delayTime.value = s;
    const r = audio._n(ctx.createStereoPanner());
    r.pan.value = n;
    r.connect(audio.reflect);
    a.connect(audio._gain(o, r));
    audio.spatial.connect(a);
  }
  for (const s of ['floor', 'shell', 'rail', 'air']) {
    const n = audio._gain(0, audio.spatial),
      o = audio._noise(buffers[s]);
    o.connect(n);
    audio[s] = { g: n, src: o };
  }
  audio.voices = Array.from({ length: 8 }, () => {
    const s = audio._gain(0, audio.motorPan);
    return { amp: s.gain, hz: audio._osc('sine', 90, s).frequency };
  });
  audio.scrub = audio._gain(0, audio.spatial);
  audio.railEdge = audio._filt('bandpass', 1300, 3, audio.scrub);
  audio._noise(audio.bus.white).connect(audio.railEdge);
  audio.travel = 0;
  audio.nextJoint = 31;
  audio.hitNo = 0;
}
export function metroImpact(audio, level, delay = 0) {
  if (!audio._live() || level <= 0) return;
  const ctx = audio.ctx,
    time = ctx.currentTime + delay,
    source = ctx.createBufferSource(),
    a = ctx.createGain();
  audio.hitNo++;
  source.buffer = audio.impulse[audio.hitNo % 3];
  source.playbackRate.value = 0.99 + 0.124 * Math.sin(audio.hitNo * 7.17);
  a.gain.value = level * (0.86 + 0.19 * Math.cos(audio.hitNo * 1.7));
  source.connect(a);
  a.connect(audio.spatial);
  source.start(time);
  if (audio._trackTransient) audio._trackTransient(source, a);
  else source.onended = () => {
    source.disconnect();
    a.disconnect();
  };
}
export function updateMetroSound(audio, state, now) {
  const speed = Math.abs(state.v || 0),
    dt = clamp(state.dt || 0.016, 0, 0.25),
    ratio = clamp(speed / 18, 0, 1.27),
    inside = state.inside !== false,
    platform = !!state.platform,
    cab = !!state.cab,
    level = clamp(state.k ?? 1),
    tunnel = state.tunnel ? 1 : 0,
    sourceChanged = audio.source !== state.sourceId || audio.platform !== platform,
    pan = state.pan || 0,
    along = state.along ?? 0,
    rolling = clamp(speed / 2),
    power = clamp(Math.max(state.Ftr || 0, state.Fe || 0) / 275e3),
    regenerative = (state.Fe || 0) > (state.Ftr || 0),
    brake = clamp(state.brake || 0),
    fade = (bus, target, seconds = 0.1) => bus.gain.setTargetAtTime(target, now, seconds);
  // 只提升驾驶室和客室的行车声。起步后逐渐增强，约 60 km/h 达到上限。
  // 语音总线仍保留轻微避让，补偿只作用于地铁，静音及距离衰减继续生效。
  const motion = inside && !platform ? clamp(speed / 16.67) : 0;
  const rollingMix = Math.sqrt(motion);
  const voiceComp = audio.bus?._narrating ? 1 + 0.59 * rollingMix : 1;
  const motorGain = 1 + 0.45 * rollingMix;
  const ambientGain = 1 + 0.65 * rollingMix + 0.45 * tunnel * motion;
  fade(audio.out, level * motorGain * voiceComp, 0.11);
  fade(audio.amb, level * ambientGain * voiceComp, 0.11);
  audio.spatial.pan.setTargetAtTime(pan, now, 0.11);
  audio.motorPan.pan.setTargetAtTime(pan * 0.82, now, 0.14);
  fade(audio.reflect, tunnel ? (inside ? 0.155 : 0.43) : 0.055, 0.22);
  if (sourceChanged) {
    audio.nextJoint = 31;
    audio.travel = 0;
    audio._brakeHeld = false;
  }
  audio.travel += speed * dt;
  const travel = audio.travel;
  let axleProximity = 0;
  if (platform && level > 0.001) {
    const lastAlong = audio.along,
      crossing =
        !sourceChanged &&
        speed > 0.65 &&
        along > lastAlong &&
        along - lastAlong < Math.max(2.5, speed * dt * 2.5) &&
        !state.skip;
    for (let axle = 0; axle < axles.length; axle++) {
      const offset = along - axles[axle];
      if (Math.abs(offset) < 4) {
        axleProximity = Math.max(axleProximity, 1 - Math.abs(offset) / 4);
      }
      if (crossing && lastAlong < axles[axle] && offset >= 0) {
        const delay = dt * (1 - offset / (along - lastAlong));
        audio.impact(
          (0.42 + 0.44 * ratio) * (axle % 2 ? 0.85 : 1) * (0.7 + 0.3 * Math.cos(2.3 * (axle >> 1))),
          delay
        );
      }
    }
  } else if (
    !platform &&
    travel >= audio.nextJoint &&
    ((audio.nextJoint = travel + 39 + 17 * Math.sin(audio.nextJoint * 0.1) + 11 * Math.cos(travel * 0.153)),
    speed > 3 && level > 0.01 && !state.skip)
  ) {
    const impactLevel = (0.11 + 0.13 * ratio) * (inside ? 0.88 : 1.34) * (state.nearBogie ? 1.18 : 1);
    audio.impact(impactLevel);
    audio.impact(impactLevel * 0.73, 2.2 / speed);
  }
  audio.along = along;
  audio.source = state.sourceId;
  audio.platform = platform;
  const frontWave = platform ? Math.exp(-Math.abs(along + 3) / 15) : 0,
    passing = platform ? clamp((along + 16) / 20) * clamp((CONSIST.length + 12 - along) / 14) : 1,
    modulation =
      1 +
      0.077 * Math.sin(0.24 * travel) +
      0.108 * Math.cos(0.086 * travel) +
      0.06 * Math.cos(0.78 * travel) +
      0.09 * Math.sin(1.59 * now + 0.61 * Math.sin(now)),
    doorOpen = clamp(state.doorK || 0),
    wind = clamp((speed / 17) ** 1.64, 0, 1.45),
    rollingLevel = Math.sqrt(ratio) * rolling,
    shellLevel = clamp((speed - 1.5) / 9) * (0.85 + 0.15 * ratio);
  // 长区间内车体共鸣和低频轮轨声交替起伏，停车时没有周期性起伏。
  const pressure = inside ? tunnel * clamp((speed - 4) / 12) : 0;
  const bass = pressure * (.5 + .32 * Math.sin(.021 * travel) + .18 * Math.sin(.043 * travel - .7));
  fade(
    audio.floor.g,
    inside
      ? (0.142 + 0.079 * rollingLevel + (0.031 * tunnel + .089 * bass) * rollingLevel) * (cab ? 0.85 : 1)
      : 0.035 + 0.151 * rollingLevel,
    0.21
  );
  fade(
    audio.shell.g,
    inside
      ? (0.011 + 0.07 * shellLevel + (0.263 - .117 * bass) * shellLevel * tunnel) *
          modulation *
          (1 + 0.075 * Math.sin(0.046 * travel))
      : (0.011 + 0.089 * rollingLevel) * modulation,
    0.18
  );
  fade(
    audio.rail.g,
    (inside
      ? (0.063 + 0.053 * tunnel + 0.045 * doorOpen) * rollingLevel
      : (0.139 + 0.125 * passing + 0.175 * axleProximity) * rollingLevel) * modulation,
    0.068
  );
  fade(
    audio.air.g,
    inside
      ? 0.024 + 0.014 * doorOpen + wind * (0.029 + 0.058 * tunnel + .012 * bass)
      : 0.023 + wind * (0.098 + 0.069 * tunnel + 0.19 * frontWave),
    0.16
  );
  audio.rail.src.playbackRate.setTargetAtTime(0.83 + 0.21 * ratio + 0.04 * axleProximity, now, 0.16);
  audio.shell.src.playbackRate.setTargetAtTime(0.967 + 0.04 * ratio + 0.015 * Math.sin(0.19 * now) - .018 * bass, now, 0.3);
  audio.air.src.playbackRate.setTargetAtTime(0.86 + 0.16 * ratio + 0.15 * frontWave, now, 0.19);
  const motorLevel =
      (inside ? (cab ? 0.74 : state.motorCar === false ? 0.61 : 1) : 1.29) *
      clamp(speed / 0.8) *
      (0.06 + 0.94 * Math.sqrt(power)),
    lowSpeed = clamp(1 - (speed - 2.4) / 5.5),
    speedGain = clamp(speed / 4),
    brakeFade = clamp((5 - speed) / 2),
    curve = clamp((470 - (state.curvR || 1 / 0)) / 310) * clamp(speed / 10),
    friction = brake * clamp((9 - speed) / 4) * clamp(speed / 1.05),
    scrub = clamp(curve + 0.55 * friction),
    detune = 1 + 0.0021 * Math.sin(now * 19) + 0.0011 * Math.cos(now * 31);
  function setVoice(name, hz, gain) {
    const voice = audio.voices[name];
    voice.hz.setTargetAtTime(Math.max(35, hz), now, 0.046);
    voice.amp.setTargetAtTime(gain, now, 0.084);
  }
  setVoice(0, 797 - 4.8 * speed, motorLevel * lowSpeed * 0.011);
  setVoice(1, 801 + 4.8 * speed, motorLevel * lowSpeed * 0.009);
  setVoice(2, 2390 - 7 * speed, motorLevel * lowSpeed * 0.0045);
  setVoice(3, Math.min(3050, (regenerative ? 128 : 133) * speed) * detune, motorLevel * speedGain * 0.008);
  setVoice(4, 41.5 * speed, speedGain * (0.002 + 0.006 * motorLevel));
  setVoice(5, 92 + 22 * speed, (0.012 + 0.012 * power) * rolling * (regenerative ? 1.3 : 0.83));
  const resonance = clamp(1 - Math.abs(speed - 5.66) / 1.65) * brake;
  setVoice(
    6,
    (915 + 37 * speed) * detune,
    (friction * (inside ? 0.007 : 0.014) + resonance * (inside ? 0.003 : 0.045)) *
      (0.79 + 0.21 * Math.sin(now * 8))
  );
  setVoice(
    7,
    (curve > 0.1 ? 1930 + speed * 20 : 2440 + speed * 56) * detune,
    (curve * 0.012 + friction * brakeFade * 0.008) * (inside ? 0.56 : 1) * (0.68 + 0.32 * Math.cos(now * 14))
  );
  audio.railEdge.frequency.setTargetAtTime(1200 + speed * 47, now, 0.12);
  fade(
    audio.scrub,
    (scrub * 0.066 + rolling * (axleProximity * 0.17 + platform * frontWave * 0.072)) * (inside ? 0.7 : 1),
    0.065
  );
  if (level <= 0.001 || speed > 4) {
    audio._brakeHeld = false;
  } else {
    if (brake > 0.25) {
      audio._brakeHeld = true;
    } else {
      if (brake < 0.05 && audio._brakeHeld) {
        audio._brakeHeld = false;
        if (speed < 0.87) {
          audio.airRelease(0.13);
        }
      }
    }
  }
}
