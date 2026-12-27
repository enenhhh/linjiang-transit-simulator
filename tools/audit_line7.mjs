// 用法（必须已安装游戏依赖）：node tools/audit_line7.mjs [游戏根目录] [可选旧版根目录]
// 默认在同一版本测两次：在独立子进程中还原首期 7 号线前后的地铁数据，沿用当前公交及道路底图。
// 不会改写游戏，标准输出仅为可重定向的 JSON。若传入旧版目录，直接使用其原始 6 线数据。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const hour = 8, radius = 800, file=fileURLToPath(import.meta.url);
const mode=process.argv[2];
if (mode==='--only6' || mode==='--with7' || mode==='--old') {
  const code = rel => import(pathToFileURL(resolve(process.argv[3],rel)));
  const {METRO_LINES}=await code('src/city_metro.js');
  const {buildCity}=await code('src/city.js');
  const {MetroOps}=await code('src/metro/ops.js');
  if(mode!=='--old'){
    const oldLast = mode==='--with7' ? 7 : 6;
    for (let i=METRO_LINES.length-1;i>=0;i--) if (METRO_LINES[i].id>oldLast) METRO_LINES.splice(i,1);
    for(const l of METRO_LINES){
      if(l.infill) {
        l.st=l.st.filter(([name])=>!l.infill.includes(name));
        delete l.infill;
      }
      if(l.id===7){
        const end=l.st.findIndex(([name])=>name==='西南新区');
        assert(end>=0,'7 号线首期终点缺失');
        l.st=l.st.slice(0,end+1);
        l.yard={name:'西南新区停车场',at:'西南新区',tracks:4};
      }
    }
  }
  assert.deepEqual(METRO_LINES.map(l=>l.id),mode==='--with7'?[1,2,3,4,5,6,7]:[1,2,3,4,5,6]);
  const city=buildCity(), M=city.metro;
  const op = new MetroOps(city,{timeOfDay:hour,trains:false});
  const check=op.layout.checks;
  assert.equal(check.ok,true,'站内/隧道几何检测未通过，不可发布预测');
  assert.deepEqual(M.issues,[]);
  const entries=M.stations.flatMap(s=>s.entrances.filter(e=>!e.closed));
  const stops=city.stops.map(({id,name,x,z})=>[id,name,x,z]);
  const cover = ps => stops.filter(([,n,x,z])=>ps.some(e=>(x-e.x)**2+(z-e.z)**2<=radius**2)).map(r=>r[0]);
  const stationNames=M.stations.map(s=>s.name);
  const lines=M.lines.map(l=>({id:l.id,headway:op.headway(l.id,hour),stations:l.stations.map(s=>{
    const q=M.stations[s.station];return {id:q.id,name:q.name,x:q.x,z:q.z,s:s.s,lines:q.lines};
  })}));
  const pairs=[];
  for(let i=0;i<67;i++)for(let j=0;j<67;j++)if(i!==j){
    const r=op.metroRoute(i,j,{hour});assert.ok(r && r.time>0);
    pairs.push([i,j,r.time,r.segments.filter(l=>l.type==='ride').map(l=>l.lineId)]);
  }
  process.stdout.write(JSON.stringify({stationNames,entries:entries.length,stops,pairs,lines,entrances:cover(entries),centers:cover(M.stations),
    check:{walkPairs:check.walkPairs,walkPairsOk:check.walkPairsOk,transferMinDist:check.transferMinDist,tunnelConflicts:check.tunnelConflicts.length}}));
} else {
  function run(key,dir){
    return new Promise((ok,fail)=>{
      const proc=spawn(process.execPath,[file,key,dir],{stdio:['ignore','pipe','inherit']});
      let s='';proc.stdout.setEncoding('utf8');proc.stdout.on('data',d=>s+=d);
      proc.on('error',fail);
      proc.on('close',n=>{try{if(n)throw Error(key+' 失败：'+n);ok(JSON.parse(s));}catch(e){fail(e);}});
    });
  }
  const root=resolve(mode || process.cwd()), previous=process.argv[3];
  const [before,after]=await Promise.all([run(previous?'--old':'--only6',previous?resolve(previous):root),run('--with7',root)]);
  assert.equal(before.stationNames.length,67);
  assert.equal(after.stationNames.length,76);
  assert.deepEqual(before.stationNames,after.stationNames.slice(0,67),'既有站号/站名已经改变');
  assert.deepEqual(before.stops,after.stops,'现有公交站点位置/名称发生变化，不能直接比较');
  assert.deepEqual(before.lines.map(l=>l.headway),after.lines.slice(0,6).map(l=>l.headway),'前六线早高峰班距变化，需另行解释');
  const delta=before.pairs.map(([i,j,t,rides],k)=>{
    const [x,y,u,via]=after.pairs[k];assert.ok(i===x && j===y);
    return {from:before.stationNames[i],to:before.stationNames[j],beforeSeconds:t,afterSeconds:u,savedSeconds:t-u,beforeLines:rides,afterLines:via};
  });
  const counts=pred=>delta.filter(pred).length;
  const coverage=key=>({before:before[key].length,after:after[key].length,added:after[key].filter(i=>!before[key].includes(i)).length,lost:before[key].filter(i=>!after[key].includes(i)).length});
  const seven=after.lines.find(l=>l.id===7).stations,three=after.lines.find(l=>l.id===3).stations;
  const common=seven.filter(s=>s.lines.includes(3));assert.equal(common.length,2);
  const segment=line=>{const i=line.findIndex(s=>s.id===common[0].id),j=line.findIndex(s=>s.id===common[1].id);return line.slice(Math.min(i,j),Math.max(i,j)+1);};
  const length=l=>l.at(-1).s-l[0].s;
  const round=x=>Math.round(x*100)/100;
  const examples=[['丹桂小区','青年路'],['理工大学','西郊'],['理工大学','西南新区'],['站北新城','西南新区']];
  const report={
    method:'MetroOps.metroRoute，早高峰 08:00，参考运行时分 + 初次与换乘各半个班距候车 + 每次站内换乘 180 秒；不含进出站、站外步行和公交接驳，不是实际客流或逐程实乘。每个方向各算一次。',
    headwaysSeconds:after.lines.map(l=>l.headway),oldStations:before.stationNames.length,stations:after.stationNames.length,
    operatingKm:round(length(seven)/1000),stops:seven.map(({name,x,z,lines})=>[name,x,z,lines]),
    transferLoop:{lines:[3,7],via:common.map(q=>q.name),km:round((length(segment(three))+length(segment(seven)))/1000),distinctStations:new Set([...segment(three),...segment(seven)].map(s=>s.id)).size,singleTrain:false},
    coverage:{method:'公交站台中心到最近开放出入口/地铁站中心的直线距离，不代表实际步行路程。双向站台分别计数。',radiusMeters:radius,busPlatforms:after.stops.length,openEntries:[before.entries,after.entries],nearOpenEntry:coverage('entrances'),nearCenter:coverage('centers')},
    directionPairs:delta.length,savesAtLeast5min:counts(d=>d.savedSeconds>=300),savesAtLeast10min:counts(d=>d.savedSeconds>=600),nowDirect:counts(d=>d.beforeLines.length>1 && d.afterLines.length===1),
    maxAddedSeconds:Math.max(0,...delta.map(q=>-q.savedSeconds)),examples:examples.map(([a,b])=>delta.find(q=>q.from===a && q.to===b)),layout:after.check
  };
  console.log(JSON.stringify(report,null,2));
}
