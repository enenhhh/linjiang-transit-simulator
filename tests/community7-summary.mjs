// node tests/community7-summary.mjs community-3003.jsonl community-3004.jsonl
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [old,next]=process.argv.slice(2).map(path=>fs.readFileSync(path,'utf8').trim().split('\n').map(row=>JSON.parse(row)));
const sum=(g,key)=>g.reduce((s,x)=>s+x[key],0);
const pct=(g,key)=>g.map(x=>x[key]).sort((a,b)=>a-b)[Math.ceil(.95*g.length)-1];
assert.equal(old.length,next.length);
for(const [i,x] of next.entries()){
  for(const k of ['name','back','vel','d','slot','n','spacing','speed','drift','stop','hold','turn','release','cross','slots','follow','until'])
    assert.deepEqual(x[k],old[i][k],x.name+' '+k);
  assert.equal(x.contacts,0,x.name);
  assert.equal(x.identified,Math.round(x.watch/.05),x.name);
  if(x.name==='unavailable'){
    assert.equal(x.start,null);
    assert.equal(x.gateStart,null);
  }else assert.ok(x.exit,x.name);
  if(x.follow)assert.ok(x.firstPass,x.name);
  if(x.stop)assert.ok(x.arrived,x.name);
}
const row=name=>next.find(x=>x.name===name);
assert.ok(row('blocked').exit<25 && row('blocked').gateEnd<row('blocked').exit);
assert.equal(row('noRiders').watch,0);
assert.equal(row('queue').gateStart,null);
assert.equal(row('alreadyClose').gateStart,null);
assert.ok(row('alreadyClose').start>row('alreadyClose').cross);
assert.ok(row('midturn').firstPass>row('midturn').gateEnd);
for(const [version,g] of [[3003,old],[3004,next]]){
  const grid=g.filter(x=>x.name.startsWith('grid'));
  console.log({version,count:g.length,exits:g.filter(x=>x.exit).length,contacts:sum(g,'contacts'),brakes:sum(g,'brakes'),
    casesWaiting:g.filter(x=>!x.exit).map(x=>x.name),minGap:Math.min(...g.map(x=>x.minGap??Infinity)),
    gridN:grid.length,meanTime:sum(grid,'exit')/grid.length,meanWait:sum(grid,'wait')/grid.length,p95Wait:pct(grid,'wait')});
}
