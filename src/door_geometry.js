import { vehiclePoint } from './road_vehicle.js';

// Same longitudinal offsets as the full mesh, also before a shell exists.
export function localDoors(t) {
  if(t.doorAt)return t.doorAt.slice();
  const front=t.length/2;
  const doors=[front-.95];
  if(t.doors>=2)doors.push(front-t.frontOverhang-(t.key==='b8'?t.wheelbase-1.35:t.wheelbase*.5+.2));
  if(t.artic)doors.push(front-t.artic.front-t.artic.gap-t.artic.rear*.5+.55);
  return doors;
}
export function doorPoint(p,t,i,z,art=0,x=-t.width/2-.3,y=0){
  if(t.artic&&i===2&&art){
    const joint=t.length/2-t.artic.front-t.artic.gap*.5;
    const h=Math.max(-.95,Math.min(.95,art)),c=Math.cos(h),s=Math.sin(h),d=z-joint;
    return vehiclePoint(p,c*x+s*d,y,joint+c*d-s*x);
  }
  return vehiclePoint(p,x,y||0,z);
}
