// Metro V1 physically driven synthesis: a local adaptation of the supplied prototype.
// The existing train, pan, distance, joints, door logic, slider paths and lifecycle stay in charge.
const limit = (x, max = 1) => Math.min(max, Math.max(0, x));
const smooth = x => (x = limit(x), x*x*(3-2*x));
const db = d => 10**(d/20);
const installed = new WeakSet();
// Fixed reserve for simultaneous train effects and system TTS. Not realtime normalization.
export const METRO_V1_HEADROOM = .43;

// 41.5 Hz per m/s is an audible reference in the old patch, NOT a measured gear ratio.
// Keep this relationship while revealing other orders as speed rises.
export function response(state, narrating = false) {
  const speed = Math.abs(state.v || 0), kmh = speed * 3.6;
  const platform = !!state.platform, interior = state.inside !== false && !platform;
  const tunnel = !!state.tunnel;
  const spin = smooth(speed/1.1), rolling = smooth(kmh/10);
  const mid = smooth((kmh-10)/30), fast = smooth((kmh-34)/39), express = smooth((kmh-68)/33);
  const force = Math.max(0, state.Ftr || 0), electric = Math.max(0, state.Fe || 0);
  const tr = Math.sqrt(limit(force/275000)), regen = Math.sqrt(limit(electric/275000));
  const kw = Math.sqrt(limit(force*speed/3100000));
  const recovery = Math.sqrt(limit(electric*speed/4200000));
  const push = (.91-.55*mid)*tr + (.09+.55*mid)*kw;
  const pull = (.86-.48*mid)*regen + (.14+.48*mid)*recovery;
  const location = !interior ? (platform ? .87 : .91) : state.cab ? .87 : state.motorCar===false ? .78 : 1;
  // The elevated cabin has much less shell noise. Keep the order cues there
  // without making the gear mesh louder than the wheels at sustained power.
  const body = platform ? .78 : !interior ? .56 : tunnel ? .87-.13*fast : .72-.29*mid;
  const drive = spin * location * body * (state.nearBogie ? 1.065 : 1);
  const on = limit(push+.76*pull), brake = limit(.48*push+.94*pull);
  const open = smooth((kmh-2)/13), high = smooth((kmh-18)/31);
  // A residual gear mesh is mechanical: traction itself dies away when coasting.
  const gain0 = drive * (.020+.037*mid+.008*fast) * on;
  const gain1 = drive * (.017+.033*high+.022*fast+.009*express) * open * on;
  const gain2 = drive * (.010+.025*mid+.026*fast+.012*express) * open * (on+.078);
  const gain3 = drive * (.013+.019*mid+.027*fast+.014*express) * high * (.68*on+.32*brake);
  const gain4 = drive * (.016+.019*mid+.025*fast) * open * brake;
  const gain5 = drive * .020 * on * (1-.80*mid) * (1-fast);
  // The untouched global bed ducks by .54. Only compensate this instance,
  // subtracting the original speed-dependent compensation already upstream.
  const factory = 1+.59*(interior ? Math.sqrt(limit(speed/16.67)) : 0);
  const pa = narrating ? 1/(.54*factory) : 1;
  const guard = state.warn || state.eb || state.vig;
  const priority = guard ? .60 : 1;
  const rail = priority * db(rolling * (interior ? (tunnel?2.0:2.9) : 2.6) + .55*fast+.60*express);
  const old = 1 + spin*(.38+.28*on+.40*fast);
  const motor = priority*old*pa;
  const ambience = rail * (narrating ? 1+(pa-1)*(.85+.15*rolling) : 1);
  // The extra high-speed rush uses its own filter but shares the real pan and reflections.
  const rush = (.025*mid+.066*fast+.054*express) * (tunnel?1:.74) * (interior?1:.85);
  const edge = .007*rolling+.016*high+.036*fast+.030*express;
  return {speed,kmh,push,pull,mid,fast,express,drive,on,spin,rolling,motor,ambience,rush,edge,
    shell: interior && tunnel ? 1-.24*mid-.08*express : 1,
    air:1+.11*mid+.16*fast+.25*express,
    railRate:1+.13*high+.22*fast+.37*express,
    tones:[gain0,gain1,gain2,gain3,gain4,gain5],
    frequencies:[16.6*speed,24.90*speed,41.5*speed,62.25*speed,33.2*speed,
      794+8.30*speed+32*smooth((kmh-12)/10)]};
}

