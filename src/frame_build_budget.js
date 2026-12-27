// Per presented frame, not per simulated 60 Hz tick. Keep an independent
// reservation for each producer: a busy underground station must not starve
// surface preloading, nor vice versa. Charge actual admitted work, never
// elapsed simulation/traffic time. One indivisible generator step may exceed
// its quota; further work is carried to the next frame, not discarded.
export class FrameBuildBudget {
  constructor(){ this.used = {world:0,metro:0}; }
  remaining(lane,limit){return Math.max(0,limit-(this.used[lane]||0));}
  charge(lane,elapsed){this.used[lane]=(this.used[lane]||0)+Math.max(0,elapsed);}
}
