// 自动画质：规则在 gfx.js 的 autoQualityStep（三个模式共用）
import { autoQualityStep, scaleStep } from '../gfx.js';

export class AutoQuality {
  /** host 需要有 settings、quality、applyRenderSettings()，可选 hud.toast / ui.toast */
  constructor(host) { this.host = host; this.fps = 60; this.acc = 0; this.n = 0; }
  tick(dt) {
    this.acc += dt; this.n++;
    if (this.acc < 0.5) return;
    this.fps = this.n / this.acc; this.acc = 0; this.n = 0;
    const h = this.host;
    scaleStep(h,this.fps);
    autoQualityStep(h, this.fps, 0.5, (t) => (h.hud?.toast || h.ui?.toast)?.call(h.hud || h.ui, t));
  }
}
