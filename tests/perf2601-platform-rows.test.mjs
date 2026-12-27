import {PlatformRows} from '../src/metro/platform_rows.js';
import {Color,Euler,Matrix4,Quaternion,Vector3} from 'three';
import assert from 'node:assert/strict';
const e=new Euler(),q=new Quaternion(),v=new Vector3(),m=new Matrix4(),one=new Vector3(1,1,1),co=new Color();
let checks=0,frames=0;
for(const dn of [1,12,24,25,48]){
  const doors=Array.from({length:dn},(_,i)=>{let a=i*.07, nx=Math.cos(a),nz=Math.sin(a);return{x:11854+i*.985,y:-15+i*.015,z:-11793+i*.435,nx,nz,tx:-nz,tz:nx};});
  const seed=26*131+10*19+7,rows=new PlatformRows(seed,doors);
  for(const [n,c,slot] of [[1,0,0],[9,.89,7],[2,0,12],[32,0,9],[51,.001,0],[144,0,73],[0,0,73],[4,.999,120],[114,.4,0]]){
    const out=new Float32Array(270*16).fill(-999),rgb=new Float32Array(270*3).fill(-999),M=out.slice(),C=rgb.slice();
    rows.write(out,rgb,slot,n,c);
    let rng=seed,ran=()=>((rng=(rng*16807)%2147483647)/2147483647);const used=new Int32Array(dn);
    for(let g=0;g<n;g++){
      const di=(g*5)%dn,y=doors[di],row=used[di]++,side=row%2?1:-1,b=Math.floor(row/2),lat=side*(.55+ran()*.25),back=.78+b*.58+ran()*.08-c*.21;
      const x=y.x+y.nx*back+y.tx*lat,z=y.z+y.nz*back+y.tz*lat,h=Math.atan2(-y.nx,-y.nz)+(ran()-.5)*.45;
      e.set(0,h,0,'YXZ');q.setFromEuler(e);v.set(x,y.y,z);m.compose(v,q,one).toArray(M,(g+slot)*16);co.setHSL(ran(),.35+ran()*.3,.32+ran()*.32).toArray(C,(g+slot)*3);checks++;
    }
    assert.deepEqual(out,M);assert.deepEqual(rgb,C);frames++;
  }
}
console.log(JSON.stringify({frames,renderedPassengerMatricesAndColors:checks,result:'exact including boarding motion, shrinking queues, growth, doors, slot offsets and untouched memory'}));
