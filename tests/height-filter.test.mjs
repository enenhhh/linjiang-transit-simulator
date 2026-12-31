// Equal-base fast path must preserve exact vertical interval comparisons.
import assert from 'node:assert/strict';
import {heightOverlap,bodyHeight} from '../src/road_vehicle.js';
const full=(a,b,pad)=>{
 const top=o=>bodyHeight(o)+Math.abs(Math.sin(o.pitch||0))*(o.len||o.length||0)/2;
 return a.y<b.y+top(b)+pad && b.y<a.y+top(a)+pad;
};
let n=0;
for(const y of [-8,0,1,6,35])for(const dz of [-10,-1.65,-.01,0,.01,1.65,10])
for(const pad of [-.3,0,.15,2])for(const pitch of [-.5,0,.22])
for(const kind of ['bus','car','building','ped','bike'])for(const height of [undefined,0,.8,3.1])
for(const len of [.45,1.8,4.65,7.2,12,18]){
 const a={y,kind,pitch,len,height},b={y:y+dz,kind:'car',len:5,pitch:-pitch};
 assert.equal(heightOverlap(a,b,pad),full(a,b,pad));n++;
}
console.log('PASS equal and distinct elevations',n);
