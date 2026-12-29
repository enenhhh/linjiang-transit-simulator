// Front-frame coordinates match buildArticBus: +z forward; hinge rotation is relative yaw.
// The exterior suspension sway is cosmetic. Use the structural pose including deck pitch.
export function advanceArticulation(phi, speed, yawRate, A, dt) {
  const om = -yawRate;
  return Math.max(-.9, Math.min(.9, phi + dt * ((-speed * Math.sin(phi) - A.hitch * om * Math.cos(phi)) / A.trailer - om)));
}
function place(o, p, x, z, localH, len, wid) {
  const s=Math.sin(p.h), c=Math.cos(p.h), cp=Math.cos(p.pitch||0), sp=Math.sin(p.pitch||0);
  const hsin=Math.sin(localH), hcos=Math.cos(localH);
  o.x=p.x+c*x+s*z*cp; o.z=p.z-s*x+c*z*cp; o.y=(p.y||0)+z*sp;
  o.pitch=Math.asin(Math.max(-1,Math.min(1,sp*hcos)));
  o.h=p.h+Math.atan2(hsin,cp*hcos);
  o.len=len*Math.hypot(hsin,cp*hcos);o.wid=wid;o.height=p.height;
}
export function fillPlayerBodies(p, out) {
  const A=p.def.artic, joint=p.length/2-A.front-A.gap/2, off=-(A.gap+A.rear)/2, phi=p.artAngle;
  place(out[0],p,0,p.length/2-A.front/2,0,A.front,p.width);
  place(out[1],p,off*Math.sin(phi),joint+off*Math.cos(phi),phi,A.rear,p.width);
  // The corrugated connector rotates at half angle between the two solid shells.
  place(out[2],p,0,joint,phi*.5,A.gap+.24,p.width-.15);
  return out;
}
// Sensor along the face axis. Project the other OBB onto this local direction
// (using length alone for a crossing vehicle overstates the echo by metres).
export function bumperGap(b, o, sign) {
  const sx=Math.sin(b.h),cz=Math.cos(b.h),dx=o.x-b.x,dz=o.z-b.z;
  const along=(dx*sx+dz*cz)*sign, side=Math.abs(dx*cz-dz*sx);
  if(along<0)return Infinity;
  const diff=(o.h??b.h)-b.h,co=Math.abs(Math.cos(diff)),si=Math.abs(Math.sin(diff));
  const hl=(o.len||2)/2,hw=(o.wid||1)/2;
  if(side>b.wid/2+hl*si+hw*co+.55)return Infinity;
  const d=Math.max(0,along-b.len/2-hl*co-hw*si);
  return d<=12?d:Infinity;
}
