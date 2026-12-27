// Presentation-only distance tests. Retain Math.hypot in the guard band,
// for malformed/huge inputs and whenever the numeric Euclidean distance
// is consumed (priority and the selected nearest segment point).
const separated=(q,r2)=>Math.abs(q-r2)>1e-10*Math.max(1,q,r2);
export function displayDistanceBelow(x,z,r){
  const q=x*x+z*z,r2=r*r;
  return r>=0&&Number.isFinite(q)&&Number.isFinite(r2)&&r<1e8&&separated(q,r2)?q<r2:Math.hypot(x,z)<r;
}
export function displayDistanceAbove(x,z,r){
  const q=x*x+z*z,r2=r*r;
  return r>=0&&Number.isFinite(q)&&Number.isFinite(r2)&&r<1e8&&separated(q,r2)?q>r2:Math.hypot(x,z)>r;
}
export function nearestDisplayPoint(points,x,z,out){
  let d=Infinity,np=null,best2=Infinity;
  for(const p of points){
    const dx=p[0]-x,dz=p[2]-z,q=dx*dx+dz*dz;
    // Only reject a point demonstrably farther than an exact current
    // winner. Equal/near-ties still use original hypot and source order.
    if(Number.isFinite(q)&&Number.isFinite(best2)&&q>best2&&separated(q,best2))continue;
    const dd=Math.hypot(dx,dz);
    if(dd<d){d=dd;np=p;best2=q;}
  }
  out.d=d;out.np=np;return out;
}
