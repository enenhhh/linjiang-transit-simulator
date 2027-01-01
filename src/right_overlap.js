// One verified T-shaped mouth; preserve its existing coordinated A/B cycle.
// The approaching right turn and the stem's normal left/right swept paths
// are disjoint at actual lanes. Stem U-turn can share the receiving road,
// so it gets a distinct indication and a real clearance interlock.
import {getTurnExits,getApproachLanes,maxUsableLane} from './lane_rules.js';
import {segmentAngles} from './junction_paths.js';
import {slice,touches} from './motion_zones.js';
import {T1} from './tram/line.js';
const SITE=2426,RIGHT=12730,STEM=979,OTHER=12315;
const roads=[RIGHT,STEM,OTHER];
function sweeps(city,n,edge,turn){
  const dir=edge.b===n.id?1:-1,ap=getApproachLanes(city,edge,dir),result=[];
  for(const l of ap.lanes)for(const q of l.exits){
    if(q.turn!==turn)continue;
    const outs=new Set([false,true].flatMap(peak=>[false,true].map(busOK=>{
      const max=maxUsableLane(q.edge,q.dirSign,{busLanePeak:peak,busOK});
      return turn==='right'?max:turn==='left'||turn==='uturn'?0:Math.min(l.laneIdx,max);
    })));
    for(const ol of outs){
      const p=city.turnCurve(n.id,edge,dir,l.laneIdx,q.edge,q.dirSign,ol);
      if(!p?.length)return null;
      const L=18.2,W=2.6,reach=L*.5+2,hin=Math.atan2(edge.dir.x*dir,edge.dir.z*dir),hout=Math.atan2(q.edge.dir.x*q.dirSign,q.edge.dir.z*q.dirSign),boxes=[];
      const f=p[0],z=p.at(-1);let s=0;
      boxes.push(slice({x:f.x-Math.sin(hin)*reach,z:f.z-Math.cos(hin)*reach,h:hin},{...f,h:hin},L,W,-reach,0,.50));
      for(let i=1;i<p.length;i++){
        const a=p[i-1],b=p[i],d=Math.hypot(b.x-a.x,b.z-a.z),{h0,dh}=segmentAngles(p,i-1,d),m=Math.max(1,Math.ceil(d/2));
        let prev={...a,h:h0};
        for(let k=1;k<=m;k++){
          const t=k/m,v={x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,h:h0+dh*t};
          boxes.push(slice(prev,v,L,W,s+d*(k-1)/m,s+d*t,.50));prev=v;
        }s+=d;
      }
      boxes.push(slice({...z,h:hout},{x:z.x+Math.sin(hout)*reach,z:z.z+Math.cos(hout)*reach,h:hout},L,W,s,s+reach,.50));
      result.push(boxes);
    }
  }
  return result;
}
export function makeRightOverlap(city,info){
  if(city.seed!==20261029||!info||info.pedOnlyB)return null;
  const n=city.nodes[SITE];if(!n?.signal||n.edges.length!==3||n.grade||n.roundaboutId||!roads.every(id=>n.edges.includes(id)))return null;
  if(T1.gates?.some(g=>g.node===SITE)||roads.some(id=>T1.edges.includes(id)))return null;
  const es=roads.map(id=>city.edges[id]);
  if(es.some(e=>!e||e.oneway||e.closed||e.removed||e.gradeSep||e.ramp||e.brt||e.busLane||city.usableLength(e)<60))return null;
  const group=info.groups.get(RIGHT),stemGroup=info.groups.get(STEM);
  if(!group||!stemGroup||group===stemGroup||info.groups.get(OTHER)!==group||es[0].noRightOnRed||info.noRightOnRed?.has?.(RIGHT))return null;
  const ex=e=>getTurnExits(city,e,e.b===SITE?1:-1);
  const right=ex(es[0]).filter(q=>q.turn==='right'),other=ex(es[1]).filter(q=>q.turn!=='uturn');
  if(right.length!==1||right[0].edgeId!==STEM||other.length!==2||!other.some(q=>q.turn==='left')||!other.some(q=>q.turn==='right'))return null;
  const a=sweeps(city,n,es[0],'right'),b=other.flatMap(q=>sweeps(city,n,es[1],q.turn)||[]);
  if(!a?.length||!b.length)return null;
  for(const x of a)for(const y of b)for(const p of x)for(const q of y)if(touches(p,q))return null;
  return new RightOverlap(info,group,stemGroup);
}
export class RightOverlap {
  constructor(info,group,stemGroup){
    this.info=info;this.group=group;this.stemGroup=stemGroup;
    this.stage='off';this.left=0;this.observed=false;
    this.wantRight=false;this.compatTraffic=false;this.wantU=false;this.rightInside=false;this.uInside=false;this.uncertain=false;
    this.motion=new WeakMap();this.events=[];this.extraGreen=0;this.uHold=0;this.sampleAt=0;
  }
  step(dt,main,stem,locked){
    const Y=Math.max(3,this.info.Y),R=this.info.R;
    this.main=main;this.stem=stem;
    const safe=this.observed&&!locked&&!this.uInside&&!this.uncertain;
    const good=safe&&stem.color==='green'&&main.color==='red'&&!this.wantU;
    // A proven overlap can stay GREEN across the stem's yellow / all-red
    // into its own ordinary green. Nothing gains by dropping an already
    // compatible right movement simply because the adjacent phase ends.
    // If a conflicting U-turn has already entered, do retain the interlock.
    if(main.color==='green'&&!this.uInside&&this.stage!=='off'){
      this.stage='off';this.left=0;this.log('carry');return;
    }
    if(this.stage==='green'){
      this.extraGreen+=dt;
      if(!safe||stem.color==='green'&&this.wantU){
        this.stage='yellow';this.left=Y;this.log('yellow');
      }
    } else if(this.stage==='yellow'){
      this.left-=dt;
      if(this.left<=0){this.stage='clear';this.left=R;this.log('clear');}
    } else if(this.stage==='clear'){
      this.left-=dt;
      if(this.left<=0&&!this.rightInside&&!this.uncertain){this.stage='off';this.log('off');}
    }else if(good&&this.wantRight&&this.compatTraffic&&stem.remain>Y+R+4){
      this.stage='green';this.log('green');
    }
    if(this.stage!=='off'&&stem.color==='green'&&this.wantU)this.uHold+=dt;
  }
  log(stage){if(this.events.length<120)this.events.push(stage);}
  state(edge,turn,base){
    if(edge===RIGHT){
      if(turn!=='right')return base;
      if(this.stage==='green'&&base.color==='red')
        return {color:'green',remain:Math.max(.1,(this.stem?.remain??5)-Math.max(3,this.info.Y)-this.info.R),arrow:true,overlap:true,uncertain:true,allowRedRight:false};
      if(this.stage==='yellow'&&base.color==='red')
        return {color:'yellow',remain:Math.max(.1,this.left),arrow:true,overlap:true,allowRedRight:false};
      const protectU=this.uInside||this.wantU&&this.stem?.color==='green';
      if(protectU&&(base.color==='red'||base.color==='green'))
        return {color:'red',remain:1,arrow:true,uncertain:true,allowRedRight:false};
      // A dark supplemental head does not override the actual circular red.
      // When overlap is not needed/verified, retain its original yielding
      // right-turn rule; only a genuine competing U-turn gets red arrow.
      if(base.color==='red')return base;
      return {...base,arrow:true,allowRedRight:false};
    }
    if(edge===STEM&&turn==='uturn'){
      if((this.stage!=='off'||this.rightInside)&&base.color!=='red')return {color:'red',remain:1,arrow:true,uncertain:true,allowRedRight:false};
      return {...base,arrow:true,allowRedRight:false};
    }
    return base;
  }
}
export function observeRightOverlap(tr){
  const plan=tr.signals?.nodes?.get(SITE)?.overlap;if(!plan)return;
  const n=tr.city.nodes[SITE],R=tr.city.nodeRadius(n);
  // Only the installed verified mouth. No full-city per-frame scan.
  if(Math.hypot(n.x-tr.player.x,n.z-tr.player.z)>(tr.radius??850)+R+130){
    plan.observed=false;plan.wantRight=plan.compatTraffic=plan.wantU=plan.rightInside=plan.uInside=plan.uncertain=false;return;
  }
  if(plan.stage==='off'&&tr.time<plan.sampleAt)return;
  plan.sampleAt=tr.time+.20;
  let wantRight=false,compatTraffic=false,wantU=false,rightInside=false,uInside=false,uncertain=overlapCrosswalkHold(tr,SITE,RIGHT,STEM);
  const candidates=tr.hash.query(n.x,n.z,R+110,tr._rightOverlapList??=[],true);
  function occupied(a,edge,turn){
    if(edge!=null&&turn)plan.motion.set(a,{edge,turn});
    const q=plan.motion.get(a);
    if(!q){uncertain=true;return;}
    if(q.edge===RIGHT&&q.turn==='right')rightInside=true;
    else if(q.edge===STEM&&q.turn==='uturn')uInside=true;
    else if(q.edge!==STEM)uncertain=true; // preceding main phase clearing
  }
  function demand(a,e,t,d,unknown=false){
    if(d<0){occupied(a,e,t);return;}
    if(d>90)return;
    if(e===RIGHT&&t==='right')wantRight=true;
    if(e===STEM&&t==='uturn')wantU=true;
    if(e===STEM&&['left','right'].includes(t)&&!unknown&&d<55&&(a.v||0)>1)compatTraffic=true;
    // The signed-lane proof does not cover a dynamically different bus
    // seam, cyclist path, unknown manual intention or turning lane change.
    if(unknown&&(e===STEM||e===RIGHT&&(t==='right'||!t))){
      const unmodelled=a===tr.player||a.bike||a.geo||!t||a.len>7.2||a.wid>2.3;
      if(unmodelled||d<Math.max(42,(a.v||0)**2/4+20))uncertain=true;
    }
  }
  for(const o of candidates){
    const a=o.ref;if(!a||Math.abs((o.y||0)-(n.y||0))>1.5)continue;
    if(o.kind==='ped')continue; // existing crosswalk occupancy remains independent
    if(o.kind==='player'){
      if(a.ped)continue;const l=tr._playerLane();if(!l)continue;
      if(l.inJunction===SITE)occupied(a);
      if(l.node===SITE)demand(a,l.e.id,null,l.d,true);
      continue;
    }
    if(o.kind==='bus'){
      const q=a._nl;
      if(a.roadNode===SITE)occupied(a,q?.node===SITE?q.edge:null,q?.node===SITE?q.tt:null);
      if(q?.node===SITE)demand(a,q.edge,q.tt,q.d,true);
      else if(a.roadEdge!=null&&roads.includes(a.roadEdge)){const e=tr.city.edges[a.roadEdge];if(tr.endNode(e,a.roadDir)===SITE&&Math.hypot(a.x-n.x,a.z-n.z)<R+90)uncertain=true;}
      if(a.roadEdge!=null&&roads.includes(a.roadEdge)){
        const e=tr.city.edges[a.roadEdge];
        if(tr.startNode(e,a.roadDir)===SITE&&Math.hypot(a.x-n.x,a.z-n.z)<R+a.len*.5+2)occupied(a);
      }continue;
    }
    if(a.mode==='turn'&&a.jn===SITE){occupied(a,a.e?.id,a.decision?.tt);if(a.e?.id===STEM&&['left','right'].includes(a.decision?.tt)&&!a.bike&&!a.lcCarry&&a.len<=7.2&&(a.v||0)>1)compatTraffic=true;if(a.bike||a.lcCarry)uncertain=true;continue;}
    if(a.mode!=='lane'||!a.e||!roads.includes(a.e.id))continue;
    if(tr.endNode(a.e,a.dir)===SITE){
      const d=tr.city.usableLength(a.e)-a.s-a.len*.5-.3;
      demand(a,a.e.id,a.decision?.node===SITE?a.decision.tt:null,d,
        !!a.bike||!!a.lc||Math.abs((a.lanePos??a.lane)-a.lane)>.03||!a.decision||a.len>7.2||a.wid>2.3);
    }else if(a.s<a.len*.5+2)occupied(a);
  }
  candidates.length=0;Object.assign(plan,{observed:true,wantRight,compatTraffic,wantU,rightInside,uInside,uncertain});
}
export function overlapCrosswalkHold(tr,node,incoming,outgoing){
  const k=node+':'+incoming,j=node+':'+outgoing;
  return (tr.cwOcc.get(k)||0)>0||(tr.cwOcc.get(j)||0)>0||tr._walkIntent?.has(k)||tr._walkIntent?.has(j);
}
