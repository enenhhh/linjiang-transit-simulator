// Offline, mobile layout. The OS speech API is instrumented, while route/stop/door/scene state is the actual game.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p=await browser.newPage({viewport:{width:914,height:503},isMobile:true,hasTouch:true,offline:true});
  p.setDefaultTimeout(110000);const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
    const log=[];let u=null;
    const synth={
      getVoices:()=>[{lang:'zh-CN',localService:true}],addEventListener(){},removeEventListener(){},
      get speaking(){return !!u;},get pending(){return false;},paused:false,
      pause(){this.paused=true;},resume(){this.paused=false;},
      speak(x){if(!x.text.trim())return;u=x;log.push([x.text,x.volume]);queueMicrotask(()=>x.onstart?.());},
      cancel(){u=null;},finish(){const x=u;u=null;x?.onend?.();},
    };
    Object.defineProperty(window,'speechSynthesis',{value:synth});
    window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
    window.__spoken=log;
    localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:.5,viewScale:.5,shadows:false,
      reflections:'off',clouds:false,timeMode:'fixed',timeOfDay:11,weather:'clear',voiceAnnounce:true,passengerRate:0,controlMode:'touch'}));
  });
  const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
  url.search='debug';await p.goto(url.href);
  await p.locator('.mm-nav button').filter({hasText:'城市漫游'}).tap();
  await p.waitForFunction(()=>window.__bussim?.explore?.state?.platformPA&&!document.querySelector('#loading'));
  const found=await p.evaluate(()=>{
    const {explore:G,renderer}=window.__bussim;renderer.setAnimationLoop(null);
    const T=G.traffic;G.traffic.buses.length=0;
    const options=(stop)=>stop.lines.map(id=>G.city.lines[id]).flatMap(line=>{
      if(line.loop||line.type==='night')return [];
      for(const rev of [false,true]){
        const g=T._routeGeo(line.id,rev),i=g.stopAt.findIndex(s=>s.stopId===stop.id);
        if(i>0&&i<g.stopAt.length-1)return [{line,rev,g,i}];
      }
      return [];
    });
    const stop=G.city.stops.find(s=>s.lines.length>=3&&options(s).length>=2);
    if(!stop)throw Error('No common services at a boarding stop');
    G.setBusWait(null);Object.assign(G.player,{x:stop.x,z:stop.z,y:stop.y??0,v:0});
    const ctx={passengers:G.passengers,weather:'clear',timeOfDay:11,grip:1};
    const arrivals=options(stop).slice(0,2).map(({line,rev,g,i})=>{
      const s=g.stopAt[i],b=T._addBus(line,rev,s.s-3);
      Object.assign(b,{s:s.s-3,v:0,stopIdx:i,_skipChecked:s.stopId,_skip:false});
      T._placeBus(b);T._paxSys=G.passengers;
      for(let frame=0;frame<12&&b.state==='drive';frame++)T._updateBus(b,.05,ctx);
      if(b.state!=='dwell'||!b._paVisit)throw Error('Bus did not call at the actual stop');
      return b;
    });
    let [a,b]=arrivals;
    // Place one vehicle a little farther behind along the same berth, preserving the real stop visit.
    const gap=11, {x,z}=G.player, q=b.doorWorldPos(0), dd=Math.hypot(x-q.x,z-q.z) || 1;
    b.x+=(q.x-x)/dd*gap; b.z+=(q.z-z)/dd*gap;
    const d=b=>Math.hypot(b.doorWorldPos(0).x-G.player.x,b.doorWorldPos(0).z-G.player.z);
    if(d(a)>d(b))[a,b]=[b,a];
    const pa=G.state.platformPA;
    window.fixture={G,a,b,pa};pa.update(.25);
    return {stop:stop.name,a:a.line.name,b:b.line.name,ut:window.__spoken.slice(),wait:G.busWait,
      destA:G.city.stops[a.geo.stopAt.at(-1).stopId].name,destB:G.city.stops[b.geo.stopAt.at(-1).stopId].name};
  });
  assert.equal(found.wait,null);assert.equal(found.ut.length,1);assert(found.ut[0][0].includes(found.a));
  assert(found.ut[0][0].includes(found.destA));assert.match(found.ut[0][0],/车辆进站，请注意安全.*有序上车/);
  const results=await p.evaluate(()=>{
    const {G,a,b,pa}=window.fixture;pa.update(.8);
    const firstCount=window.__spoken.length;
    speechSynthesis.finish();pa.update(.2);pa.update(.6);
    const count=window.__spoken.length;
    Object.assign(G.player,{x:G.player.x+65});
    pa.update(.2);
    return {firstCount,count,stopped:!speechSynthesis.speaking,ut:window.__spoken.slice()};
  });
  assert.equal(results.firstCount,1);assert.equal(results.count,2);assert(results.stopped);
  assert(results.ut[1][0].includes(found.b));assert(results.ut[1][0].includes(found.destB));
  assert(results.ut[1][1]<results.ut[0][1]);
  assert.deepEqual(errors,[]);
  console.log('PASS mobile city roam at',found.stop,':',found.a,'then',found.b,', no wait registration, no overlapping calls; browser speech API instrumented.');
}finally{await browser.close();}
