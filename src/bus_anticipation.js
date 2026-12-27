// SI units. A preview is a speed target, never an intersection permission.
// Reserve travel while the driver unloads traction and builds brake pressure.
export function approachLimit(v, a, gap, grip, endSpeed = 1.2) {
  const decel = 1.85 * grip;
  const reaction = .65 + Math.max(0, a) / 3.2;
  const room = Math.max(0, gap - 1.2 - reaction * Math.max(0, v-endSpeed));
  const target = Math.sqrt(endSpeed*endSpeed + 2*decel*room);
  return Math.max(-3.4 * grip, (target-v)*1.25);
}

// Estimate stopping room for a linear ramp to a constant brake effort.
// Only escalate when normal jerk-limited braking would spend the reserve.
export function stoppingRoom(v, a, brake, jerk) {
  const t = Math.max(0, Math.min((a+brake)/jerk,(a+Math.sqrt(a*a+2*jerk*v))/jerk));
  const speed = Math.max(0, v+a*t-.5*jerk*t*t);
  return v*t+.5*a*t*t-jerk*t*t*t/6+speed*speed/(2*brake);
}
export function reserveBrake(b, gap, dt) {
  if (b.v < .65 || gap < 0) return Infinity;
  const max = 4.2*(b._adhesion || 1), a=b.acc||0;
  const room=gap-.55-b.v*dt*.35;
  if(room >= stoppingRoom(b.v,a,max,7)+.12) return Infinity;
  // Pick the weakest emergency effort that still leaves clearance.
  // This is a game calibration, not a certified braking curve.
  if (room >= stoppingRoom(b.v,a,max,7)-.05 || b.v<1.0) return -max;
  let lo=max, hi=6.4*(b._adhesion||1);
  for(let i=0;i<6;i++){
    const mid=(lo+hi)*.5;
    if(stoppingRoom(b.v,a,mid,12)>room) lo=mid;
    else hi=mid;
  }
  return -hi;
}

// Compare the front bumper ETA with the time needed for the bus to clear.
// A waiting car at the mouth can launch between two reads of the right of way.
// Side roads behind the junction and vehicles already moving away are excluded.
export function approachingSide(b, o, node, radius, distance, left, green) {
  const dx=node.x-o.x, dz=node.z-o.z;
  const sx=Math.sin(o.h), sz=Math.cos(o.h);
  const along=dx*sx+dz*sz, lateral=Math.abs(dx*sz-dz*sx);
  if (along<.5 || lateral>radius+1.5) return false;
  const cos=Math.cos(o.h-b.h);
  if (left && cos<-.65) {
    if(o.ref?.decision?.tt==='left') return false;
  } else if(green || Math.abs(cos)>.72) return false;
  const sp=Math.max(0,o.speed||0), a=Math.max(-4,Math.min(2,o.acc||0));
  const near=along-radius-o.len*.5;
  const e=o.ref?.e;
  if(e && o.ref.mode==='lane' && e.a!==node.id && e.b!==node.id) return false;
  if(near<=4 && near>=-5) return true;
  if(sp<.6 && a<.3) return false;
  const time=Math.min(4.8,(distance+2*radius+b.len)/Math.max(4,b.v)+.5);
  const t=a<0 ? Math.min(time,sp/-a) : time;
  return near<=sp*t+.5*a*t*t+1;
}

// Use walking speed after take-off, not just the first sample at the kerb.
// At low speeds only hold for pedestrians whose path is still approaching.
export function approachingWalker(p, lat, width, speed, distance, length) {
  const signed=(lat-p.off)*(p.offV<0?-1:1);
  const margin=width*.5+1.15;
  if(signed < -margin) return false;
  const walk=Math.min(3.2,Math.max(.8,Math.abs(p.offV||0),(p.vw||0)*1.6));
  const eta=(Math.max(0,distance)+length+2)/Math.max(2.5,Math.min(speed,5.5));
  return signed <= margin+walk*(eta+.9);
}

// Last-resort game boundary. If even an instantly applied maximum brake
// cannot fit, distribute the unavoidable speed correction over the remaining
// physical ticks rather than waiting until the nose touches the line.
// n positive post-step speeds sum to n*v - decel*dt*n*(n+1)/2.
// This supervisor is intentionally distinct from the simulated wheel effort.
export function boundarySpeed(v, distance, dt, grip) {
  if (!(dt > 0 && v > 0 && distance >= 0)) return Infinity;
  const room = Math.max(0,distance-.05);
  const brake=6.4*grip;
  if (room >= v*v/(2*brake)) return Infinity;
  const n=Math.floor(2*room/(v*dt))+1;
  const required=2*(n*v-room/dt)/(n*(n+1)*dt);
  return required>brake ? Math.max(0,v-required*dt) : Infinity;
}
