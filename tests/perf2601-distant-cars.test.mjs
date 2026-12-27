import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';import {getMetroLayout} from '../src/metro/layout.js';
import {MetroOps} from '../src/metro/ops.js';import {distantCarPose} from '../src/metro/distant_cars.js';
const city=buildCity(),la=getMetroLayout(city),out={},a={},b={};let n=0,paths=0;
for(const line of la.lines.values())for(const dir of [1,-1]){
  const trk=dir>0?'+':'-',p=la.tripPath(line.id,dir,trk,trk);paths++;
  const samples=[-80,-1e-8,0,p.length,p.length+51,...p.pieces.flatMap(s=>[s.d0,s.d1]),...Array.from({length:180},(_,i)=>p.length*i/179)];
  for(const aEnd of [true,false])for(const d of samples){const t={path:p,d,aEnd};for(let ci=0;ci<6;ci++){
    const ref=MetroOps.prototype.carPose(t,ci),got=distantCarPose(t,ci,out,a,b);assert.equal(got,out);
    for(const k of ['x','y','z','heading','pitch'])assert.equal(got[k],ref[k]);n++;
  }}
}console.log(JSON.stringify({paths,comparedCarPoses:n,fieldsPerPose:5,exact:true,method:'full near-train pose as independent oracle, slopes, endpoints, direction reversal and extrapolation'}));
