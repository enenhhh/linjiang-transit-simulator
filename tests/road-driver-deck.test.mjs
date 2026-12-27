// Driver identity and default coverage, independent of traffic geometry.
import assert from 'node:assert/strict';
import { DriverDeck } from '../src/road_driver.js';

const deck = new DriverDeck(473819);
const assigned = [];
for (let i=0;i<1000;i++) {
  const v={id:'ai'+(i+1),type:i%2===0?'bus':'car',kind:i%2===0?'bus':'sedan'};
  deck.take(v);
  const {pace,lane,horn}=v.driverStyle;
  assert([pace,lane,horn].every(x=>Number.isInteger(x)&&x>=1&&x<=10));
  assert(Object.isFrozen(v.driverStyle));
  assigned.push(v);
}
const key=v=>Object.values(v.driverStyle).join('/');
assert.equal(new Set(assigned.map(key)).size,1000);
const [first,second]=assigned;
const lost=key(second);
deck.release(second);
deck.release(second);
const replacement={id:'ai2001',type:'bus'};
deck.take(replacement);
assert.equal(key(replacement),lost,'the only free auto combination must be assigned');
const presetDeck=new DriverDeck(473819);
const extreme={id:'ai3501',type:'bus'};
presetDeck.take(extreme,'extreme',{lane:3,horn:1});
assert(extreme.driverStyle.pace>=7);
assert.equal(extreme.driverStyle.lane,3);
assert.equal(extreme.driverStyle.horn,1);
const custom={id:'ai3502',type:'car'};
presetDeck.take(custom,'slow',{pace:10,lane:10,horn:10});
assert.deepEqual(custom.driverStyle,{pace:10,lane:10,horn:10});
assert.notEqual(key(first),key(second));
console.log('PASS 1000 valid stable road styles without duplicates, full/partial explicit choice and recycling.');
