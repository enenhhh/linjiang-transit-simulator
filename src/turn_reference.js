// Dry free-flow targets in km/h. These are not mandated speeds or permissions.
// Road signs, the actual curve, weather, queues and crossings can all require less.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
export function surfaceGrip(weather,grip) {
  return Math.min(weather==='rain'?.75:weather==='fog'?.88:1,
    Number.isFinite(grip)?clamp(grip,0,1):1);
}
export function roadTurnTarget(tt,angle,k,pace,grip,latBudget,vLimit) {
  if (!(vLimit>=0) || !(k>=0) || !Number.isFinite(angle)) return null;
  if (!['left','right','uturn'].includes(tt))return null;
  const p=clamp(Number.isFinite(pace)?pace:.5,0,1), friction=clamp(grip,0,1);
  const curved=k>.00005?Math.sqrt(Math.max(0,latBudget)*friction/k):Infinity;
  let vRef=tt==='uturn'?9+4*p:(tt==='right'?15:20)+5*p;
  if(tt!=='uturn') {
    // Widen the reference only if both the bearing and operating radius support it.
    // A shallow turn with a sudden hole in its alignment is still a tight corner.
    const shallow=smooth((Math.PI*.5-Math.abs(angle))/(Math.PI*.33));
    const broad=smooth(((1/Math.max(.00001,k))-13)/42);
    vRef+=shallow*broad*(tt==='right'?23:18);
  }
  return Math.min(vLimit,curved,(vRef/3.6)*Math.sqrt(friction));
}
export function bendAngle(e,dir,o,outDir){
  if(!e?.dir||!o?.dir)return NaN;
  return Math.acos(clamp((e.dir.x*o.dir.x+e.dir.z*o.dir.z)*dir*outDir,-1,1));
}
// 6m wheelbase-scale heading window; extend entry/exit by their true tangents.
// Cache only static movement geometry, never speed, grip, posted limit or driver.
export function pathCurvature(pts,entry,exit){
  if(!pts?.length||pts.length<2)return 0;
  const ss=[0];for(let i=1;i<pts.length;i++)ss.push(ss[i-1]+Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z));
  const L=ss.at(-1);if(!(L>.1))return 0;
  const pos=s=>{
    if(s<=0||s>=L){const start=s<=0,p=start?pts[0]:pts.at(-1),h=start?entry:exit,d=start?s:s-L;return [p.x+d*Math.sin(h),p.z+d*Math.cos(h)]}
    let j=1;while(j<ss.length-1&&ss[j]<s)j++;
    const f=(s-ss[j-1])/(ss[j]-ss[j-1]||1),a=pts[j-1],b=pts[j];
    return[a.x+(b.x-a.x)*f,a.z+(b.z-a.z)*f]
  };
  const hd=s=>{const a=pos(s-2.5),b=pos(s+2.5);return Math.atan2(b[0]-a[0],b[1]-a[1])};
  let max=0;const intervals=clamp(Math.ceil(L/2),3,80);
  for(let i=0;i<=intervals;i++){const s=i*L/intervals,dh=hd(s+2.5)-hd(s-2.5);
    max=Math.max(max,Math.abs(Math.atan2(Math.sin(dh),Math.cos(dh)))/5)}
  return max;
}
