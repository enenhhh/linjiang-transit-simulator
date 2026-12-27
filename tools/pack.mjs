// 打包发布（修复轮 2 · S35）：npm run pack
// 产出 release/bussim_src.zip（源码 + 文档，不含 node_modules / .git / 构建产物）和 release/bussim_single.html（单文件试玩版）。
// 以前是手工压缩整个目录：.gitignore 忽略了 dist/ 和 dist_single/，压缩包里却带着，dist/assets 里还混着两代构建产物。
// 这里自己写 zip（只用 node 自带的 zlib），不依赖系统的 zip 命令，Windows 上也能跑。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GAME_VERSION } from './release.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'release');
const TOP = 'bussim';                                   // 压缩包里的顶层目录名
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'dist_single', 'release']);
const SKIP_REL = new Set(['tests/artifacts']);
const SKIP_FILE = (name) => name === '.DS_Store' || name === 'Thumbs.db' || name.endsWith('.zip') || name === '.git';

const args = process.argv.slice(2);
const noBuild = args.includes('--no-build');

function* walk(dir, rel = '') {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? rel + '/' + ent.name : ent.name;
    if (ent.isDirectory()) { if (SKIP_DIR.has(ent.name) || SKIP_REL.has(r)) continue; yield* walk(path.join(dir, ent.name), r); }
    else if (ent.isFile() && !SKIP_FILE(ent.name)) yield r;
  }
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const dosTime = (d) => ({ time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() });

function writeZip(file, entries) {
  const parts = [], central = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'), raw = e.data, crc = crc32(raw);
    const stored = /\.(png|jpe?g|webp|woff2?|mp3|ogg|zip)$/i.test(e.name);   // 已经压缩过的格式不再压
    const data = stored ? raw : zlib.deflateRawSync(raw, { level: 9 });
    const { time, date } = dosTime(e.mtime);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(stored ? 0 : 8, 8);
    head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(name.length, 26); head.writeUInt16LE(0, 28);
    parts.push(head, name, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(0x031e, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(stored ? 0 : 8, 10);
    cen.writeUInt16LE(time, 12); cen.writeUInt16LE(date, 14); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE((0o100644 << 16) >>> 0, 38); cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += 30 + name.length + data.length;
  }
  const cenBuf = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cenBuf.length, 12); end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...parts, cenBuf, end]));
}

if (!noBuild) {
  console.log('构建单文件版…');
  execSync('npx vite build -c vite.config.single.js', { cwd: ROOT, stdio: 'inherit' });
}
const single = path.join(ROOT, 'dist_single', 'index.html');
const html = fs.existsSync(single) ? fs.readFileSync(single, 'utf8') : null;
if (html !== null && !html.includes(`<meta name="application-version" content="${GAME_VERSION}"`)) {
  throw new Error('单文件与当前版本不一致，请执行 npm run pack 重新构建。');
}
fs.mkdirSync(OUT, { recursive: true });
console.log('临江公交 · 版本 ' + GAME_VERSION);
const entries = [];
let bytes = 0;
for (const rel of walk(ROOT)) {
  const abs = path.join(ROOT, rel), st = fs.statSync(abs), data = fs.readFileSync(abs);
  entries.push({ name: TOP + '/' + rel, data, mtime: st.mtime }); bytes += data.length;
}
const zip = path.join(OUT, `bussim_${GAME_VERSION}_src.zip`);
writeZip(zip, entries);
fs.copyFileSync(zip, path.join(OUT, 'bussim_src.zip')); // 兼容从固定路径读取最新包的工具
console.log(`源码包：${path.relative(ROOT, zip)}  ${entries.length} 个文件，原始 ${(bytes / 1048576).toFixed(1)} MB → ${(fs.statSync(zip).size / 1048576).toFixed(1)} MB`);
if (html !== null) {
  const dst = path.join(OUT, `bussim_${GAME_VERSION}_single.html`); fs.copyFileSync(single, dst);
  fs.copyFileSync(dst, path.join(OUT, 'bussim_single.html'));
  const ext = [...html.matchAll(/(?:src|href)=["'](https?:\/\/[^"']+)["']/g)].map(m => m[1]);
  console.log(`单文件版：${path.relative(ROOT, dst)}  ${(fs.statSync(dst).size / 1048576).toFixed(2)} MB，外链 ${ext.length} 个${ext.length ? '：' + ext.slice(0, 3).join(' ') : ''}`);
} else console.log('没有 dist_single/index.html（--no-build 且之前没构建过），跳过单文件版');
