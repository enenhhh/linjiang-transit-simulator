import assert from 'node:assert/strict';import {Matrix4,Color,Euler} from 'three';
import {CabinRows} from '../src/metro/cabin_rows.js';import {cabinPose} from '../src/metro/exchange.js';
import {METRO_SEATS} from '../src/metro/train.js';
const tmp=new Matrix4(),r=new Matrix4(),color=new Color(),w=new Matrix4(),e=new Euler();
const mesh=N=>({instanceMatrix:{count:N,array:new Float32Array(16*N)},instanceColor:{array:new Float32Array(3*N)}});
let counts=0,frames=0,mem=0;
for(const ci of [0,1,2,3,4,5])for(const seated of [true,false]){
 const N=seated?METRO_SEATS[ci]:64;
 const car={rot:ci===5,seats:Array.from({length:METRO_SEATS[ci]},(_,j)=>({x:j%2?-.98:.98,z:Math.sin(j*1.12)*9,h:j%2?Math.PI/2:-Math.PI/2}))};
 const a=mesh(100),b=mesh(100),c=new CabinRows(car,ci,seated);
 for(let f=0;f<132;f++){
   const id=f<66?103:227,n=(f*11)%(N+1),slot=(f%21===0?85:(f*3)%35),k=f<28?0:Math.floor(f/3),expected=Math.min(n,100-slot);
   w.makeRotationFromEuler(e.set(k*.0041,k*.193,k*.045,'YXZ')).setPosition(11900+k*.0041,-32-k*.061,-11700+k*.25);
   for(const key of ['instanceMatrix','instanceColor']){a[key].array.fill(-12345.678);b[key].array.fill(-12345.678);}
   const next=c.write(a,slot,n,w,id);assert.equal(next,slot+expected);
   for(let i=0;i<expected;i++){
     const p=cabinPose(car,ci,i,seated),s=id*97+ci*13+(i+(seated?0:64))*53;
     tmp.makeRotationY(p.h).setPosition(p.x,1.1,p.z);tmp.elements[5]=1;
     r.multiplyMatrices(w,tmp).toArray(b.instanceMatrix.array,(slot+i)*16);
     color.setHSL((s%157)/157,.42,.33+(s%29)*.01).toArray(b.instanceColor.array,(slot+i)*3);counts++;
   }
   for(const key of ['instanceMatrix','instanceColor'])assert.equal(Buffer.compare(Buffer.from(a[key].array.buffer),Buffer.from(b[key].array.buffer)),0);
   frames++;
 }
 mem+=c.locals.byteLength+c.worlds.byteLength+c.colors.byteLength;
}
console.log(JSON.stringify({frames,exactTransformsAndColors:counts,cacheBytesForSixFullyVisitedCars:mem,covers:'growing/shrinking loads, offset/overflow, rebind, motion, stopped & gently tilted full 4x4 transformed cars'}));
