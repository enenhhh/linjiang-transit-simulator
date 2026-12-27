import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {buildCity} from '../src/city.js';
import {createFlowDemand,buildFlowCatchments,flowDayKind} from '../src/flow_demand.js';
// Cover exactly the served stops of the shipped map, not synthetic neighborhoods.
const city=buildCity();
const net={stops:[...city.stops.filter(s=>s.lines?.length).map(s=>({id:'bus:'+s.id,rawId:s.id,mode:'bus',name:s.name,x:s.x,z:s.z})),
  ...city.metro.stations.map(s=>({id:'metro:'+s.id,rawId:s.id,mode:'metro',name:s.name,x:s.x,z:s.z}))]};
const t0=performance.now(),catchments=buildFlowCatchments(city,net),buildMs=performance.now()-t0;
const seed=1733,startDate='2026-12-17';const f=createFlowDemand(city,net,{seed,startDate,catchments});const ids=new Set(net.stops.map(s=>s.id));
assert.equal(flowDayKind(startDate,0),'workday');assert.equal(flowDayKind(startDate,2),'weekend');
assert.equal(flowDayKind('2026-10-01'),'holiday');assert.equal(flowDayKind('2026-12-19',0,[],['2026-12-19']),'workday');
assert.equal(flowDayKind('2026-12-17',0,['2026-12-17']),'holiday');
const out={source:{lots:city.buildingLots.length,zones:city.zones.length,landmarks:city.landmarks.length,railHubs:city.railHubs.length,servedStops:net.stops.length,activityPlaces:f.zones.length,calibratedBaseline:f.baseDailyTrips,buildMs:+buildMs.toFixed(1),massAdmittedByType:[...catchments.admitted].map((x,i)=>+(x/catchments.represented[i]).toFixed(3))}};
function collect(flow,day) {
  const pop={},window={},rails=new Map(),batches=[],origins=new Set(),dest=new Set(),OD=new Set();
  let groups=0,pax=0,foundMixedAccess=false,overAccess=0,nearlySame=0,walkRecoverable=0;
  const hist=Object.fromEntries(['school','medical','shift','school-early','school-late'].map(k=>[k,new Uint32Array(1440)])), boundary=new Uint32Array(60);
  for(let m=0;m<1440;m++){const a=performance.now(),t=day*86400+m*60;
    flow.step(t,t+60,q=>{
      assert.ok(ids.has(q.from)&&ids.has(q.to));assert.ok(q.departSec>=t&&q.departSec<t+60);assert.ok(q.profile.maxWaitSec>0&&q.profile.maxWalkM>0);
      pax+=q.count;groups++;OD.add(q.from+'|'+q.to);origins.add(q.from);dest.add(q.to);if(q.from===q.to)nearlySame+=q.count;
      if(q.accessM+q.egressM>q.profile.maxWalkM&&q.accessChoices.some(a=>q.egressChoices.some(b=>a.m+b.m<=q.profile.maxWalkM)))walkRecoverable+=q.count;
      if(groups<800)for(const [choices,id,m,site] of [[q.accessChoices,q.from,q.accessM,flow.zones[q.originZone]],[q.egressChoices,q.to,q.egressM,flow.zones[q.destinationZone]]]){
        assert.deepEqual(choices[0],{id,m});assert.ok(choices.length<=3&&choices.length>=1);assert.equal(new Set(choices.map(x=>x.id)).size,choices.length);
        assert.ok(choices.every(x=>site.candidates.some(v=>v.id===x.id&&v.m===x.m)));
      }
      if(q.accessM>q.profile.maxWalkM||q.egressM>q.profile.maxWalkM)overAccess+=q.count;
      if(q.from.split(':')[0]!==q.to.split(':')[0])foundMixedAccess=true;
      if(hist[q.purpose])hist[q.purpose][m]+=q.count;
      if(q.purpose==='school'){const phase=flow.zones[q.originZone].phase;if(phase===0||phase===4)hist[phase===0?'school-early':'school-late'][m]+=q.count;}
      boundary[m%60]+=q.count;pop[q.purpose]=(pop[q.purpose]||0)+q.count;
      const h=m/60;
      const k=h>=6&&h<10?'AM':h>=16&&h<20?'PM':null;
      if(k){const id=k+'/'+q.originType+'>'+q.destinationType;window[id]=(window[id]||0)+q.count}
      if(q.railEvent){const log=rails.get(q.railEvent)||{pax:0,min:Infinity,max:-Infinity};log.pax+=q.count;log.min=Math.min(q.departSec,log.min);log.max=Math.max(q.departSec,log.max);rails.set(q.railEvent,log)}
    });batches.push(performance.now()-a)}
  const runs=flow.railArrivals(day);
  for(const e of runs){const log=rails.get(e.id);assert.ok(log);assert.equal(log.pax,e.count);assert.ok(log.min>=e.firstExit && log.max<e.firstExit+e.spread)}
  assert.ok(foundMixedAccess);
  const peak90=(pur)=>{let best=0,index=-1; /* counts by purpose in a rolling 90min, independent of rounded whole-hour bins */
    const mins=hist[pur];
    let sum=0;for(let i=0;i<mins.length;i++){sum+=mins[i];if(i>=90)sum-=mins[i-90];if(i>=89 && sum>best){index=i-89;best=sum}}return [index,best]};
  const p=peak90('school'),h=peak90('medical'),pr=peak90('school-late')[0]-peak90('school-early')[0];
  const industrialShiftWaves=[[300,520],[750,880],[1215,1365]].map(([a,b])=>hist.shift.slice(a,b).reduce((x,y)=>x+y,0));
  batches.sort((x,y)=>x-y);return {pax,groups,ODs:OD.size,origins:origins.size,destinations:dest.size,exceedsAccess:overAccess,recoverableTwoEndWalk:walkRecoverable,sameStop:nearlySame,
    morningHomeOffice:window['AM/residential>office'],morningOfficeHome:window['AM/office>residential'],
    eveningHomeOffice:window['PM/residential>office'],eveningOfficeHome:window['PM/office>residential'],
    school:pop.school,schoolPhaseSpreadMin:pr,hourBoundaryShare:boundary[0]/pax,industrialShiftWaves,schoolPeak90min:p,medicalPeak90min:h,scenic:pop.sightseeing,shopping:pop.shopping,
    railTrains:runs.length,railPax:pop['rail-arrival'],railSample:{hub:runs[4].name,arrival:runs[4].second-day*86400,firstExit:runs[4].firstExit-day*86400,
      lastExitBound:runs[4].firstExit+runs[4].spread-day*86400,count:rails.get(runs[4].id).pax},
    minuteCostMs:{p50:+batches[720].toFixed(3),p95:+batches[1368].toFixed(3),p99:+batches[1425].toFixed(3),max:+batches.at(-1).toFixed(3)}};
}
out.workday=collect(f,0);out.weekend=collect(f,2);
const holiday=createFlowDemand(city,net,{seed,startDate:'2026-10-01',catchments});
out.holiday=collect(holiday,0);
assert.ok(out.workday.pax>120000);assert.ok(out.workday.recoverableTwoEndWalk>10000);
assert.ok(out.workday.morningHomeOffice>10*out.workday.morningOfficeHome);
assert.ok(out.workday.eveningOfficeHome>10*out.workday.eveningHomeOffice);
assert.ok(out.workday.schoolPeak90min[0]>=330&&out.workday.schoolPeak90min[0]<510);
assert.ok(out.workday.schoolPhaseSpreadMin>=35 && out.workday.schoolPhaseSpreadMin<=90);
assert.ok(out.workday.industrialShiftWaves.every(n=>n>1400));
assert.ok(Math.abs(out.workday.hourBoundaryShare-1/60)<.003);
assert.ok(out.workday.medicalPeak90min[0]>=360&&out.workday.medicalPeak90min[0]<570);
assert.ok(out.weekend.school<out.workday.school*.25 && out.weekend.scenic>out.workday.scenic*2 && out.holiday.scenic>out.weekend.scenic*1.2);
const sig=q=>[q.demandId,q.from,q.to,q.count,q.departSec,q.profile.maxWalkM];
const a=[],b=[];f.step(28560,28800,q=>a.push(sig(q)));for(let t=28560;t<28800;t+=.75)f.step(t,t+.75,q=>b.push(sig(q)));
assert.deepEqual(a,b);
const next=[];f.step(86400+28560,86400+28800,q=>next.push([q.from,q.to,q.count,q.departSec-86400]));assert.notDeepEqual(a.map(q=>q.slice(1,5)),next,'next workday must vary');
assert.ok(f.cacheSize().links<=16384&&f.cacheSize().minutes<=2&&f.cacheSize().days<=3);
console.log(JSON.stringify(out,null,2));console.log('PASS real-map OD/time/calendar/rail mass and frame-step invariance.');
