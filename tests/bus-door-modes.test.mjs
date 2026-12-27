import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BUS_TYPES, createBusMesh, createBusShell, disposeObject3D } from '../src/vehicles.js';

const noop=()=>{}, pixels=(w,h)=>({data:new Uint8ClampedArray(w*h*4)}), gradient=()=>({addColorStop:noop});
const ctx=new Proxy({createImageData:pixels,getImageData:(x,y,w,h)=>pixels(w,h),createLinearGradient:gradient,createRadialGradient:gradient,
  measureText:t=>({width:t.length*8})},{get:(o,k)=>o[k]??noop});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const S='swing-in', P='plug-slide';
const options={e12:[S,P],b18:[S,P,P],h12:[S,P]};
let checked=0;
for (const [key,type] of Object.entries(BUS_TYPES)) {
  const mesh=createBusMesh(key), ud=mesh.userData;
  const shell=createBusShell(key);
  assert.equal(ud.doors.length,type.doors,key);
  assert.deepEqual(ud.doors.map(d=>d.mode),options[key]??Array(type.doors).fill(S),key);
  assert.deepEqual(ud.doorLocal.map(v=>v.toArray()),shell.userData.doorLocal.map(v=>v.toArray()),key);
  if (type.artic) ud.setArticulation(.23);
  for (const [i,d] of ud.doors.entries()) {
    assert.equal(d.leaves.length,key==='b8' && i===0 ? 1 : 2);
    const pos=l=>l.pivot.children[0].getWorldPosition(new Vector3());
    const local=l=>l.pivot.parent.worldToLocal(pos(l));
    const shut=d.leaves.map(local), anchors=d.leaves.map(l=>l.pivot.position.clone());
    if(d.mode===S) {
      let prev=0;
      for(let step=0;step<=50;step++){
        ud.setDoor(i,step/50);
        for(const [j,l] of d.leaves.entries()){
          const guide=(l.pivot.position.z-anchors[j].z)*l.s;
          assert(Math.abs(l.pivot.position.x-anchors[j].x)<1e-10);
          assert(Number.isFinite(guide) && guide>=prev-1e-9,key+' guide runs parallel to the sidewall');
          if(j===d.leaves.length-1)prev=guide;
          // Near-jamb end drives into the cabin. CAD envelope leaves clearance for the jamb poles.
          const leaf=l.pivot.children[0], corner=new Vector3(0,1.3,l.s*l.lw*.5);
          l.pivot.parent.worldToLocal(leaf.localToWorld(corner));
          const jamb=d.localZ+l.s*(l.lw*d.leaves.length/2);
          assert((corner.z-jamb)*l.s<.19,key+' leaf stays within the vestibule envelope');
        }
      }
      assert(prev>d.leaves[0].lw*.8,key);
    }
    ud.setDoor(i,.5);
    for (const [j,l] of d.leaves.entries()) {
      const p=local(l);
      if (d.mode===S) {
        assert((l.pivot.position.z-anchors[j].z)*l.s>l.lw*.2);
        assert(p.x>shut[j].x+l.lw*.28 && l.pivot.rotation.y*l.s>0.7,key);
        assert((p.z-shut[j].z)*l.s>0,key);
      } else {
        assert(p.x<shut[j].x-.10,key);
        assert((p.z-shut[j].z)*l.s>0,key);
      }
    }
    ud.setDoor(i,1);
    assert.equal(ud.getDoor(i),1);
    for (const [j,l] of d.leaves.entries()) {
      const p=local(l), half=l.lw * d.leaves.length / 2;
      if (d.mode===S) {
        assert(Math.abs(Math.abs(l.pivot.rotation.y)-Math.PI/2)<1e-9);
        assert(p.x>shut[j].x+l.lw*.38 && Math.abs(p.z-d.localZ)>=half-l.lw*.09);
      } else {
        assert(p.x<shut[j].x-.10 && Math.abs(p.z-d.localZ)>half*1.4);
        assert(Math.abs(l.pivot.rotation.y)<1e-9);
      }
    }
    for (let j=0;j<type.doors;j++) if(j!==i) assert.equal(ud.getDoor(j),0);
    ud.setDoor(i,0);
    assert.equal(ud.getDoor(i),0);
    for(const [j,l] of d.leaves.entries()) assert(local(l).distanceTo(shut[j])<1e-8,key);
    checked++;
  }
  disposeObject3D(mesh);disposeObject3D(shell);
}
console.log(`PASS: ${checked} doors on ${Object.keys(BUS_TYPES).length} bus types; guided inward swing, plug-slide, independent controls and closed LOD offsets.`);
