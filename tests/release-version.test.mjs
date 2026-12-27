import assert from 'node:assert/strict';
import pkg from '../package.json' with { type: 'json' };
import lock from '../package-lock.json' with { type: 'json' };
import { formatRelease, GAME_VERSION } from '../tools/release.mjs';

assert.equal(formatRelease('2026.1213.10'), '2026121310');
assert.equal(formatRelease('2027.101.1'), '2027010101');
assert.equal(formatRelease('2028.229.99'), '2028022999');
for (const invalid of ['2026.229.1', '2026.1313.1', '2026.1213.0', '2026.1213.100', '2026.101.01'])
  assert.throws(() => formatRelease(invalid), /版本号/);
assert.equal(lock.version, pkg.version);
assert.equal(lock.packages[''].version, pkg.version);
assert.match(GAME_VERSION, /^\d{10}$/);
console.log('临江公交发行版本：' + GAME_VERSION);
