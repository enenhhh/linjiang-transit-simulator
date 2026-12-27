// Player cab only. These short preparation times are play timings, not manufacturer procedures.
const PROFILES = {
  ev: ['牵引自检', 1.20], hybrid: ['混动系统启动', 1.85],
  h2: ['燃料电池自检', 2.60], trolley: ['牵引控制器自检', 1.50],
};
export class DriverPower {
  constructor(kind, difficulty) {
    [this.checkLabel, this.seconds] = PROFILES[kind] || PROFILES.ev;
    this.phase = difficulty === 'easy' ? 'ready' : 'off'; this.remaining = 0;
  }
  get lv(){return this.phase !== 'off';}
  get ready(){return this.phase === 'ready';}
  action(which,{gear,park,speed,source,throttle}) {
    if (which === 'lv' && !this.lv) { this.phase = 'aux'; return ''; }
    if (which === 'lv' && this.phase !== 'aux') return '牵引系统未关闭';
    if (which === 'start' && !this.lv) return '低压电源未接通';
    if (this.phase === 'check') return '车辆自检中';
    if (Math.abs(speed) >= .12) return '车辆未停稳';
    if (gear !== 'N') return '不在 N 挡';
    if (!park) return '驻车制动未施加';
    if (throttle > .03) return '加速踏板未松开';
    if (which === 'lv') this.phase = 'off';
    else if (this.ready) this.phase = 'aux';
    else if (!source) return '无可用牵引电源';
    else { this.phase = 'check'; this.remaining = this.seconds; }
    return '';
  }
  step(dt, {gear,park,speed,source,throttle}) {
    if (this.phase !== 'check') return;
    if (!source || gear !== 'N' || !park || Math.abs(speed)>=.12 || throttle>.03) {
      this.phase='aux'; this.remaining=0; return '启动中止：供能或驻车条件已改变';
    }
    if ((this.remaining -= dt) <= 1e-7) { this.phase='ready'; this.remaining=0; }
  }
  guidance(input, difficulty){
    if(difficulty!=='normal')return '';
    switch(this.phase){
      case 'off':return '接通低压电源';
      case 'aux':return !input.handbrake?'施加驻车制动':input.gear!=='N'?'选择 N 挡':'按启动键';
      case 'check':return '';
      default:return input.gear==='N'?'选择 D 挡':input.handbrake?'解除驻车制动':'';
    }
  }
}
