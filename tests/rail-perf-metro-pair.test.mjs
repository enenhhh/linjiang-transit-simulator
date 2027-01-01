// Synthetic track only. Default reference uses the generic multi-piece search;
// --base-0103 additionally allows direct comparison with the local release mirror.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

async function replay(root, generic) {
  const [{MetroOps}, {TrackPath}, {Interlocking, CBTC}, {TrainDynamics, TrainDoors}, {ServiceATO, metroStyle}] =
    await Promise.all(['ops','layout','signal','train','service_ato'].map(name => import(`${root}/metro/${name}.js`)));
  const work = {elementGets:0, distanceProbes:0}, steps = [], order = [];
  const ops = Object.assign(Object.create(MetroOps.prototype), {
    time:0, frame:0, hour:8, _open:true, flow:{now:28800}, stats:{updateMs:0,maxUpdateMs:0},
    M:{stations:[{name:'A'}]}, trains:[], events:[], interlock:new Interlocking(),
    _maDistances:new class extends WeakMap { get(o) { work.distanceProbes++; return super.get(o); } },
    _inspectTrain(t, cmd, dt) { order.push([t.id, cmd, dt]); }
  });
  function track(dir, x, offset=0) {
    const pts = Array.from({length:1601}, (_,i) => ({x,y:0,z:10*i,s:offset+(dir>0?10*i:16000-10*i),k:0,cant:0,piece:0}));
    const p = new TrackPath(1, pts, [{elem:dir>0?'+':'-',dirS:dir,i0:0,i1:1600,s0:pts[0].s,s1:pts.at(-1).s}]);
    if (generic) p.distOf = p.distOf.bind(p); // same exact inverse, no monotonicity shortcut
    p.byElement.get = function(key) { work.elementGets++; return Map.prototype.get.call(this, key); };
    p.zones = [];
    p.stops = Array.from({length:7}, (_,i) => ({stationId:0,d:2000*(i+1)+(i===3?59.999:i===4?60:350)}));
    p._profile = {step:2.5,v:new Float32Array([22]),targets:[{d:4200,v:12}]};
    return p;
  }
  // 13 lines, both directions. First train exactly on the 2.5 km circle.
  for (let line=1; line<=13; line++) {
    const ln = {trains:[]}, paths = [track(1,1500*line), track(-1,1500*line)];
    for (let i=0; i<13; i++) {
      const id=1+ops.trains.length, path=paths[i%2], stopIdx=i>>1, isPlayer=id===169;
      const t = {id, lineId:line, ln, path, stopIdx, dir:i%2?-1:1, d:2000*(stopIdx+1), prof:path._profile,
        state:'run', acc:0, tState:0, isPlayer, mode:isPlayer?'CM':'ATO', ctrl:{}, doors:new TrainDoors(),
        ato:new ServiceATO(metroStyle(id)), dyn:new TrainDynamics(), eb:false, sbi:false,
        get v(){return this.dyn.v;}, get loadRatio(){return this.dyn.loadRatio;}, get nextStop(){return this.path.stops[this.stopIdx];}};
      t.dyn.v = 5+id%7; t.dyn.setPax(id*3);
      ln.trains.push(t); ops.trains.push(t);
    }
  }
  for (let i=0; i<6; i++) {
    ops.trains.at(-1).ctrl.lever = i<3 ? .8 : -.6;
    if (i===2) ops.trains.at(-1).ctrl.doorOpen = 'left';
    ops.flow.now += 1/60;
    ops.update(1/60, {clockOwner:false,focus:{x:0,z:0},wet:i>=3});
    if (i===0) {
      assert.ok(order.some(([id])=>id===8)); // far, off phase, 59.999 m to stop
      assert.ok(!order.some(([id])=>id===9)); // far, off phase, exactly 60 m
    }
    steps.push(structuredClone([ops.frame,ops.time,ops.hour,ops.flowNow,ops.events,ops.trains.map(t =>
      [t.id,t.d,t.acc,t.state,t.tState,t.occ,t.ma,t.maReason,t.maV,t.atp,t.dmi,t.ato,t.dyn,t.doors.side,t.ctrl,
        t.pis && [t.pis.kind,t.pis.index,t.pis.start,t.pis.end]])]));
  }
  assert.equal(order.filter(([id])=>id===169).length,6);
  assert.equal(order[0][0],1);
  assert.equal(ops.events[0].type,'doorReject');
  return {steps,order,work:{...work},track,ops,TrackPath,TrainDoors,Interlocking,CBTC};
}
const root=process.argv[2],paired=!!root;
const ref = await replay(paired?pathToFileURL(resolve(root,'src')).href:'../src', !paired);
const live = await replay('../src', false);
assert.deepEqual(live.order, ref.order);
assert.deepEqual(live.steps, ref.steps);
assert.ok(live.work.elementGets < ref.work.elementGets);
assert.ok(live.work.distanceProbes < ref.work.distanceProbes);

