// Static body-space metro riders. The animation shader still receives the live
// time and the exact original instance index; boarding/alighting models are
// written separately by writeExchange. Each TrainView owns at most six pairs.
import { Color, Matrix4 } from 'three';
import {cabinPose} from './exchange.js';
const tmp=new Matrix4(),composed=new Matrix4(),color=new Color();
export class CabinRows {
  constructor(car,carIndex,seated){
    this.car=car;this.carIndex=carIndex;this.seated=seated;
    this.used=0;this.colorsUsed=0;this.computed=0;this.cap=0;this.lastWorld=new Array(16);
    this.trainId=null;
  }
  ensure(n){
    if(n>this.cap){
      const cap=Math.max(n,this.cap===0?8:Math.min(64,this.cap*2));
      for(const [k,T,w] of [['locals',Float64Array,16],['worlds',Float32Array,16],['colors',Float32Array,3]]){
        const buf=new T(cap*w);if(this[k])buf.set(this[k]);this[k]=buf;
      }
      this.cap=cap;
    }
    for(let i=this.used;i<n;i++){
      const p=cabinPose(this.car,this.carIndex,i,this.seated);
      tmp.makeRotationY(p.h).setPosition(p.x,1.1,p.z).toArray(this.locals,i*16);
    }
    this.used=Math.max(this.used,n);
  }
  write(mesh,slot,request,world,id){
    const n=Math.max(0,Math.min(request,mesh.instanceMatrix.count-slot));if(!n)return slot;
    this.ensure(n);
    if(this.trainId!==id){this.trainId=id;this.colorsUsed=0;}
    for(let i=this.colorsUsed;i<n;i++){
      const S=id*97+this.carIndex*13+(i+(this.seated?0:64))*53;
      color.setHSL((S%157)/157,.42,.33+(S%29)*.01).toArray(this.colors,i*3);
    }
    this.colorsUsed=Math.max(this.colorsUsed,n);
    const w=world.elements,last=this.lastWorld;
    for(let i=0;i<16;i++)if(!Object.is(w[i],last[i])){
      for(let j=0;j<16;j++)last[j]=w[j];this.computed=0;break;
    }
    for(let i=this.computed;i<n;i++){
      tmp.fromArray(this.locals,i*16);
      composed.multiplyMatrices(world,tmp).toArray(this.worlds,i*16);
    }
    this.computed=Math.max(this.computed,n);
    mesh.instanceMatrix.array.set(this.worlds.subarray(0,n*16),slot*16);
    mesh.instanceColor.array.set(this.colors.subarray(0,n*3),slot*3);
    return slot+n;
  }
}
