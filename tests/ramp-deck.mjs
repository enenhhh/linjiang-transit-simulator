// Sample the game's actual generated road triangles, independently of nearestLane.
import {trafficCity} from './traffic-fixture.mjs';
import {buildRoadGeometry} from '../src/city_roads.js';
import {readFileSync} from 'node:fs';
const c=trafficCity(), E=c.edges;
function triangles(geo) {
  const v=geo.attributes.position.array, a=[];
  for(let i=0;i<v.length;i+=9) {
    const [x,y,z,b,j,k,m,n,o]=v.subarray(i,i+9);
    const dx=b-x,dz=k-z,rx=m-x,rz=o-z,det=dx*rz-rx*dz;
    if(Math.abs(det)<1e-8)continue;
    a.push({x,y,z,dx,dz,rx,rz,det,by:j-y,cy:n-y});
  }
  return (x,y,z) => {
    let dy=Infinity;
    for(const t of a){
      const X=x-t.x,Z=z-t.z;
      const u=(X*t.rz-Z*t.rx)/t.det,w=(Z*t.dx-X*t.dz)/t.det;
      if(u>=-1e-5&&w>=-1e-5&&u+w<=1.00001)dy=Math.min(dy,Math.abs(y-(t.y+u*t.by+w*t.cy)));
    }
    return dy;
  };
}
for(const [node,from,d,l,to,f,r] of [[14620,16445,-1,2,17196,1,0],[14570,18737,1,0,16374,1,3],[4554,2366,-1,0,17313,1,0]]) {
 const N=c.nodes[node],roads=N.edges.map(id=>E[id]);
 const mesh=buildRoadGeometry(c,roads,[N],[],[]);
 const road=triangles(mesh.road),old=triangles(mesh.roadOld),rail=triangles(mesh.rail),walk=triangles(mesh.walk);
 const pts=c.turnCurve(node,from,d,l,to,f,r);
 let grade=0,length=0;
 for(let i=1;i<pts.length;i++){
   const a=pts[i-1],b=pts[i],s=Math.hypot(b.x-a.x,b.z-a.z);
   grade=Math.max(grade,Math.abs(b.y-a.y)/s);length+=s;
 }
 function sweep(path,len,wid) {
   let off=0,offBody=0,maxY=0,railHit=0,walkHit=0,worst;
   for(const p of path) {
     let out=false,r=false,w=false;
     for(let i=-6;i<=6;i++)for(let j=-1;j<=1;j++){
       const s=i*len/12,t=j*wid/2,x=p.x+Math.sin(p.h)*s-Math.cos(p.h)*t,z=p.z+Math.cos(p.h)*s+Math.sin(p.h)*t;
       const dy=Math.min(road(x,p.y,z),old(x,p.y,z));
       if(i===0&&j===0){if(dy>maxY)worst=p;maxY=Math.max(maxY,dy);if(dy>1)off++;}
       if(dy>1)out=true;
       if(rail(x,p.y,z)<1.5)r=true;
       if(walk(x,p.y,z)<.5)w=true;
     }
     offBody+=+out;railHit+=+r;walkHit+=+w;
   }
   return {len,wid,poses:path.length,off,offBody,railHit,walkHit,maxY:Number.isFinite(maxY)?maxY:'no deck',worst};
 }
 const data={node,grade,length,edgeGrades:[from,to].map(id=>((E[id].y1??c.nodes[E[id].b].y)-(E[id].y0??c.nodes[E[id].a].y))/E[id].length),sweeps:[[4.7,1.82],[7.2,2.3],[12,2.55]].map(a=>sweep(pts,...a))};
 if(node===4554 && process.argv[2])data.bus=sweep(JSON.parse(readFileSync(process.argv[2])).raw.filter(a=>a.node===node),12,2.55);
 console.log(JSON.stringify(data));
}
