// Exact bucket-order and boundary regression for the 2026122601 sparse hash.
// Public behavior: query returns entire touched cell, not just a radius circle.
import assert from 'node:assert/strict';
import { SpatialHash } from '../src/traffic.js';
let rng = 0x2601;
const rnd = () => ((rng = (Math.imul(rng,1664525)+1013904223)>>>0)/2**32);
for(const cell of [10,25,80]) {
  const hash=new SpatialHash(cell), out=[];
  let objects=[], n=0;
  function add(x,z,kind) {
    const actor={id:++n,x,z,kind:kind??['ped','car','bus','bike','player','ped'][n%6]};
    objects.push(actor); hash.add(actor);
  }
  function check(x,z,r) {
    const x0=Math.floor((x-r)/cell),x1=Math.floor((x+r)/cell);
    const z0=Math.floor((z-r)/cell),z1=Math.floor((z+r)/cell);
    const want=objects.filter(o=>{
      const u=Math.floor(o.x/cell),v=Math.floor(o.z/cell);
      return u>=x0&&u<=x1&&v>=z0&&v<=z1;
    }).sort((a,b)=>(Math.floor(a.x/cell)-Math.floor(b.x/cell))||
                   (Math.floor(a.z/cell)-Math.floor(b.z/cell))||a.id-b.id);
    assert.equal(hash.query(x,z,r,out),out,'honor caller-provided array identity');
    assert.deepEqual(out,want,'same full cells, x/z and insertion order');
    assert.equal(hash.query(x,z,r,out,true),out);
    assert.deepEqual(out,want.filter(v=>v.kind!=='ped'),'same exact non-ped subset (player/bike retained)');
  }
  for(let round=0;round<4;round++) {
    const cx=(round-1.5)*1122.7,cz=(round%2?1:-1)*11783.3;
    hash.clear(cx,cz);objects=[];
    const i=Math.floor(cx/cell)-32,j=Math.floor(cz/cell)-32;
    // Cover sign-bit and 32-bit word edges, outer grid, negative coordinates.
    for (const u of [-2,-1,0,1,2,30,31,32,33,62,63,64,65]) {
      for (const v of [-2,-1,0,1,2,30,31,32,33,62,63,64,65]) {
        add((i+u+.2)*cell,(j+v+.7)*cell);
        add((i+u+.6)*cell,(j+v+.1)*cell);
      }
    }
    for(let t=0;t<500;t++)add(cx+(rnd()-.5)*cell*95,cz+(rnd()-.5)*cell*95);
    for(let t=0;t<350;t++)check(cx+(rnd()-.5)*cell*80,cz+(rnd()-.5)*cell*80,rnd()*cell*14);
    for(let u=0;u<64;u+=7)for(let v=0;v<64;v++){
      check((i+u+.5)*cell,(j+v+.5)*cell,0);
      check((i+u+.5)*cell,(j+v+.5)*cell,cell*2.1);
    }
    // Add after querying: newly spawned cars must be visible immediately.
    add(cx,cz);add(cx,cz);check(cx,cz,cell*6);
    hash.clear(cx+cell*100,cz-cell*100);objects=[];
    check(cx,cz,0); check(cx,cz,cell*12);check(cx+cell*100,cz-cell*100,cell*10);
  }
  // Four cells across 31/32. The first vehicle arrives after a pedestrian and a
  // query; after recentering, the same grid slots start as pedestrian-only again.
  for(const b of [0,-100]) {
    const c=b*cell;
    hash.clear(c,c);objects=[];
    const scan=()=>check(c,c,1.75*cell);
    scan();
    for(const v of [1.5,-.5,.5,-1.5])add(c,c+v*cell,'ped');
    scan();
    for(const kind of ['player','ped','bike','car']) {
      add(c,c+.5*cell,kind);add(c,c-.5*cell,kind);
      scan();
    }
  }
}
console.log('PASS: full and vehicle-only 3 grid sizes × 4 origins, 19548+ direct ordered queries; wrap, fallback, insertion, clear, recenter.');
