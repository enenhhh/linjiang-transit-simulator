// Real browser touch/keyboard events bind the production input module. No
// simulated time advances until the deliberately injected debt is consumed.
// The test isolates response from full-city GPU scheduling.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const tmp=mkdtempSync(join(tmpdir(),'lj-input-3113-'));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--allow-file-access-from-files','--disable-dev-shm-usage']});
try {
 const p=await browser.newPage({viewport:{width:640,height:480},hasTouch:true,isMobile:true});
 const cdp=await p.context().newCDPSession(p);
 writeFileSync(join(tmp,'fixture.html'),'<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{touch-action:none;margin:0}div{position:absolute;touch-action:none;background:#ddd}#wheel{left:20px;top:20px;width:160px;height:160px}#throttle{left:220px;top:20px;width:70px;height:200px}#brake{left:320px;top:20px;width:70px;height:200px}#gear{left:420px;top:20px;width:80px;height:70px}</style><div id="wheel"></div><div id="throttle"></div><div id="brake"></div><div id="gear"></div>');
 await p.goto(pathToFileURL(join(tmp,'fixture.html')).href);
 const urls=['input.js','sim_tick_clock.js'].map(x=>new URL('../src/'+x,import.meta.url).href);
 await p.evaluate(async ([i,c])=>{const {Input}=await import(i),{SimTickClock,SIM_DT}=await import(c);window.input=new Input(window,{});window.clock=new SimTickClock();window.dt=SIM_DT;input.bindWheel(document.getElementById('wheel'));input.bindPedal(document.getElementById('throttle'),'throttle');input.bindPedal(document.getElementById('brake'),'brake');input.bindButton(document.getElementById('gear'),'gear','N');},urls);
 const touch=async(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 const tick=()=>p.evaluate(()=>{let first;clock.advance(0,d=>{const s=input.update(d);first??={throttle:s.throttle,brake:s.brake,steer:s.steer,gear:s.gear};});return {first,debt:clock.pendingSeconds,ticks:clock.lastSteps}});
 for (const debt of [1,5]) {
  await p.evaluate(d=>{input.releaseControls();input.shift('D',true);clock.pendingSeconds=d;},debt);
  await touch('touchStart',255,28);
  const t=await tick();assert(t.first.throttle>.2&&t.ticks===6&&t.debt>debt-.101);
  await touch('touchEnd');
  await p.evaluate(()=>input.releaseControls());
  await touch('touchStart',355,28);
  const b=await tick();assert(b.first.brake>.2);
  await touch('touchEnd');await p.evaluate(()=>input.releaseControls());
  await touch('touchStart',100,27);await touch('touchMove',173,100);
  const steer=await tick();assert(steer.first.steer>.05);
  await touch('touchEnd');
  await touch('touchStart',460,45);const gear=await p.evaluate(()=>input.state.gear);assert.equal(gear,'N');await touch('touchEnd');
  console.log('touch',JSON.stringify({debt,throttle:t,brake:b,steering:steer,gear}));
 }
 await p.evaluate(()=>{input.releaseControls();clock.pendingSeconds=5;});
 await p.keyboard.down('KeyW');await p.keyboard.down('KeyD');const keys=await tick();assert(keys.first.throttle>0&&keys.first.steer>0);await p.keyboard.up('KeyW');await p.keyboard.up('KeyD');
 await p.evaluate(()=>{input.releaseControls();clock.pendingSeconds=5;const buttons=Array.from({length:17},()=>({pressed:false,value:0}));buttons[6]={pressed:true,value:.6};buttons[7]={pressed:true,value:.8};Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[{connected:true,id:'test Standard',axes:[.8,0,0,0],buttons}]});input.pollPad();});
 const pad=await tick();assert(pad.first.throttle>.2&&pad.first.brake>.15&&pad.first.steer>0);await p.evaluate(()=>{input.pad=null;input.releaseControls()});
 const released=await p.evaluate(()=>({throttle:input.state.throttle,brake:input.state.brake,steer:input.state.steer,keys:input.keys.size}));assert.deepEqual(released,{throttle:0,brake:0,steer:0,keys:0});
 console.log('keyboard',JSON.stringify(keys),'standard gamepad API fixture',JSON.stringify(pad),'released',JSON.stringify(released));console.log('PASS: all controls apply on first pending tick, no backlog queue');
} finally {await browser.close();rmSync(tmp,{recursive:true,force:true});}
