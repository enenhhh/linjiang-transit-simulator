// Far-train display uses exactly the two real bogies (not a point along the route).
// The low-detail mesh never consumes cant/roll, route names, doors or signals.
// Retain the original arithmetic/axes. No changes to near trains or operators.
import { CONSIST } from './train.js';
const TL=CONSIST.length;
export function distantCarPose(train, index, out, bogieA, bogieB) {
  const bogies=CONSIST.cars[index].bogies, forward=train.aEnd, d=train.d, path=train.path;
  path.positionAt(d-(forward?bogies[0]:TL-bogies[0]),bogieA);
  path.positionAt(d-(forward?bogies[1]:TL-bogies[1]),bogieB);
  const dx=bogieA.x-bogieB.x,dz=bogieA.z-bogieB.z,hz=Math.hypot(dx,dz)||1;
  out.x=(bogieA.x+bogieB.x)/2;out.y=(bogieA.y+bogieB.y)/2;out.z=(bogieA.z+bogieB.z)/2;
  out.heading=Math.atan2(dx,dz);out.pitch=Math.atan2(bogieA.y-bogieB.y,hz);
  return out;
}
