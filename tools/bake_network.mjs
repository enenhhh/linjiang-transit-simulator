// 烘焙固定种子的路网：把 buildNetwork 的结果写进 src/baked/network.js，游戏启动时直接解码（省掉约 40 s 的现场生成）。
// 用法：
//   node tools/bake_network.mjs            重新生成并写入
//   node tools/bake_network.mjs --if-stale 生成路网用到的源码没变就跳过（npm run build 之前自动执行）
//   node tools/bake_network.mjs --check    重新生成并和现有文件比对，不写入（数据不一致时退出码 1）
// 修复轮 1（B10）：原压缩包缺这个文件，npm run build / npm test 直接失败，这里按 src/baked_net.js 的编码格式重写。
// 注意：city_netfix.js 的路网修正在解码之后运行，不进烘焙数据，所以改它不需要重新烘焙。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src'), OUT = join(SRC, 'baked', 'network.js');
const SEED = 20261029;
// 生成路网时会读到的源码（改了其中任何一个都要重新烘焙）
const INPUTS = ['city_gen.js', 'city_plan.js', 'city_water.js', 'city_geo.js', 'city_heap.js', 'baked_net.js'];
const hashOf = () => { const h = createHash('sha1'); h.update(String(SEED)); for (const f of INPUTS) { const p = join(SRC, f); if (existsSync(p)) h.update(f).update(readFileSync(p)); } return h.digest('hex').slice(0, 16); };
const mulberry32 = (a) => () => { let t = (a += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const args = new Set(process.argv.slice(2));
const hash = hashOf();
const cur = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
const curHash = (cur.match(/hash: '([0-9a-f]+)'/) || [])[1] || null, curSeed = +((cur.match(/seed: (\d+)/) || [])[1] || 0);
// 旧文件里的 hash 是原作者的工具算的（算法不明）。只要记录文件里登记的输入指纹没变，就认为不需要重烘。
const STAMP = join(SRC, 'baked', 'network.inputs.txt');
const stamp = existsSync(STAMP) ? readFileSync(STAMP, 'utf8').trim() : null;
if (args.has('--if-stale')) {
  if (cur && curSeed === SEED && (curHash === hash || stamp === hash)) { console.log('[bake] 路网烘焙数据是最新的，跳过'); process.exit(0); }
  if (cur && curSeed === SEED && stamp == null) { writeFileSync(STAMP, hash + '\n'); console.log('[bake] 首次运行：登记当前源码指纹，沿用现有烘焙数据（要强制重烘请运行 npm run bake）'); process.exit(0); }
  console.log('[bake] 生成路网的源码有变化，重新烘焙…');
}
const t0 = Date.now();
const { buildWater, buildRaster, buildNetwork } = await import(join(SRC, 'city_gen.js'));
const { encodeNetwork } = await import(join(SRC, 'baked_net.js'));
const water = buildWater(), raster = buildRaster(water);
const net = buildNetwork(mulberry32(SEED ^ 0x5bd1e995), water, raster);
const data = JSON.stringify(encodeNetwork(net));
console.log(`[bake] ${net.nodes.length} 个节点，${net.edges.length} 条路段，${(data.length / 1024).toFixed(0)} KB，用时 ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (args.has('--check')) {
  const m = cur.match(/data: ("(?:[^"\\]|\\.)*")/);
  const old = m ? JSON.parse(m[1]) : null;
  const same = old === data;
  console.log(same ? '[bake] 与现有烘焙数据完全一致' : `[bake] 与现有烘焙数据不一致（现有 ${old ? old.length : 0} 字符，新生成 ${data.length} 字符）`);
  process.exit(same ? 0 : 1);
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `// 自动生成：node tools/bake_network.mjs —— 不要手改\nexport const BAKED_NET = { seed: ${SEED}, hash: '${hash}', data: ${JSON.stringify(data)} };\n`);
writeFileSync(STAMP, hash + '\n');
console.log('[bake] 已写入 src/baked/network.js');
