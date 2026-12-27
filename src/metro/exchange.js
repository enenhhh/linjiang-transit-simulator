// 按最近车门安排上下车路径。使用运营层提供的分批交换时刻。
import { CONSIST, metroCarPax, metroStandingPose, metroSeatOrder } from './train.js';

const unit = i => Math.max(0, Math.min(1, i));
const lerp = (i, t, e) => i + (t - i) * e;
export function cabinPose(car, carIndex, slot, seated) {
  if (!seated) return metroStandingPose(carIndex, slot);
  const seats = car.seats,
    seat = seats[metroSeatOrder(slot, seats.length)];
  return car.rot ? { x: -seat.x, z: -seat.z, h: seat.h + Math.PI } : seat;
}
export function exchangePlan(train, carIndex, car) {
  const side = (train.doorSide === 'left' ? 1 : -1) * (train.aEnd ? 1 : -1),
    base = metroCarPax({ load: train.exchangeBase }, carIndex),
    spec = CONSIST.cars[carIndex],
    doors = spec.doors.map(offset => spec.center - offset),
    list = [];
  let end = 0;
  for (const group of train.exchangeGroups) {
    const before = metroCarPax({ load: group.from }, carIndex),
      after = metroCarPax({ load: group.to }, carIndex),
      queues = [[], [], [], []];
    for (const seated of [true, false]) {
      const key = seated ? 'seated' : 'visibleStanding';
      for (let slot = before[key]; slot < after[key]; slot++) {
        const pose = cabinPose(car, carIndex, slot, seated);
        let nearest = 0;
        for (let door = 1; door < 4; door++)
          Math.abs(pose.z - doors[door]) < Math.abs(pose.z - doors[nearest]) && (nearest = door);
        queues[nearest].push({ p: pose, di: nearest, sit: seated, i: slot });
      }
    }
    const hidden = after.standing - before.standing - (after.visibleStanding - before.visibleStanding);
    for (let i = 0; i < Math.ceil(hidden * 0.4); i++) {
      const door = i % 4;
      queues[door].push({
        p: metroStandingPose(carIndex, (i * 5) % 64),
        di: door,
        sit: false,
        i: i + 80,
        proxy: true,
      });
    }
    for (const queue of queues) {
      const interval = Math.max(0.72, group.duration / queue.length);
      if (group.out) {
        queue.reverse();
      }
      queue.forEach((rider, index) => {
        rider.side = side;
        rider.out = group.out;
        rider.door = doors[rider.di];
        rider.lane = index % 2 ? 1 : -1;
        rider.start =
          group.start + Math.min(group.duration, index * interval) + 0.05 * ((carIndex + rider.di) % 4);
        rider.aisle = Math.abs(rider.p.z - rider.door) / 1.6;
        rider.turn = Math.abs(rider.p.x) / 1.35;
        rider.length = 1.55 + rider.aisle + rider.turn + (rider.sit ? 0.46 : 0);
        end = Math.max(end, rider.start + rider.length + (rider.out ? 1.05 : 0));
        list.push(rider);
      });
    }
  }
  return { list, base, end, source: train.flowExchange };
}
export function writeExchange(entry, now, result) {
  const elapsed = now - entry.start,
    time = entry.out ? entry.length - elapsed : elapsed,
    { p: pose, door, side, lane } = entry;
  if (time < 0)
    return !entry.out || time < -1.05
      ? false
      : ((result.x = side * (2.36 - time * 0.74)),
        (result.z = door + lane * (-time * 1.06)),
        (result.h = Math.atan2(side * 0.74, lane * 1.06)),
        (result.sit = false),
        (result.sy = 1 + 0.009 * Math.sin(10 * time)),
        (result.bob = 0.014 * Math.sin(12 * time)),
        true);
  if (time >= entry.length)
    return entry.proxy && !entry.out
      ? false
      : (Object.assign(result, { x: pose.x, z: pose.z, h: pose.h, sit: entry.sit, sy: 1, bob: 0 }), true);
  let heading,
    turn = 0;
  if (time < 1.55) {
    result.x = side * 2.36 * (1 - time / 1.55);
    result.z = door + (entry.out ? 0 : lane * 0.64 * unit(1 - time / 0.55));
    heading = (-side * Math.PI) / 2;
  } else {
    if (time < 1.55 + entry.aisle) {
      result.x = 0;
      result.z = lerp(door, pose.z, (time - 1.55) / entry.aisle);
      heading = pose.z > door ? 0 : Math.PI;
    } else {
      result.z = pose.z;
      result.x = pose.x * unit((time - 1.55 - entry.aisle) / Math.max(0.001, entry.turn));
      heading = (Math.sign(pose.x) * Math.PI) / 2;
      turn = unit((time - 1.55 - entry.aisle - entry.turn) / 0.46);
    }
  }
  if (entry.out) {
    heading += Math.PI;
  }
  result.h = heading + Math.atan2(Math.sin(pose.h - heading), Math.cos(pose.h - heading)) * turn;
  result.sit = false;
  result.sy = turn > 0 ? 1 - 0.19 * turn : 1 + 0.009 * Math.sin(10 * time);
  result.bob = 0.022 * Math.sin(11 * time) ** 2 * (1 - turn);
  return true;
}
