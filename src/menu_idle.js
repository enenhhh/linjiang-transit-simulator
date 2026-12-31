// Historical passenger prewarm is useful on the menu; keep the entire exact
// ledger, but let the menu's visual and input work take scheduling precedence.
let latestActivity = -Infinity;
export function noteMenuActivity(now = performance.now()) { latestActivity = now; }
export function menuQuietMs(now = performance.now()) { return Math.max(0, 180 - (now - latestActivity)); }
export async function yieldMenuWork(interactive = () => false) {
  if (typeof document === 'undefined' || interactive()) {
    await new Promise(r => setTimeout(r,0)); return;
  }
  // Bounded only in scheduling time: no work is dropped or skipped. An
  // actual game-start click flips interactive and ends idle waits.
  // Do not spend an idle-wait timeout during a user's next tap. The
  // pending menu task is retained, and a start-game click can take over.
  while(!interactive()&&menuQuietMs()>0)await new Promise(r=>setTimeout(r,Math.min(50,menuQuietMs())));
  if(interactive()){await new Promise(r=>setTimeout(r,0));return;}
  if (typeof requestIdleCallback === 'function') {
    await new Promise(r=>requestIdleCallback(()=>r(),{timeout:72}));
  } else await new Promise(r=>setTimeout(r,8));
  while(!interactive()&&menuQuietMs()>0)await new Promise(r=>setTimeout(r,Math.min(50,menuQuietMs())));
}
