// Conservative broad phase for long, ordered paths. Reuse numeric storage,
// never saved actor positions or decisions. No quantization or reordering.
const RUN = 8;

// Circle claims are triples [x,z,d]. Group extents keep testing conservative.
export function pointRuns(owner, points, count, triples = false) {
  const runs = owner._pointRuns ??= [];
  for (let i = 0, k = 0; i < count; k++) {
    const end = Math.min(count, i + RUN);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, rx = 0, rz = 0;
    for (; i < end; i++) {
      const x = triples ? points[i * 3] : points[i].x;
      const z = triples ? points[i * 3 + 1] : points[i].z;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      if (!triples) { rx = Math.max(rx, points[i].rx); rz = Math.max(rz, points[i].rz); }
    }
    const b = runs[k] ??= {};
    b.x0=x0; b.x1=x1; b.z0=z0; b.z1=z1; b.rx=rx; b.rz=rz; b.end=triples ? end*3 : end;
  }
  return runs;
}

export function outsideRun(b, x, z, dx, dz) {
  return b.x0-x > dx || x-b.x1 > dx || b.z0-z > dz || z-b.z1 > dz;
}

