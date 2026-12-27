// 车门到座位或站位的步行路径。每帧先归还上一帧借用的实例，再布置新一帧乘客。
import { Matrix4, Color } from 'three';

function cabinPath(i, t, e, doorX, doorZ, frontZ, platformZ) {
  const upper = t > 2,
    points = [
      [doorX, 0.36, doorZ],
      [0, 0.36, doorZ],
    ];
  if (upper) {
    points.push(
      [0, 0.36, frontZ - 1.84],
      [0.71, 0.36, frontZ - 1.84],
      [0.71, 2.37, frontZ - 3.46],
      [0, 2.37, frontZ - 3.46]
    );
  } else {
    if (e < platformZ) {
      points.push([0, 0.36, platformZ + 0.35], [0, 0.78, Math.max(platformZ - 0.42, e)]);
    }
  }
  points.push([0, upper ? 2.37 : e < platformZ ? 0.78 : 0.36, e], [i, t, e]);
  let time = 0;
  return points.map(([px, py, pz], index) => {
    const previous = points[index - 1];
    if (index) {
      time +=
        Math.hypot(px - previous[0], py - previous[1], pz - previous[2]) /
        (Math.abs(py - previous[1]) > 1 ? 0.93 : 1.36);
    }
    return { x: px, y: py, z: pz, time };
  });
}
export function cabinMotion(seated, standing, seats, halfWidth, frontZ, platformZ, doorZ) {
  const hidden = new Matrix4().makeScale(1e-5, 1e-5, 1e-5),
    matrix = new Matrix4(),
    color = new Color();
  let oldCount = 0,
    lastSeq = 0,
    lastKey,
    lastSeed;
  const moving = [];
  function restore(person) {
    person.proxy ||
      (person.batch.setMatrixAt(person.idx, person.target), (person.batch.instanceMatrix.needsUpdate = true));
  }
  const backup = Array.from({ length: 24 }, () => ({ m: new Matrix4(), c: new Color() }));
  let count = 0;
  const update = (total, seed, bus, entryZ) => {
    const now = bus?.cabinClock ?? 0,
      seq = bus?.cabinSeq ?? 0,
      reset = lastKey !== bus?.cabinKey || lastSeed !== seed || seq < lastSeq;
    for (let i = moving.length - 1; i >= 0; i--) {
      const rider = moving[i];
      if (reset || rider.slot >= total || now >= rider.end) {
        if (lastSeed === seed) {
          restore(rider);
        }
        moving.splice(i, 1);
      }
    }
    if (!reset && seq > lastSeq && total > oldCount)
      for (let slot = Math.max(oldCount, total - (seq - lastSeq)); slot < total; slot++) {
        const isSeated = slot < seats,
          idx = isSeated ? slot : slot - seats,
          batch = isSeated ? seated : standing;
        if (moving.length >= 22) break;
        const proxy = idx >= batch.count;
        if (proxy && !batch.count) break;
        const target = new Matrix4();
        batch.getMatrixAt(proxy ? (idx * 7) % batch.count : idx, target);
        if (proxy) {
          const existing = moving.find(
            other => !other.proxy && other.slot === seats + ((idx * 7) % batch.count)
          );
          if (existing) {
            target.copy(existing.target);
          }
        }
        const [x, y, z] = target.elements.slice(12, 15),
          path = cabinPath(x, y, z, -halfWidth + 0.6, entryZ ?? doorZ, frontZ, platformZ),
          travel = path.at(-1).time;
        moving.push({
          slot: slot,
          idx: proxy ? (idx * 7) % batch.count : idx,
          batch: batch,
          target: target,
          seated: isSeated,
          proxy: proxy,
          path: path,
          travel: travel,
          start: now,
          end: now + travel + 0.48,
        });
        proxy || batch.setMatrixAt(idx, hidden);
        batch.instanceMatrix.needsUpdate = true;
      }
    oldCount = total;
    lastKey = bus?.cabinKey;
    lastSeed = seed;
    lastSeq = seq;
    for (const rider of moving) {
      const elapsed = Math.max(0, now - rider.start),
        walkTime = Math.min(elapsed, rider.travel),
        path = rider.path;
      let index = 1;
      for (; index < path.length - 1 && path[index].time < walkTime;) index++;
      const from = path[index - 1],
        to = path[index],
        fraction = (walkTime - from.time) / Math.max(0.001, to.time - from.time),
        settle = Math.max(0, (elapsed - rider.travel) / 0.48),
        sway = Math.sin(10.8 * walkTime) * (1 - settle),
        walkHeading = Math.atan2(to.x - from.x, to.z - from.z),
        heading = Math.atan2(rider.target.elements[8], rider.target.elements[10]);
      matrix.makeRotationY(
        walkHeading + Math.atan2(Math.sin(heading - walkHeading), Math.cos(heading - walkHeading)) * settle
      );
      matrix.elements[5] = 1 + settle * (rider.target.elements[5] * (rider.seated ? 0.8 : 1) - 1);
      matrix.elements[4] = sway * 0.023;
      matrix.setPosition(
        from.x + (to.x - from.x) * fraction,
        from.y + (to.y - from.y) * fraction + 0.022 * sway * sway,
        from.z + (to.z - from.z) * fraction
      );
      const slot = standing.count++,
        saved = backup[count++];
      saved.k = slot;
      standing.getMatrixAt(slot, saved.m);
      standing.getColorAt(slot, saved.c);
      standing.setMatrixAt(slot, matrix);
      rider.batch.getColorAt(rider.idx, color);
      standing.setColorAt(slot, color);
    }
    if (moving.length) {
      standing.instanceMatrix.needsUpdate = true;
      standing.instanceColor.needsUpdate = true;
    }
  };
  update.before = () => {
    if (count) {
      for (; count;) {
        const { k: idx, m: transform, c: tint } = backup[--count];
        standing.setMatrixAt(idx, transform);
        standing.setColorAt(idx, tint);
      }
      standing.instanceColor.needsUpdate = true;
      standing.instanceMatrix.needsUpdate = true;
    }
  };
  return update;
}
