// Normalized plan-view motion for an inward-gliding bus door leaf.
// Reference: Masats EP3460153B1, drive lever plus carriage under the lintel.
// These dimensions are tuned to the simulator, not copied from a production door.
// u = inward from the sidewall, v = towards this leaf's outer jamb.
export const GUIDE_FROM_SEAM = .08;
const PIN_FROM_JAMB = .17, OPEN_V = -.075, CRANK_U = .51;
const PIN_CLOSED_V = -PIN_FROM_JAMB;
const BETWEEN = 1 - PIN_FROM_JAMB - GUIDE_FROM_SEAM;
// The crank's axle is on the perpendicular bisector of the pin's end positions.
// Hence the driven pin describes a circular arc, not a lerp of door positions.
const CRANK_V = (CRANK_U ** 2 - (BETWEEN - CRANK_U) ** 2 + PIN_CLOSED_V ** 2 - OPEN_V ** 2) / (2 * (PIN_CLOSED_V - OPEN_V));
const R2 = CRANK_U ** 2 + (PIN_CLOSED_V - CRANK_V) ** 2;

/** Rotate about the travelling seam-side carriage. It moves parallel to the sidewall. */
export function inwardDoorGuide(t, out) {
  const e = t * t * (3 - 2 * t);
  const angle = Math.PI / 2 * e;
  const pinU = BETWEEN * Math.sin(angle);
  const pinV = CRANK_V + Math.sqrt(R2 - (pinU - CRANK_U) ** 2);
  out.angle = angle;
  out.guideTravel = t === 0 ? 0 : pinV - BETWEEN * Math.cos(angle) + 1 - GUIDE_FROM_SEAM;
}
