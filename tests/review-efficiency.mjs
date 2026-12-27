// Run on a saved campaign or on fresh raw samples after a change to the AI.
// Check each selection independently. The random mode is not a sixth speed band.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=process.argv[2]||'docs/validation-2002';
const rows=k=>readFileSync(join(dir,k+'.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse);
const tiers=rows('new-tier'),base=rows('base-city'),now=rows('new-city');
assert.equal(tiers.length,672);
for(const habit of ['auto','veteran','smooth','regular','timely','direct','learner']){
 let prev=0;
 for(const mode of ['slow','gentle','normal','brisk','extreme','auto']){
  const t=tiers.filter(v=>v.mode===mode&&v.habit===habit);
  assert.equal(t.length,16);
  assert.equal(new Set(t.map(v=>v.i)).size,16);
  const avg=t.reduce((a,v)=>a+v.meters,0)/16;
  if(mode!=='auto')assert(avg>prev,habit+' '+mode+' 平均起步距离未递增');
  prev=avg;
 }
}
assert.equal(base.length,6);
const keys=arr=>arr.map(v=>[v.node,v.hour,v.weather,v.seed,v.seconds]);
assert.deepEqual(keys(base),keys(now));
function summary(arr,k){
 const total=field=>arr.reduce((a,r)=>a+r[k][field],0);
 return [36*total('distance')/total('ticks'),total('exits'),100*total('stopped')/total('ticks'),total('hard')];
}
console.log('全部个性的五档起步距离均值逐档递增。下表为各观测点汇总。');
const report=[];
for(const [k,who] of [['bus','公交'],['car','其他车辆']]){
 const a=summary(base,k),b=summary(now,k);
 for(const [i,name]of ['均速 km/h','驶离路口计数','停驶时间占比 %','急减速帧'].entries())
  report.push({车辆:who,项目:name,原版:+a[i].toFixed(3),当前:+b[i].toFixed(3),变化:+(b[i]-a[i]).toFixed(3)});
}
console.table(report);
