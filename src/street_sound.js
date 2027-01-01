import {busV3Near,BusV3BrakeRelease} from './bus_v3_audio.js';
import {CompactV4NearVoice} from './compact_v4_engine.js';
import { CompactDoorVoice, CompactWarning, compactDriveParams } from './compact_bus_sound.js';
// 路旁声场：一个场景一条底噪，最近三辆有动静的车才分配声源。
// 使用已生成的白/棕噪声缓冲区；不加载素材，不发起网络请求或新语音。
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const RADIUS = 52, MAX_PASS = 3;
const target = (param, value, now, tau = .085) => param.setTargetAtTime(value, now, tau);

export class StreetSound {
  constructor(audio) {
    this.a = audio;
    this.voices = [];
    this.air = audio._gain(0, audio.gAmbient);
    this.airF = audio._filter('bandpass', 640, .6, this.air);
    audio._noiseSrc(audio.white).connect(this.airF);
    this.city = audio._gain(0, audio.gAmbient);
    audio._noiseSrc(audio.brown).connect(audio._filter('bandpass', 205, .82, this.city));
    this.reset();
  }

  reset() {
    const now = this.a.ctx.currentTime;
    for (const v of this.voices) this._release(v, now);
    target(this.air.gain, 0, now, .045);
    target(this.city.gain, 0, now, .045);
    this.mode = this.occupied = null;
    this.heading = undefined;
    this.foot = null;
    this.elapsed = 0;
    this.birdIn = 7 + Math.random() * 12;
  }

  _release(v, now) {
    target(v.level.gain, 0, now, .032);
    v.bus = null;
    v.armed = false;
    v.door = null;
    v.v3Brake?.reset();
    if(v.compact){v.compact.warning.reset(now);v.compact.door.reset(null,now);v.compact.v4?.reset(null,now);}
  }

  resetV4Bank(now){
    for(const v of this.voices)if(v.compact?.v4){
      v.compact.v4.stop(now);v.compact.v4=null;v.compact.bank=null;
    }
  }

  _voice() {
    const a = this.a, pan = a.ctx.createStereoPanner?.();
    if (pan) pan.connect(a.gAmbient);
    const level = a._gain(0, pan || a.gAmbient);
    const tire = a._gain(0, level), filter = a._filter('bandpass', 560, .78, tire);
    // 各车取噪声不同切片，避免相干叠加使中央声像异常响。
    const source = a.ctx.createBufferSource();
    source.buffer = a.white; source.loop = true; source.connect(filter);
    source.start(a.ctx.currentTime, Math.random() * a.white.duration);
    const motor = a._gain(0, level);
    const tone = a._osc('triangle', 170, motor);
    const voice = { level, pan, filter, tire, tone, motor, bus:null };
    this.voices.push(voice);
    return voice;
  }

