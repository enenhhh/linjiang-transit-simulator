// Map input observation timestamps to the active fixed-step timeline.
// A presented frame may owe many past ticks; do not apply a newly observed
// control to them. DOM input is timestamped on the monotonic performance clock.
// Gamepad samples use their observation time (never guess their earlier state).
export function inputEventTime(event, now=performance.now()) {
  let t=typeof event==='number'?event:event?.timeStamp;
  if(Number.isFinite(t)&&t>1e12&&Number.isFinite(performance.timeOrigin))t-=performance.timeOrigin;
  return Number.isFinite(t)&&t>0 ? Math.min(t,now) : now;
}
const EPS=1e-9;
export class InputHistory {
  constructor(keys=[],touch={},pad=null) {
    this.raw={keys:new Set(keys),touch:{wheel:touch.wheel??null,wheelAngle:touch.wheelAngle||0,throttle:touch.throttle||0,brake:touch.brake||0},pad};
    this.waiting=[];this.events=[];this.spans=[];this.seq=0;this.consumed=0;this.frontier=0;this.lastWall=null;
  }
  record(kind,data,time) { this.waiting.push({kind,data,wall:time,seq:this.seq++}); }
  // Called before step consumption. front is the actual clock frontier:
  // already executed simulation time plus every pending fractional/whole tick.
  admit(raw,now,scale,front,completed) {
    this.consumed=Math.max(this.consumed,completed);
    raw=Number.isFinite(raw)&&raw>0?raw:0;scale=Number.isFinite(scale)&&scale>=0?scale:1;
    this.frontier=front+raw*scale;
    if(raw>0){
      // Use raw duration rather than a capped display delta. Keeping mapping
      // spans until the corresponding debt is repaid also handles queued DOM
      // events dispatched late with an earlier timestamp.
      this.spans.push({w0:now-raw*1000,w1:now,s0:front,s1:this.frontier});
    }
    this.lastWall=now;
    this.mapWaiting();
    this.prune();
  }
  mapWaiting() {
    if(this.lastWall==null||!this.waiting.length)return;
    for(const e of this.waiting){
      let at=this.frontier;
      if(this.spans.length && e.wall < this.spans[0].w0)at=this.spans[0].s0;
      else for(const s of this.spans){
        if(e.wall < s.w0){at=s.s0;break;}
        if(e.wall<=s.w1){
          const f=s.w1>s.w0?Math.max(0,Math.min(1,(e.wall-s.w0)/(s.w1-s.w0))):1;
          at=s.s0+(s.s1-s.s0)*f;break;
        }
      }
      this.events.push({...e,at:Math.max(this.consumed,Math.min(this.frontier,at))});
    }
    this.waiting.length=0;this.events.sort((a,b)=>a.at-b.at||a.seq-b.seq);
  }
  atFrontier(kind,data) {
    this.mapWaiting();
    this.events.push({kind,data,at:this.frontier,seq:this.seq++});
    this.events.sort((a,b)=>a.at-b.at||a.seq-b.seq);
  }
  consume(time,apply) {
    this.consumed=Math.max(this.consumed,time);
    let n=0;
    while(n<this.events.length && this.events[n].at<=time+EPS){
      const e=this.events[n++];apply(e,this.raw);
    }
    if(n)this.events.splice(0,n);
    this.prune();
  }
  prune() {
    let n=0;
    while(n<this.spans.length&&this.spans[n].s1<=this.consumed+EPS)n++;
    if(n)this.spans.splice(0,n);
  }
  // Explicit headless/direct simulation calls historically consumed live
  // inputs rather than presentation time. Keep that diagnostic contract;
  // never replay their already-applied commands in a later live frame.
  drainDirect(apply,keys,touch,pad) {
    this.mapWaiting();
    const all=[...this.events,...this.waiting].sort((a,b)=>a.seq-b.seq);
    this.events.length=this.waiting.length=0;
    for(const e of all)if(e.kind==='action')apply(e,this.raw);
    this.raw.keys=new Set(keys);Object.assign(this.raw.touch,touch);this.raw.pad=pad;
  }
  dispose(){this.waiting.length=this.events.length=this.spans.length=0;}
}
