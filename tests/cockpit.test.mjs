import assert from 'node:assert/strict'
import {arrange,readCockpit} from '../src/cockpit.js'
import {mergeStored,settings} from '../src/settings.js'
const raw={left:true,wheel:{size:110,x:.035,y:-.035},pedals:{size:95}}
mergeStored({rev:11,cockpit:raw})
assert.deepEqual(readCockpit(settings.cockpit),readCockpit(raw))
assert.equal(readCockpit({left:1,drive:{size:1,x:NaN}}).drive.size,85)
let count=0
for(const [w,h] of [[480,270],[500,295],[568,320],[572,335],[640,360],[776,365],[844,390],[960,430],[1024,768],[1366,768]])
 for(const left of [true,false])for(const key of Object.keys(readCockpit()).slice(1))for(const size of [85,100,105,120]){
 const p=arrange(w,h,{left,[key]:{size,x:.05,y:-.05}})
 if(size===100)assert(p,[w,h,left,key].join('/'))
 if(!p)continue
 const a=Object.values(p.rects)
 assert.equal(a.length,6)
 for(const [i,r] of a.entries()){
 assert(r.x>=0&&r.y>=0&&r.x+r.w<=w&&r.y+r.h<=h)
 for(const s of a.slice(i+1))assert(s.x>=r.x+r.w+3||r.x>=s.x+s.w+3||s.y>=r.y+r.h+3||r.y>=s.y+s.h+3)
 }
 count++
}
console.log('PASS',count,'valid placements / 480 requests, storage, bounds, separation')
