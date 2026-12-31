// Historical passenger prewarm is useful on the menu; keep the entire exact
// ledger, but let the menu's visual and input work take scheduling precedence.
let latestActivity = -Infinity;
export function noteMenuActivity(now = performance.now()) { latestActivity = now; }
export function menuQuietMs(now = performance.now()) { return Math.max(0, 100 - (now - latestActivity)); }
export async function yieldMenuWork(interactive = () => false) {
  if (typeof document === 'undefined' || interactive()) {
    await new Promise(r => setTimeout(r,0)); return;
  }
  // Bounded only in scheduling time: no work is dropped or skipped. An
  // actual game-start click flips interactive and ends idle waits.
  const wait = menuQuietMs();
  if (wait > 0) await new Promise(r=>setTimeout(r,Math.min(50,wait)));
  if (interactive()) return;
  if (typeof requestIdleCallback === 'function') {
    await new Promise(r=>requestIdleCallback(()=>r(),{timeout:48}));
  } else await new Promise(r=>setTimeout(r,8));
}