  _pass(v, c, dt, now, wet) {
    const {bus:b, distance:d, right, gain} = c;
    const speed = Math.abs(b.v || 0), roll = clamp(speed / 14, 0, 1), load = clamp((b.acc || 0) / 2, -1, 1);
    const same = v.bus === b;
    const closing = same ? clamp((v.distance - d) / dt, -32, 32) : 0;
    const doppler = 343 / (343 - closing);
    const ratio = b.len > 15 ? .79 : b.len < 9 ? 1.27 : 1;
    target(v.level.gain, gain, now, same ? .09 : .055);
    if (v.pan) target(v.pan.pan, right, now, .06);
    const open = (b.doorT || 0) > .12;
    const compact=b.typeKey==='city_electric_6m';
    if(compact){
      const C=v.compact||(v.compact={
        warning:new CompactWarning(this.a,v.level),door:new CompactDoorVoice(this.a,v.level),
        input:{},output:{}
      });
      const input=C.input;input.speed=speed;input.motorLoad=load;input.regen=Math.max(0,-load);
      input.inside=false;input.ready=true;
      const p=compactDriveParams(input,C.output);
      target(v.filter.frequency,(340+900*roll+(wet?500:0))*doppler,now);
      target(v.tire.gain,(.018+.24*roll)*(wet?1.27:1),now);
      target(v.tone.frequency,p.base*doppler,now);
      // Full cabin DSP is reserved for the occupied vehicle. Nearby short
      // buses reuse V4 traction bands in the same bounded three-voice pool.
      if(!this.a._v4Bank)this.a.ensureCompactV4Bank?.();
      const bank=this.a._v4Bank;
      if(bank&&C.bank!==bank){
        C.v4?.stop(now);C.v4=new CompactV4NearVoice(this.a.ctx,bank,v.level);C.bank=bank;
        C.door.reset(b.doorT||0,now);
      }
      target(v.motor.gain,C.v4?0:p.level*.78,now);
      p.warningHz*=doppler; C.warning.update(p,now,.88);
      if(C.v4){
        C.v4.update(speed*3.6,load,now,dt,doppler,b.doorT||0,same);
      }
      if(!C.v4||C.v4.synthetic){
      if(!same){C.door.reset(b.doorT||0,now);v.armed=speed>.65;}
      else {
        C.door.update(b.doorT||0,now,dt,false,.72);
        if(speed>.65)v.armed=true;
        if(v.armed&&speed<.08){v.armed=false;this.a._burst(now,.11,.032,'lowpass',390,.8,v.level);}
      }}
    }else{
      if(v.compact&&v.bus?.typeKey==='city_electric_6m'){
        v.compact.warning.reset(now);v.compact.door.reset(null,now);v.compact.v4?.reset(null,now);
      }
      target(v.filter.frequency, (385 + 870 * roll + (wet ? 500 : 0)) * doppler, now);
      target(v.tire.gain, (.023 + .25 * roll) * (wet ? 1.27 : 1), now);
      const p=busV3Near(b.typeKey,speed,load);
      target(v.tone.frequency, (p?.hz??(100 + 22 * speed) * ratio) * doppler, now);
      target(v.motor.gain, p?.gain??roll * (.014 + .052 * Math.abs(load)), now);
      // Only a real service-brake release after a stable stop. The lightweight
      // NPC approximation uses actual deceleration and dwell/drive state.
      if(p){
        const br=v.v3Brake||=new BusV3BrakeRelease();
        if(!same)br.reset();
        const pressure=b.state==='drive'?clamp(-(b.acc||0)/3,0,1):(speed<.08?.25:0);
        if(br.step({bus:true,v:speed,pressure,brake:pressure},now)&&same)
          this.a._burst(now,.26,.055,'bandpass',1720,.82,v.level);
      }else{
        if(speed>.65)v.armed=true;
        if(same&&v.armed&&speed<.08){v.armed=false;this.a._burst(now,.61,.25,'bandpass',2190,.82,v.level);}
      }
      if (same && open !== v.door) {
        this.a._burst(now, open ? .61 : .17, .22, open ? 'bandpass' : 'lowpass', open ? 2540 : 495, 1, v.level);
      }
    }
    v.door = open; v.bus = b; v.distance = d;
  }

  _nearby(s, dt, now) {
    const {listener:p, buses, occupied, cabin, wet} = s;
    const cos = Math.cos(this.heading), sin = Math.sin(this.heading), nearest = [];
    for (const bus of buses || []) {
      if (bus === occupied || bus.dead) continue;
      const dx = bus.x - p.x, dz = bus.z - p.z, dy = (bus.y || 0) - (p.y || 0);
      const d2 = dx * dx + dz * dz + dy * dy * 4;
      if (!(d2 < RADIUS * RADIUS)) continue;
      const voice = this.voices.find(v => v.bus === bus);
      if (!voice && !(Math.abs(bus.v) > .12 || bus.doorT > (bus.typeKey==='city_electric_6m'?.002:.12))) continue;
      // 不让满场静止车辆抢走车道上驶过的车辆；给刚停的车保留关门声。
      const score = d2 * (voice ? .8 : 1) * (Math.abs(bus.v || 0) < .12 ? 3 : 1);
      if (nearest.length === MAX_PASS && score >= nearest[MAX_PASS - 1].score) continue;
      const distance = Math.sqrt(d2);
      const right = .88 * (-dx * cos + dz * sin) / (distance + 1.6);
      const gain = (cabin ? .34 : 1) * (1 - distance / RADIUS) / (1 + d2 / 160);
      let i = nearest.length;
      while (i && nearest[i - 1].score > score) i--;
      nearest.splice(i, 0, {bus, distance, right, gain, score, voice});
      if (nearest.length > MAX_PASS) nearest.pop();
    }
    for (const v of this.voices) if (v.bus && !nearest.some(c => c.voice === v)) this._release(v, now);
    for (const c of nearest) this._pass(c.voice || this.voices.find(v => !v.bus) || this._voice(), c, dt, now, wet);
    return nearest.length;
  }

