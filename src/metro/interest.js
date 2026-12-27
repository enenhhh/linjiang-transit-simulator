// Static 2-D broad phase for sampled metro segments. A grid query covers
// the ENTIRE camera cell + search radius, so a cache hit remains conservative
// after camera motion, and handles exactly-on-edge samples. Narrow phase is
// still the original nearest sampled point/distance, in construction order.
export class MetroInterest {
  constructor(segments, size=384) {
    this.size=size; this.cells=new Map(); this.order=new Map();
    this.last=null; this.scratch=[]; this.extras=[];
    segments.forEach((seg,order)=>{
      this.order.set(seg,order);
      const added=new Set();
      for(const p of seg.pts){
        const k=Math.floor(p[0]/size)+':'+Math.floor(p[2]/size);
        if(added.has(k))continue; added.add(k);
        const a=this.cells.get(k);
        if(a)a.push(seg); else this.cells.set(k,[seg]);
      }
    });
  }
  ordered(x,z,r,loaded){
    const s=this.size, ix=Math.floor(x/s),iz=Math.floor(z/s);
    let c=this.last;
    if(!c||c.ix!==ix||c.iz!==iz||c.r!==r){
      const reach=Math.ceil(r/s), hit=new Set();
      for(let u=ix-reach;u<=ix+reach;u++)for(let v=iz-reach;v<=iz+reach;v++){
        const a=this.cells.get(u+':'+v); if(a)for(const seg of a)hit.add(seg);
      }
      const items=[...hit].sort((a,b)=>this.order.get(a)-this.order.get(b));
      c=this.last={ix,iz,r,hit,items};
    }
    const extra=this.extras;extra.length=0;
    // A teleport or change of camera must retire old segments via the
    // original release code even if they fall outside the new candidate set.
    for(const rec of loaded.values())if(!c.hit.has(rec.I))extra.push(rec.I);
    if(!extra.length)return c.items;
    const a=this.scratch;a.length=0;for(const seg of c.items)a.push(seg);
    for(const seg of extra)a.push(seg);return a.sort((a,b)=>this.order.get(a)-this.order.get(b));
  }
}
