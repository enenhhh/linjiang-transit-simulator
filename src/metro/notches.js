// 地铁与有轨电车共用级位和比例，具体加减速度由车型决定。
// P4 至 P1 牵引，0 惰行，B1 至 B7 常用制动，FB 快速制动。
export const NOTCH_MIN = -8, NOTCH_MAX = 4;
export const notchLabel = (n) => (n === 0 ? '0' : n > 0 ? `P${n}` : n <= -8 ? 'FB' : `B${-n}`);
export const notchLever = (n) => (n > 0 ? n / 4 : n < 0 ? Math.max(-1, n / 7) : 0);
