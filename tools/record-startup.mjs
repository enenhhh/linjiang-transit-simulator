// 由 startup-bake.mjs 在 Node 子进程中执行；stdout 只含给 Vite 的 JSON。
import { buildCitySteps } from '../src/city.js';
const record = {};
for (const _ of buildCitySteps(undefined, false, { record })) { /* 走完十个阶段 */ }
if (!record.routes || !record.depots?.length || !record.metro || !record.lots?.count) throw Error('城市选址数据不完整');
process.stdout.write(JSON.stringify(record));
