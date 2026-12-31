// SI units. A slice bounds a rigid rectangle during translation AND rotation.
// For a linear centre/chord the maximum deviation of a rotating corner from
// its endpoint chord is <= radius * deltaHeading² / 8. Include that error
// even on very short segments. The four SAT axes avoid grid aliasing.
export function slice(a,b,len,wid,lo,hi,pad=.15) {
  const dh=Math.atan2(Math.sin(b.h-a.h),Math.cos(b.h-a.h));
  const h=a.h+dh*.5, sn=Math.sin(h), cs=Math.cos(h);
  const dx=(b.x-a.x)*.5,dz=(b.z-a.z)*.5;
  const err=pad+Math.hypot(len,wid)*dh*dh/16;
  const k=Math.abs(Math.sin(dh*.5));
  const l=(len+wid*k)*.5+Math.abs(dx*sn+dz*cs)+err;
  const w=(wid+len*k)*.5+Math.abs(dx*cs-dz*sn)+err;
  return {x:a.x+dx,z:a.z+dz,sn,cs,l,w,lo,hi,
    rx:Math.abs(sn)*l+Math.abs(cs)*w,rz:Math.abs(cs)*l+Math.abs(sn)*w};
}
export function touches(a,b) {
  const x=b.x-a.x,z=b.z-a.z;
  if(Math.abs(x)>a.rx+b.rx||Math.abs(z)>a.rz+b.rz)return false;
  const c=Math.abs(a.cs*b.cs+a.sn*b.sn),s=Math.abs(a.cs*b.sn-a.sn*b.cs);
  return Math.abs(x*a.sn+z*a.cs)<=a.l+b.l*c+b.w*s &&
    Math.abs(x*a.cs-z*a.sn)<=a.w+b.w*c+b.l*s &&
    Math.abs(x*b.sn+z*b.cs)<=b.l+a.l*c+a.w*s &&
    Math.abs(x*b.cs-z*b.sn)<=b.w+a.w*c+a.l*s;
}
export function sweep(at,start,end,len,wid,step=1,pad=.15) {
  const boxes=[];
  let p=at(start);
  for(let d=start;d<end;){
    const next=Math.min(d+step,end),q=at(next);
    boxes.push(slice(p,q,len,wid,d,next,pad));
    p=q;d=next;
  }
  return boxes;
}
// For each interval of A retain the range of B that can touch it. Keep
// disconnected zones separate. Never free a stationary body by timeout.
export function intersections(A,B) {
  const hits=[];
  for(const a of A){
    let span=null;
    for(const b of B){
      if(!touches(a,b))continue;
      if(!span||span.end<b.lo){
        span={lo:a.lo,hi:a.hi,start:b.lo,end:b.hi};hits.push(span);
      }else span.end=Math.max(span.end,b.hi);
    }
  }
  return hits;
}
export function eta(distance,v,acc=0) {
  if(distance<=0)return 0;
  const disc=v*v+2*distance*acc;
  return disc<=0?Infinity:2*distance/(v+Math.sqrt(disc));
}
export function simultaneous(z,a,av,b,bv,margin=1,accA=1.6,accB=1.6) {
  return z.hi>=a && z.end>=b &&
    eta(z.lo-a,av,accA)<=eta(z.end-b,bv)+margin &&
    eta(z.start-b,bv,accB)<=eta(z.hi-a,av)+margin;
}
