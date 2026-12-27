// Conservative, presentation-only occlusion for objects entirely beneath the
// *actual uncut opaque ground* created by World._ground. No raycasts through
// guessed water/entrances, no character state, and no hidden shadows.
// Only a full 400/2^5 = 12.5 metre ground quad can certify any cell. Cut
// polygons/openings/water remain unknown. Unknown is always visible.
const STEP=12.5, floorY=-0.06, band=0.25;
export class SolidGround {
  constructor(x0,z0,x1,z1){
    this.x0=x0;this.z0=z0;
    this.nx=Math.ceil((x1-x0)/400)*32;this.nz=Math.ceil((z1-z0)/400)*32;
    this.words=Math.ceil(this.nx/32);this.bits=new Uint32Array(this.words*this.nz);
  }
  mark(x,z,s){
    const a=Math.round((x-this.x0)/STEP),b=Math.round((z-this.z0)/STEP),n=Math.round(s/STEP);
    if(n<=0||a<0||b<0||a+n>this.nx||b+n>this.nz)return;
    const first=a>>>5,last=(a+n-1)>>>5,lo=0xffffffff<<(a&31),hi=0xffffffff>>>(31-((a+n-1)&31)),bits=this.bits;
    for(let j=b;j<b+n;j++){
      const base=j*this.words;
      if(first===last)bits[base+first]|=lo&hi;
      else {bits[base+first]|=lo;bits.fill(0xffffffff,base+first+1,base+last);bits[base+last]|=hi;}
    }
  }
  covers(x0,z0,x1,z1){
    const a=Math.floor((x0-this.x0)/STEP),b=Math.floor((z0-this.z0)/STEP),c=Math.floor((x1-this.x0)/STEP),d=Math.floor((z1-this.z0)/STEP);
    if(!Number.isFinite(a+b+c+d)||a<0||b<0||c>=this.nx||d>=this.nz||c<a||d<b)return false;
    const first=a>>>5,last=c>>>5,lo=(0xffffffff<<(a&31))>>>0,hi=0xffffffff>>>(31-(c&31)),bits=this.bits;
    for(let j=b;j<=d;j++){
      const base=j*this.words;
      if(first===last){const m=(lo&hi)>>>0;if(((bits[base+first]&m)>>>0)!==m)return false;}
      else {
        if(((bits[base+first]&lo)>>>0)!==lo||((bits[base+last]&hi)>>>0)!==hi)return false;
        for(let i=first+1;i<last;i++)if(bits[base+i]!==0xffffffff)return false;
      }
    }
    return true;
  }
}

// Only main-canvas perspective views with an opaque, visible ground. Four
// conservative gates: all points below; every ray crosses the certified plane;
// crossing is beyond the near plane; enough projected depth to survive the
// ground polygon offset and even a 16-bit precision depth buffer.
export function groundHidesBox(cover,box,camera,viewport){
  const m=camera.matrixWorld.elements,v=camera.matrixWorldInverse.elements,p=camera.projectionMatrix.elements;
  const ex=m[12],ey=m[13],ez=m[14],height=ey-floorY,yGap=floorY-box.max.y;
  if(!camera.isPerspectiveCamera||camera.isArrayCamera||height<0.56||yGap<1||!(viewport.z>=160&&viewport.w>=100)||p[0]<=0||p[5]<=0)return false;
  const N=camera.near,F=camera.far;
  // Reject custom/oblique/reversed projections. The depth and screen-ray
  // inequalities below are for Three's ordinary finite perspective matrix,
  // including its supported horizontal/vertical lens offsets only.
  if(!(Number.isFinite(F)&&N>0&&F>N)||p[1]!==0||p[2]!==0||p[3]!==0||p[4]!==0||
     p[6]!==0||p[7]!==0||p[11]!==-1||p[12]!==0||p[13]!==0||p[15]!==0||
     Math.abs(p[10]+(F+N)/(F-N))>1e-12||Math.abs(p[14]+2*F*N/(F-N))>1e-12||
     m[3]!==0||m[7]!==0||m[11]!==0||m[15]!==1)return false;
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity,far=0;
  // Perspective projection of the bounding box onto a plane outside it is
  // bounded by its projected corners (positive denominators throughout).
  for(let i=0;i<8;i++){
    const x=i&1?box.max.x:box.min.x,y=i&2?box.max.y:box.min.y,z=i&4?box.max.z:box.min.z;
    const d=-(v[2]*x+v[6]*y+v[10]*z+v[14]),t=height/(ey-y);
    const hx=ex+(x-ex)*t,hz=ez+(z-ez)*t;
    far=Math.max(far,d);
    x0=Math.min(x0,hx);z0=Math.min(z0,hz);x1=Math.max(x1,hx);z1=Math.max(z1,hz);
  }
  // The box may straddle the camera's side plane. For any *visible*
  // fragment, the maximum downward screen ray (over the four NDC corners)
  // still gives a lower bound on the ground-plane camera-space distance.
  // No need to reject an entire long station merely because some of it
  // lies behind the camera. Only standard perspective projections qualify.
  const down=m[9]-m[1]*p[8]/p[0]-m[5]*p[9]/p[5]+Math.abs(m[1]/p[0])+Math.abs(m[5]/p[5]);
  if(!(down>0&&height/down>camera.near+0.15&&far>camera.near&&far<420&&far<camera.far))return false;
  const B=camera.near*camera.far/(camera.far-camera.near);
  // Window depth's plane slope per pixel plus an intentionally generous
  // fixed precision allowance (16 depth quanta even on DEPTH_BITS=16).
  const slope=2*B*Math.max(Math.abs(m[1]/p[0]/viewport.z),Math.abs(m[5]/p[5]/viewport.w))/height;
  if(!(B*yGap/(height*far)>slope*2+16/65535))return false;
  return cover.covers(x0-band,z0-band,x1+band,z1+band);
}