// A separate optional trim for running trains. It does not key off the PA:
// narration must not suddenly make the train louder. Avoid boosting stops,
// passenger alerts and distant platform impacts as if they were in the cab.
export function trainTrim(state) {
  if (state.warn || state.eb || state.vig) return 1;
  const kmh = Math.abs(state.v || 0) * 3.6;
  const amount = state.platform ? 1.0 : state.inside === false ? 1.8
    : 3.35 - .52*smooth((kmh-72)/25);
  return db(amount * smooth((kmh-1)/16));
}

export function install(a, {trainFirst = true} = {}) {
  if (!a?.ok || installed.has(a)) return a;
  installed.add(a);
  const c=a.ctx;
  function insert(src,dest){
    const gain=a._gain(1,dest); src.disconnect(dest); src.connect(gain); return gain.gain;
  }
  const motor=insert(a.out,a.bus.gEngine), rail=insert(a.amb,a.bus.gAmbient);
  const shell=insert(a.shell.g,a.spatial), air=insert(a.air.g,a.spatial);
  // All of the additional tonal paths sit BEFORE motorPan, including modulation.
  const rotor=a._osc('sine',24), mod=a._gain(0); rotor.connect(mod);
  const voices=Array.from({length:6},(_,i)=>{
    const g=a._gain(0,a.motorPan), o=a._osc('sine',90,g);
    const roll=i===0?.31:i===1?.23:i===5?.028:.115;
    o.setPeriodicWave(c.createPeriodicWave(new Float32Array(5),new Float32Array([0,1,roll,.35*roll,.18*roll])));
    if(i===1 || i===2 || i===3 || i===5)mod.connect(o.frequency);
    return {freq:o.frequency,amp:g.gain};
  });
  const texture=(hz,q,src)=>{
    const g=a._gain(0,a.spatial), filter=a._filt('bandpass',hz,q,g);src.connect(filter);
    return {freq:filter.frequency,amp:g.gain};
  };
  const rush=texture(650,.79,a.air.src), grit=texture(1100,1.50,a.rail.src);
  const update=a.update;
  let nextUpdate=-Infinity, lastSource, lastFlags=-1;
  a.update=function (state) {
    if(!this._live())return;
    const now=this.ctx.currentTime;
    update.call(this,state);
    // Original sound, safety and door checks remain per game update. The
    // six additional continuously smoothed orders need at most 30 Hz of
    // target automation, not repeated schedules on the same audio tick.
    const flags=(state.warn||state.eb||state.vig?1:0)|(this.bus._narrating?2:0)|
      (state.Ftr>1?4:0)|(state.Fe>1?8:0)|(state.platform?16:0)|
      (state.inside===false?32:0)|(state.cab?64:0)|(state.motorCar===false?128:0)|
      (state.tunnel?256:0)|(state.nearBogie?512:0);
    if(now<nextUpdate && flags === lastFlags && state.sourceId === lastSource)return;
    nextUpdate=now+1/30;lastFlags=flags;lastSource=state.sourceId;
    const p=response(state,!!this.bus._narrating);
    const set=(param,v,t=.10)=>param.setTargetAtTime(v,now,t);
    const attack=(state.warn || state.eb || state.vig) ? .035 : this.bus._narrating ? .067 : .20;
    const boost = trainFirst ? trainTrim(state) : 1;
    set(motor,p.motor*boost*METRO_V1_HEADROOM,attack);set(rail,p.ambience*boost*METRO_V1_HEADROOM,attack);
    set(shell,p.shell,.18);set(air,p.air,.16);
    set(rotor.frequency,Math.max(7,4.15*p.speed),.038);
    set(mod.gain,(.34+.088*p.speed+1.2*p.fast)*p.on*3.9,.085);
    for(let i=0;i<voices.length;i++){
      const f=p.frequencies[i], v=voices[i];
      // The small separation imitates the spread of several machines. No pitch resets.
      const spread=1+.0011*Math.sin(now*3.3+i*1.7)+.00063*Math.sin(now*11.2+i);
      set(v.freq,Math.max(32,f*spread),.038);
      set(v.amp,p.tones[i]*smooth((f-34)/38),i===5?.061:.088);
    }
    set(rush.freq,340+24*p.speed+370*p.express,.14);set(rush.amp,p.rush,.19);
    set(grit.freq,510+48*p.speed+220*p.express,.13);set(grit.amp,p.edge*p.railRate,.12);
  };
  a.tractionMode = trainFirst ? 'v1-train-first' : 'v1-enhanced';
  return a;
}
