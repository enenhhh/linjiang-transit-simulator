// Exact independent oracle: force pre-change full TrackPath.pointAt on each
// uniform 2.5 m sample. Test every real route, both directions, crossovers,
// depot links and 10 express, plus forward/reversed/out-of-range point probes.
import assert from 'node:assert/strict';import {buildCity} from '../src/city.js';import {getMetroLayout} from '../src/metro/layout.js';import {speedProfile} from '../src/metro/signal.js';
const city=buildCity(),L=getMetroLayout(city);let paths=0,lookup=0,samples=0,targetCount=0,baseMs=0,fastMs=0,checks=0;
function fingerprint(p,line){const oracle=Object.create(p);oracle._profile=null;oracle.profileSampleAt=null;let t=performance.now();const A=speedProfile(oracle,line);baseMs+=performance.now()-t;p._profile=null;t=performance.now();const B=speedProfile(p,line);fastMs+=performance.now()-t;
 assert.deepEqual(A.raw,B.raw);assert.deepEqual(A.v,B.v);assert.deepEqual(A.targets,B.targets);
 samples+=B.raw.length;targetCount+=B.targets.length;paths++;const cell={},ds=[-.01,p.length+.01,0,...p.pieces.flatMap(pc=>[pc.d0,pc.d0+.00001,pc.d1,pc.d1-.00001]),...Array.from({length:45},(_,i)=>p.length*i/44)];for(const d of [...ds,...[...ds].reverse()]){const truth=p.pointAt(d),o=p.profileSampleAt(d,cell);assert.equal(o.piece,truth.piece);assert.equal(o.s,truth.s);assert.equal(o.curvature,truth.curvature);assert.equal(p.sAtPath(d),truth.s);assert.equal(p.pieceAt(d).elem,truth.elem);lookup++;}checks+=3;}
for(const line of L.lines.values())for(const dir of [-1,1])for(const a of ['+','-'])for(const b of ['+','-']){
 fingerprint(L.tripPath(line.id,dir,a,b),line);if(dir>0&&line.depotLink)fingerprint(L.tripPath(line.id,dir,a,b,{toDepot:true}),line);if(line.id===10&&a===b)fingerprint(L.tripPath(line.id,dir,a,b,{express:true}),line);}
console.log(JSON.stringify({paths,all2_5m_samples:samples,restrictions:targetCount,extraPoseProbes:lookup,profileAssertions:checks,oracleMs:+baseMs.toFixed(2),candidateMs:+fastMs.toFixed(2),note:'profiling pass only; matched raw/whole-train limit byte arrays and target records, not actual FPS.'}));