  _steps(s, now) {
    const p = s.walker;
    if (!p || p.v < .28 || !Number.isFinite(p.phase) || p.vy < -.5) { this.foot = null; return; }
    const foot = Math.floor(p.phase / Math.PI);
    if (this.foot !== null && this.foot !== foot && Math.hypot(p.x - this.fx, p.z - this.fz) > .1) {
      const k = clamp(.55 + p.v * .15, .5, 1.2) * (foot % 2 ? 1 : .88);
      const hard = s.station || s.stairs;
      this.a._burst(now, .14, k * .21, 'lowpass', hard ? 510 : 345, 1.3, this.a.gAmbient);
      this.a._burst(now + .028, .12, k * (s.wet && !s.station ? .13 : .071), 'bandpass', hard ? 1980 : 1220, .9, this.a.gAmbient);
      if (hard) this.a._burst(now + .083, .17, k * .054, 'bandpass', 890, 1.15, this.a.gAmbient);
    }
    if (this.foot !== foot) { this.fx = p.x; this.fz = p.z; this.foot = foot; }
  }

  _bird(now) {
    const a = this.a, f = 1970 + 640 * Math.random();
    for (const delay of [0, .19]) {
      const t = now + delay, o = a.ctx.createOscillator(), g = a._gain(0, a.gAmbient);
      o.connect(g); o.frequency.setValueAtTime(f * .86, t);
      o.frequency.exponentialRampToValueAtTime(f * 1.17, t + .047);
      o.frequency.exponentialRampToValueAtTime(f * (delay ? .81 : .94), t + .13);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.008, t + .024);
      g.gain.exponentialRampToValueAtTime(.00001, t + .13);
      o.start(t); o.stop(t + .14);
    }
  }

  update(dt, s) {
    const now = this.a.ctx.currentTime;
    this._steps(s, now);
    this.elapsed += dt;
    if (this.elapsed < .08 && this.mode === s.mode && this.occupied === s.occupied) return;
    const elapsed = Math.max(.02, this.elapsed); this.elapsed = 0;
    this.mode = s.mode; this.occupied = s.occupied;
    // Three 相机世界矩阵的第一列是画面正右方，跟随回头看车、倒车与车内转头。
    const axis = s.camera?.matrixWorld?.elements;
    this.heading = axis ? Math.atan2(axis[2], -axis[0]) : s.heading ?? s.listener.h ?? 0;
    if (s.metro) {
      for (const v of this.voices) if (v.bus) this._release(v, now);
      target(this.airF.frequency, 900, now, .22);
      target(this.air.gain, s.station ? .046 : 0, now, .16);
      target(this.city.gain, s.station ? .039 : 0, now, .16);
      return;
    }
    const count = this._nearby(s, elapsed, now);
    const day = s.hour >= 6 && s.hour < 22, k = (s.cabin ? .27 : 1) * (day ? 1 : .62);
    const traffic = clamp((s.cars || 0) / 55 + count * .15, 0, 1);
    target(this.airF.frequency, s.wet ? 920 : 555, now, .4);
    target(this.air.gain, k * (.019 + .023 * traffic), now, .29);
    target(this.city.gain, k * (.026 + .061 * traffic), now, .35);
    if (!s.cabin && !s.wet && !count && s.hour >= 5 && s.hour < 11 && (this.birdIn -= elapsed) <= 0) {
      this.birdIn = 16 + Math.random() * 25;
      if (!this.a._narrating) this._bird(now);
    }
  }
}
