import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {trainGeos,sharedTrainGeos} from '../src/metro/render_train.js';
const {trainGeos:original,sharedTrainGeos:origShared}=process.argv[2]?await import(process.argv[2]):{};
const golden=createHash('sha256');let meshCount=0,triangles=0,oldVertex=0,newVertex=0;
function check(a,b){
  const ix=a.index?.array,nn=ix?.length??a.attributes.position.count,bx=b?.index?.array;
  if(b)assert.equal(nn,bx?.length??b.attributes.position.count);
  for(const k of Object.keys(a.attributes)){
    const v=a.attributes[k],o=b?.attributes[k],dest=new Float32Array(nn*v.itemSize);
    for(let i=0;i<nn;i++)for(let j=0;j<v.itemSize;j++){
      let val=v.array[(ix?.[i]??i)*v.itemSize+j];if(o)assert.equal(val,o.array[(bx?.[i]??i)*o.itemSize+j]);dest[i*v.itemSize+j]=val;
    }golden.update(k);golden.update(Buffer.from(dest.buffer));
  }
  triangles+=nn/3;oldVertex+=b?.attributes.position.count??nn;newVertex+=a.attributes.position.count;meshCount++;
}
const A=trainGeos('#4378a2'),B=original?.('#4378a2');
for(const k of Object.keys(A))for(const n of ['shell','glass','int','intRear'])if(A[k][n])check(A[k][n],B?.[k][n]);
const sa=sharedTrainGeos(),sb=origShared?.();for(const [k,geo] of Object.entries(sa))check(geo,sb?.[k]);
const fullAttributeStreamHash=golden.digest('hex');
assert.equal(fullAttributeStreamHash,'df2ae843b4182f5161e121ab8a7fa46d4fd69a7bae0687255157ed2843753c86');
console.log(JSON.stringify({meshCount,triangles,oldVertex,newVertex,fullAttributeStreamHash,baselineCompared:!!B}));
