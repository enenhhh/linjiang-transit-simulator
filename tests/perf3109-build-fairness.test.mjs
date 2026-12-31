import assert from 'node:assert/strict';
import {FrameBuildBudget,applyBuildPacing} from '../src/frame_build_budget.js';
import {World} from '../src/world.js';
import {chunkKey,chunkCenter} from '../src/city_furniture.js';
const host={};for(let i=0;i<8;i++)assert.equal(applyBuildPacing(host,new FrameBuildBudget(),true,3).factor,1);
assert.equal(applyBuildPacing(host,new FrameBuildBudget(),true,3,true).factor,.15); // explicit opt-in only
const standalone=new FrameBuildBudget(.5);standalone.charge('world',1);assert.equal(standalone.remaining('world',5),1.5);assert.equal(standalone.remaining('metro',5),2.5);
const grants={};
for(const order of [['world','metro'],['metro','world'],['world','vehicle','metro'],['metro','world','vehicle']]){
 const host={},sequence=[];
 for(let i=0;i<12;i++){const budget=new FrameBuildBudget().share(host);
  for(const lane of order){if(!budget.remaining(lane,5))continue;budget.charge(lane,6);sequence.push(lane);assert.equal(budget.remaining(lane,5),0)}
  assert.equal(budget.total,6);assert(host._buildQueue.length<order.length);
 }
 assert.deepEqual(sequence,Array.from({length:12},(_,i)=>order[i%order.length]));grants[order.join('/')]=sequence.length;
}
{
 const board=Object.create(World.prototype),seen=[];
 const atlases=[800,60,50,100,900,190,300,400,200,500].map(x=>({stops:[{x,z:0}],update:s=>seen.push([x,s.n])}));
 Object.assign(board,{target:{x:0,z:0},arrivalBoardAtlases:new Set(atlases)});
 board.beginVisualFrame();board.updateArrivalBoards({n:1});board.finishVisualFrame();
 assert.deepEqual(seen,[[50,1],[60,1],[100,1]]);
 // A newer moving camera position is rechecked in the same flush.
 board.target.x=850;board.beginVisualFrame();board.finishVisualFrame();
 assert(seen.slice(3).some(([x,n])=>x===800&&n===1));assert(seen.slice(3).some(([x,n])=>x===900&&n===1));
 board.arrivalBoardAtlases.delete(atlases[0]);
 for(let n=0;n<5;n++){board.beginVisualFrame();if(!n)board.updateArrivalBoards({n:2});board.finishVisualFrame()}
 assert.equal(board._boardQueue,null);assert.equal(seen.filter(([,n])=>n===2).length,9);
 assert(!seen.filter(([,n])=>n===2).some(([x])=>x===800));
 board.updateArrivalBoards({n:3});assert.equal(seen.filter(([,n])=>n===3).length,9);
}
{
 const desc=Object.getOwnPropertyDescriptor(globalThis,'performance');let now=0;
 Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
 try{
  const k=chunkKey(200,200),other=chunkKey(600,200),log=[];let cancelled=0;
  const make=()=>Object.assign(Object.create(World.prototype),{target:{x:200,z:200},nearRadius:()=>200,chunkIdx:new Map([[k,{}]]),chunks:new Map(),_cullSky(){},_freeChunk(){},
   *_chunkSteps(key){let done=false;try{log.push(key);now+=2;yield;const [cx,cz]=chunkCenter(key);this.chunks.set(key,{userData:{cx,cz}});done=true}finally{if(!done)++cancelled}}});
  const w=make();w._streamChunks(1,1);w.target.x=720;w.chunkIdx.set(other,{});w._streamChunks(1,5);
  assert.deepEqual(log,[k,other]);assert.equal(w.chunks.size,2);assert.equal(cancelled,0);
  const tele=make();tele._frameBuildBudget=new FrameBuildBudget().share({});tele._streamChunks(1,1);tele.target.x=5000;tele._streamChunks(1,1);assert.equal(tele._cjob,null);assert.equal(cancelled,1);
 }finally{Object.defineProperty(globalThis,'performance',desc)}
}
console.log(JSON.stringify({defaultBudgetFactor:1,roundRobinGrants:grants,nearBoardsSameFrame:true,latestSnapshotWins:true,edgeAndTeleport:true}));
