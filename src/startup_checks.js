// 重建只处理一种预期失败：打包时与运行时的输入不一致。其它异常保留原堆栈。
export class CityPlanMismatch extends Error {}
export function checkPlan(condition, phase) {
  if (!condition) throw new CityPlanMismatch(phase);
}

// 只保存每个候选地块占不占用的一位，不存十万栋建筑，不跳过位置、材质、随机数生成。
// 每 2048 项同时核对位置、尺寸、方向和取舍的摘要，发现序列漂移则整城按原算法重算。
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function lotDecisions(plan, record) {
  let count = 0, hash = 2166136261, bits = 0, data = '';
  const checks = [];
  const add = n => { hash = Math.imul(hash ^ n, 16777619); };
  const checkpoint = () => {
    if (plan) checkPlan(plan.checks[Math.floor((count - 1) / 2048)] === hash, '地块校验');
    else checks.push(hash);
  };
  return {
    next(l, allowed) {
      const offset = count % 6;
      if (plan) {
        if (!offset) {
          bits = alphabet.indexOf(plan.data[count / 6]);
          checkPlan(bits >= 0 && count < plan.count, '地块长度');
        }
        allowed = !!(bits & (1 << offset));
      } else {
        if (allowed) bits |= 1 << offset;
        if (offset === 5) { data += alphabet[bits]; bits = 0; }
      }
      add(Math.round(l.x * 100)); add(Math.round(l.z * 100));
      add(Math.round(l.w * 100)); add(Math.round(l.d * 100));
      add(Math.round(l.rot * 10000)); add(+allowed);
      if (++count % 2048 === 0) checkpoint();
      return allowed;
    },
    finish() {
      if (count % 2048) checkpoint();
      if (plan) checkPlan(count === plan.count, '地块总量');
      else record.lots = { count, checks, data: data + (count % 6 ? alphabet[bits] : '') };
    },
  };
}
