// Presentation-only: the kth waiting passenger for one platform always uses
// the same six draws from a LOCAL PRNG, colour, yaw and personal spacing.
// Generate each prefix once, keep the old logical waiting/boarding count.
import {Color,Euler,Matrix4,Quaternion,Vector3} from 'three';
const e=new Euler(0,0,0,'YXZ'),q=new Quaternion(),v=new Vector3(),m=new Matrix4(),one=new Vector3(1,1,1),col=new Color();
export class PlatformRows{
  constructor(seed,doors){
    this.seed=seed;this.doors=doors;this.used=new Int32Array(doors.length);this.count=0;this.cap=0;
  }
  draw(){return(this.seed=(this.seed*16807)%2147483647)/2147483647;}
  ensure(n){
    if(n<=this.count)return;
    if(n>this.cap){
      this.cap=Math.min(144,Math.max(8,n,this.cap*2));
      for(const [name,N,Type] of [['mat',16,Float32Array],['rgb',3,Float32Array],['lat',1,Float64Array],['back',1,Float64Array]]){
        const a=new Type(this.cap*N);if(this[name])a.set(this[name]);this[name]=a;
      }
    }
    const dn=this.doors.length;
    for(let i=this.count;i<n;i++){
      const di=(i*5)%dn,y=this.doors[di],row=this.used[di]++,side=row%2?1:-1,b=Math.floor(row/2);
      const lat=this.lat[i]=side*(.55+this.draw()*.25),back=this.back[i]=.78+b*.58+this.draw()*.08;
      const x=y.x+y.nx*back+y.tx*lat,z=y.z+y.nz*back+y.tz*lat;
      const h=Math.atan2(-y.nx,-y.nz)+(this.draw()-.5)*.45;
      e.set(0,h,0,'YXZ');q.setFromEuler(e);v.set(x,y.y,z);
      m.compose(v,q,one).toArray(this.mat,i*16);
      col.setHSL(this.draw(),.35+this.draw()*.3,.32+this.draw()*.32).toArray(this.rgb,i*3);
    }
    this.count=n;
  }
  write(matrices,colors,slot,n,c){
    if(!n)return;
    this.ensure(n);
    matrices.set(this.mat.subarray(0,n*16),slot*16);colors.set(this.rgb.subarray(0,n*3),slot*3);
    if(!c)return;
    // Preserve original expression order, even at map edges (~12km), when
    // the boarding group edges forward. All other transform entries are fixed.
    const dn=this.doors.length;
    for(let i=0;i<n;i++){
      const y=this.doors[(i*5)%dn],b=this.back[i]-c*.21,lat=this.lat[i],j=(i+slot)*16;
      matrices[j+12]=y.x+y.nx*b+y.tx*lat;
      matrices[j+14]=y.z+y.nz*b+y.tz*lat;
    }
  }
}
