// A green extension rewinds this node's phase clock. Test the granted amount
// (in signal seconds) before changing the offset or consuming the cycle's grant.
export function reopensWalk({ city }, info, greenGroup, remaining, extension) {
  for (const [edge, group] of info.groups) {
    if (group === greenGroup) continue;
    // Same crossing width, 1 m/s clearance and strict WALK cutoff as pedState.
    const road = city.edges[edge];
    const width = road && city.edgeHalfWidth ? city.edgeHalfWidth(road) * 2 : 12;
    const tail = Math.max(4, width - (info.Y + info.R));
    if (remaining <= tail && remaining + extension > tail) return true;
  }
  return false;
}
