// Broad phase for immutable surface/map geometry, with the source iteration
// order preserved. The caller still applies its original exact rectangle/tie
// tests. Very long items avoid filling the grid; world-wide queries scan once.
const key=(x,z)=>x+':'+z;
export class StaticViewIndex {
  constructor(items, boxOf, cell=480) {
    this.items=items;this.cell=cell;this.bins=new Map();this.long=[];
    this.boxes=items.map(boxOf);this.stamps=new Uint32Array(items.length);this.epoch=0;
    for(let i=0;i<items.length;i++){
      const [a,b,c,d]=this.boxes[i],x0=Math.floor(a/cell),z0=Math.floor(b/cell),x1=Math.floor(c/cell),z1=Math.floor(d/cell);
      // A motorway or long bridge spanning much of the city may have a huge
      // bounding rectangle; keep its exact broad phase separately.
      if(!Number.isFinite(x0+z0+x1+z1)||(x1-x0+1)*(z1-z0+1)>64){
        this.long.push(i);continue;
      }
      for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
        const k=key(x,z);let list=this.bins.get(k);
        if(!list)this.bins.set(k,list=[]);list.push(i);
      }
    }
  }
  worthRect(a,b,c,d){
    const s=this.cell,n=(Math.floor(c/s)-Math.floor(a/s)+1)*(Math.floor(d/s)-Math.floor(b/s)+1);
    return Number.isFinite(n)&&n<this.bins.size*.7;
  }
  rect(a,b,c,d){
    const cell=this.cell,x0=Math.floor(a/cell),z0=Math.floor(b/cell),x1=Math.floor(c/cell),z1=Math.floor(d/cell);
    const intersects=([x,z,u,v])=>!(u<a||x>c||v<b||z>d);
    // No grid benefit if most occupied cells are in scope (e.g. big map).
    if(!Number.isFinite(x0+z0+x1+z1)||(x1-x0+1)*(z1-z0+1)>=this.bins.size)
      return this.items.filter((_,i)=>intersects(this.boxes[i]));
    if(this.epoch===0xffffffff){this.stamps.fill(0);this.epoch=0;}
    const epoch=++this.epoch,ids=[];
    const add=i=>{if(this.stamps[i]===epoch)return;this.stamps[i]=epoch;if(intersects(this.boxes[i]))ids.push(i);};
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
      const bin=this.bins.get(key(x,z));if(bin)for(const i of bin)add(i);
    }
    for(const i of this.long)add(i);
    ids.sort((i,j)=>i-j);
    return ids.map(i=>this.items[i]);
  }
}
