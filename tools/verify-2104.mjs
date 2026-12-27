// 仅校验构建结果。没有写文件或从已有 HTML 补齐构建内容的操作。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const expected = '5db33e7d6a2a514c738264bb00475e321d841103ed952fac363cb4adf72215a4';
const path = fileURLToPath(new URL('../dist_single/index.html', import.meta.url));
const data = readFileSync(path);
const digest = createHash('sha256').update(data).digest('hex');
console.log('HTML', data.length, 'bytes');
console.log('SHA-256', digest);
if (digest !== expected || data.length !== 5772525) {
  console.error('与 2026122104 发布版不同。若未主动改动源码，请核对依赖锁、换行符和构建环境。');
  process.exitCode = 1;
} else {
  console.log('与 2026122104 发布版的记录一致。');
}
if (process.argv[2]) {
  const reference = readFileSync(process.argv[2]);
  if (data.equals(reference)) {
    console.log('与指定的 HTML 逐字节相同。');
  } else {
    console.error('与指定的 HTML 存在差异。');
    process.exitCode = 1;
  }
}
