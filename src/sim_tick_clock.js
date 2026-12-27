// Renderer timestamps feed one clock. No tick is discarded or enlarged when the machine stalls.
// At most six ticks per presented frame; outstanding *active* time stays in the accumulator.
export const SIM_HZ=60, SIM_DT=1/SIM_HZ;
export class SimTickClock {
  constructor(){this.ticks=0;this.pendingSeconds=0;this.lastSteps=0;this.maxPendingSeconds=0;}
  advance(elapsed,step){
    if(Number.isFinite(elapsed)&&elapsed>0)this.pendingSeconds+=elapsed;
    let n=0;this.lastSteps=0;
    while(n<6 && this.pendingSeconds+1e-10>=SIM_DT){
      // A mode may exit / pause in an earlier substep. Freeze its unspent active time.
      if(step(SIM_DT)===false)break;
      this.pendingSeconds=Math.max(0,this.pendingSeconds-SIM_DT);++this.ticks;++n;
    }
    this.lastSteps=n;this.maxPendingSeconds=Math.max(this.maxPendingSeconds,this.pendingSeconds);
    return n;
  }
  display(host,paused=false){
    const show=!paused && host.settings?.showFps && this.pendingSeconds>=.5;
    if(!show){if(this.badge){this.badge.remove();this.badge=null;}return;}
    if(!this.badge){const root=host.ui?.root;if(!root?.ownerDocument)return;
      const el=this.badge=root.ownerDocument.createElement('span');el.className='sim-clock-lag';
      el.style.cssText='position:absolute;right:max(6px,env(safe-area-inset-right));bottom:2em;color:#ffd98c;background:#15181bbf;padding:1px 4px;border-radius:3px;font:11px sans-serif;pointer-events:none;z-index:21';root.appendChild(el);}
    const text='模拟待补 '+Math.ceil(this.pendingSeconds)+' 秒';
    if(this.badge.textContent!==text)this.badge.textContent=text;
  }
  dispose(){this.badge?.remove();this.badge=null;}
}
