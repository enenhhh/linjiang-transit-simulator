// Gate the live rAF loop only. Initial loading, forced frames and single-step
// tools can still call frame() directly. A skipped rAF must not read the clock:
// the next simulation advance receives all elapsed time, including the skip.
export function pacedLoop(host) {
  let previous, due = 0, last = -Infinity, paused;
  host._presentedFrames = 0;
  host._presentedAt = undefined;
  return time => {
    const requested = host.settings?.fpsLimit;
    const limit = !host.renderer.xr?.isPresenting && (requested === 30 || requested === 40 || requested === 60) ? requested : 0;
    const now = Number.isFinite(time) ? time : performance.now();
    if (limit) {
      const period = 1000 / limit;
      if (previous !== limit || now < last || paused !== host.paused) due = now;
      // Fractional deadlines retain cadence on non-integer refresh ratios.
      // Never repay missed presentations in a burst after a long stall.
      if (now + .5 < due) return;
      due = (now - due >= period ? now : due) + period;
    }
    previous = limit; last = now; paused = host.paused;
    host.frame();
    if (!host._exited) {
      host._presentedAt = now;
      ++host._presentedFrames;
    }
  };
}
