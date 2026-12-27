// 用线路采样点检查新版停站条件，避免正常站点因道路边界或车头方向被拒绝。
import assert from 'node:assert/strict'
import {buildCity} from '../../src/city.js'
import {busPlanner} from '../../src/transit_plan.js'
import {dockState,angDiff} from '../../src/scoring.js'
const c=buildCity(), bp=busPlanner(c), failures=[]
let count=0
for(const l of c.lines)for(const {rev} of bp.dirsOf(l)){
 const g=bp.geo(l,rev)
 let j=0
 for(const sa of g.stopAt){
   const st=c.stops[sa.stopId], e=c.edges[st.edge]
   while(j+1<g.points.length&&g.points[j+1].s<=sa.s)j++
   const a=g.points[j],b=g.points[j+1]||a,t=b.s===a.s?0:(sa.s-a.s)/(b.s-a.s)
   const mix=k=>(a[k]||0)*(1-t)+(b[k]||0)*t
   const ln=c.nearestLane(mix('x'),mix('z'),mix('y'))
   const heading=Math.atan2(e.dir.x*st.dirSign,e.dir.z*st.dirSign)
   count++
   if(!ln?.onRoad||ln.edge!==st.edge||ln.dirSign!==st.dirSign||Math.abs(angDiff(a.h,heading))>=Math.PI/3||
     !dockState({routeS:sa.s,stopS:sa.s,lateral:ln.lateral,laneIdx:ln.laneIdx,lanes:e.lanes,busLength:12,difficulty:'normal',speed:0}).ok)
     failures.push([l.name,rev,st.id,ln?.lateral,ln?.onRoad,a.h,heading])
 }
}
console.log({count,failed:failures.length,samples:failures.slice(0,3)})
assert.ok(count>0)
assert.equal(failures.length,0)
