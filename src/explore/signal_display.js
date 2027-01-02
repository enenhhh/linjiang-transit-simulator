// Shared by both driving modes, roadside displays and the read-only inspector.
// A priority phase may outlive the train's physical lock.
export function priorityActive(signals, node) {
  return signals?.hasPriorityControl?.(node) ?? signals?.tramLocks?.has(node) ?? false;
}

export function movementState(signals, node, edge, turn = 'straight') {
  return signals.rawState ? signals.rawState(node, edge, turn) : signals.getState?.(node, edge, turn);
}

export function displayState(signals, node, edge, turn = 'straight') {
  return signals.getState ? signals.getState(node, edge, turn) : signals.rawState?.(node, edge, turn);
}

// AI routes carry turn records. Player routes (including deadheads) instead
// mark the turn samples with the junction id and the incoming edge. Start at
// current progress: a loop may visit the same approach more than once.
export function routeSignalTurn({ city, geo, routeIdx = 0, routeS }, node, edge, dir) {
  const line = geo?.lines?.find(l => l.node === node && l.edge === edge &&
    (l.dirIn == null || l.dirIn === dir) && (routeS == null || l.sExit == null || l.sExit >= routeS));
  if (line?.tt) return line.tt;
  const points = geo?.points;
  if (!points || !city?.turnType) return 'straight';
  let i = routeIdx;
  while (i < points.length && points[i].node == null && points[i].edge === edge && points[i].dirSign === dir) i++;
  if (points[i]?.node !== node) return 'straight';
  const incoming = points[i].edge == null ? points[i-1] : points[i];
  if (incoming?.edge !== edge || incoming.dirSign !== dir) return 'straight';
  while (points[i]?.node === node) i++;
  const out = points[i];
  return out?.edge != null && out.dirSign != null
    ? city.turnType(node, edge, dir, 0, out.edge, out.dirSign) : 'straight';
}

// Save the crossing-time indications; the actual turn is only known at exit.
export function entryReds(signals, node, edge) {
  if(signals?.entryReds && (signals.isSignalized?.(node)||priorityActive(signals,node)))return signals.entryReds(node,edge);
  if (!priorityActive(signals, node)) return null;
  const red = {};
  for (const turn of ['straight', 'left', 'right', 'uturn']) {
    red[turn] = movementState(signals, node, edge, turn)?.color === 'red';
  }
  return red;
}

// Capture the indication seen by the selected driver, not the straight
// signal at a split. A downstream signal is not the current approach.
export function inspectorPhase(signals, record, node, edge) {
  if (!signals?.nodes?.has(node) && !priorityActive(signals, node)) return null;
  const selected = record.line?.node === node && !record.line.downstream && record.road === edge;
  if (selected && record.light) return record.light;
  const turn = selected ? record.nextTurn ?? 'straight' : 'straight';
  return movementState(signals, node, edge, turn)?.color;
}

// rawState may keep a finite braking horizon even when release is unknown.
export function knownSeconds(state, value = state?.remain) {
  return !state?.uncertain && state?.countdownKnown !== false && Number.isFinite(value) ? value : null;
}

export function fastSignalScale(state) {
  if (state?.color !== 'red' || state.controlled || state.tram) return 1;
  const seconds = knownSeconds(state);
  return seconds > 30 ? 3 : seconds > 10 ? 2 : 1;
}