function edges({track,ops,TrackPath,TrainDoors,Interlocking,CBTC}) {
  const trace = [];
  for (const dir of [1,-1]) {
    const path = track(dir,0), t={d:500.5,dir,v:7,state:'run',path,ln:{}};
    const car = (d,v) => ({dir,v,occ:path.occupancy(d,d+1)});
    const far=car(3200,8), a=car(500,11), b=car(500,12);
    t.ln.trains=[t,car(490,2),car(499.999,3),far];
    function check(d,v) {
      assert.equal(ops._computeMA(t), d-CBTC.protection);
      assert.equal(t.maV,v); assert.equal(t.maReason,'train');
      trace.push([t.ma,t.maV]);
    }
    check(3200,8); // 1500 m lookahead filters pieces, not obstacles on a long piece
    t.ln.trains.push(a,b); check(500,11); // inclusive half-metre boundary, first wins ties
    a.v=4; check(500,4);
    a.occ=path.occupancy(700,800); check(500,12);
    b.dir=-dir; check(500,0);
    t.path=track(dir,0,-dir*10); // same elem, different inverse: the old 490 m tail now qualifies
    check(500,2);
    t.ln.trains=[t,far,a,b]; check(510,0);
  }
  // A previous sample is not a safe exclusion bound at repeated/reversing s.
  for (const [prev,s,d] of [[20,20,20],[90,30,25],[10,25,22.5]]) {
    const points=[0,prev,20,40,100].map((s,i)=>({x:0,y:0,z:10*i,s,k:0,cant:0,piece:0}));
    const path=new TrackPath(1,points,[{elem:'+',dirS:1,i0:0,i1:4,s0:0,s1:100}]);
    path.zones=[];
    const car={dir:1,v:8,occ:[{elem:'+',sMin:s,sMax:s+1}]};
    const t={path,dir:1,v:4,d:20.5,state:'run',ln:{trains:[car]}};
    assert.equal(ops._computeMA(t),d-CBTC.protection); assert.equal(t.maV,8);
  }
  // A bypass followed by a second visit to the same element. Not the real tail.
  const pts=[0,100,0,100].map((s,i)=>({x:0,y:0,z:i*100,s,k:0,cant:0,piece:Math.max(0,i-1)}));
  const path=new TrackPath(1,pts,['+','E+','+'].map((elem,i)=>({elem,i0:i,i1:i+1,s0:pts[i].s,s1:pts[i+1].s,dirS:i===1?-1:1})));
  path.zones=[];
  const other={dir:1,v:10,occ:[{elem:'-'},...path.occupancy(230,250)]};
  const t={path,dir:1,v:5,d:160,state:'run',ln:{trains:[other]}};
  assert.equal(ops._computeMA(t),230-CBTC.protection); assert.equal(t.maV,0);

  const L=new Interlocking(), [h,a,b,c]=[0,1,2,3].map(id=>({id}));
  function request(train,move,ok,force=false) {
    assert.equal(L.request('z',train,move,force),ok); assert.equal(L.holds('z',train),ok);
    trace.push(L.state());
  }
  request(h,'+-',true); request(a,'+',false); request(b,'+',false); request(c,'-',false);
  L.release('z',h); request(b,'+',false); request(c,'-',true);
  a.holdNoRoute=true; request(b,'+',true); request(a,'+-',true,true); request(a,'-',true);
  assert.deepEqual(L.state().z,{holders:[[3,'-'],[2,'+'],[1,'+-']],queue:[]});

  const doors=new TrainDoors();
  assert.notEqual(doors.update(.1),doors.update(.1));
  assert.equal(doors.side.right.t,.2);
  doors.open('right'); doors.open('left');
  const opened=doors.update(2.5);
  assert.equal(doors.close(),true); assert.equal(doors.close(),false);
  doors.update(3); doors.update(.75); doors.open('left');
  assert.deepEqual(doors.update(2.25),[['open','left'],['closed','right']]);
  assert.deepEqual(opened,[['open','left'],['open','right']]);
  return trace;
}
assert.deepEqual(edges(live),edges(ref));
console.log({reference:paired?'official baseline':'generic',trains:169,steps:6,updates:live.order.length,before:ref.work,after:live.work});
