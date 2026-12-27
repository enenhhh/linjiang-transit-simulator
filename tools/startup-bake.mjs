// 每次网页构建都从当前工程计算一次固定种子的选址，内联进游戏，不写入源码或用户缓存。
// 在独立 Node 进程中生成，即使同一 Vite 进程重建也不会沿用旧地图的模块实例。
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

export function startupBake() {
  let root;
  return {
    name: 'linjiang-startup-bake',
    apply: 'build',
    configResolved(config) { root = config.root; },
    load(id) {
      if (resolve(id) !== resolve(root, 'src/startup_plan.js') || process.env.BUSSIM_NO_BAKE) return;
      const plan = execFileSync(process.execPath, [resolve(root, 'tools/record-startup.mjs')], {
        cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
      });
      JSON.parse(plan);
      console.log('网页冷启动 · 同版选址数据 ' + (Buffer.byteLength(plan) / 1024).toFixed(1) + ' KiB');
      return 'export const STARTUP_PLAN = JSON.parse(' + JSON.stringify(plan) + ');';
    },
  };
}
