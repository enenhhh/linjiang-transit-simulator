import assert from 'node:assert/strict';
import { busAnnouncement, busTripDisplay, busTurnDisplay } from '../src/transit_copy.js';

const route = busTripDisplay({ lineName: '1路', origin: '西城站', destination: '东城站' });
assert.deepEqual(route, { lineName: '1路', origin: '西城站', destination: '东城站', loop: false });
assert.deepEqual(busTripDisplay({ lineName: '游1', origin: '古城站', destination: '古塔公园站', loop: true }), {
  lineName: '游1', origin: '古城站', destination: '环线', loop: true,
});

assert.match(busAnnouncement('approach', { stopName: '会展中心站', lineName: '1路' }), /^1路，前方到站，会展中心站/);
assert.match(busAnnouncement('approach', { stopName: '东城总站', lineName: '1路', terminal: true }), /^1路，前方终点站，东城总站/);
assert.match(busAnnouncement('welcome', { lineName: '游1', origin: '古城站', line: { name: '游1', type: 'tourist', loop: true } }), /本线路为环线/);
assert.match(busAnnouncement('arrive', { stop: { name: '会展中心站' }, transfers: ['2号线', '3号线'] }), /本站可换乘2号线、3号线/);
assert.match(busAnnouncement('arrive', { stop: { name: '会展中心站' } }), /展会期间/);
const loopExterior = busAnnouncement('exterior', { lineName: '游1', destination: '不应显示的终点', line: { loop: true } });
assert.match(loopExterior, /游1路，环线。/);  // 单向环线车外只播简短方向，车内仍说“本线路为环线”。
assert.doesNotMatch(loopExterior, /不应显示的终点/);
assert.match(busAnnouncement('exterior', { lineName: '1路', destination: '东城站' }), /开往东城站方向/);
assert.equal(busTurnDisplay('21路', 'right'), '▷ 21 右转向');

console.log('transit copy: route/loop, announcements, transfers, landmarks and turn displays OK');
