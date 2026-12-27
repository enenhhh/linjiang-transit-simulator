// 车内 LED/LCD 回归；用真实车型和轻量 Canvas 测刷新预算，不据此推算手机 GPU 帧率。
// RUN_CITY=1 时另扫实际城市的所有中英站名。
import assert from 'node:assert/strict';
import { BusCalendar, busClock, cabinCaption, CabinCycle, modernScreen, ledSpeed,
  CIVIC, CHARTER_LINE, CHARTER_PHONE, PROTECT, DANGER } from '../src/bus_pis.js';
import { BUS_TYPES, createBusMesh, disposeObject3D } from '../src/vehicles.js';
import { stopEnglish, _pinyinChars } from '../src/pinyin.js';

import { Game } from '../src/game.js';
const driver=Object.assign(Object.create(Game.prototype),{bus:{request:null},passengers:{bellStopOf:b=>b.request},simT:0});
assert.equal(driver.cabinBellNotice(0),false);
driver.bus.request=0;
driver.simT=8;
assert.equal(driver.cabinBellNotice(0),true);
driver.simT=11.99;
assert.equal(driver.cabinBellNotice(0),true);
driver.simT=12;
assert.equal(driver.cabinBellNotice(0),false);
assert.equal(driver.bus.request,0); // 没清除真实的下车请求
driver.simT=14;
assert.equal(driver.cabinBellNotice(0),false);
driver.bus.request=11;
assert.equal(driver.cabinBellNotice(11),true);
assert.equal(driver.cabinBellNotice(undefined),false);

const cal = new BusCalendar(new Date(2028,1,28,12));
assert.equal(busClock(12+34/60),'12:34');
assert.equal(busClock(0),'00:00');
assert.equal(busClock(23+59/60),'23:59');
for (const [hour, date] of [[23.999,'2028-02-28'],[.01,'2028-02-29'],[12.4,'2028-02-29'],[23.99,'2028-02-29'],[0,'2028-03-01']]) {
  // 同一帧先由手动驾驶再由车流系统传入同一模拟时钟，不能多算一天。
  for (let i=0; i<2; i++) assert.equal(cal.date(hour,true),date);
}
cal.date(23.99,false);
assert.equal(cal.date(.01,false),'2028-03-01');
assert.equal(stopEnglish('师范大学'),'Shifan University');
assert.equal(stopEnglish('科技大道听涛街口'),'Keji Ave / Tingtao St Intersection');
assert.equal(stopEnglish('新华路浣花东路口'),'Xinhua Rd / Huanhua East Rd Intersection');

const info={line:'1路',mode:'run',loop:false,cur:'',routeIndex:1,next:'西城地铁站',dest:'东城公交总站',bell:false,
  date:'2026-12-16',tod:12+34/60,weather:'clear',load:.41,routeStops:['西城公交总站','西城地铁站','西城大道安居街口','荷塘苑']};
const cycle=new CabinCycle();
assert.match(cycle.step(info,.1,false).text,/西城地铁站\s+The next stop is Xicheng Metro Station\./);
assert.equal(cycle.step(info,.1,true).text,CIVIC);
assert.equal(cycle.step({...info,bell:true},.1,false).label,'停车请求');
assert.equal(cycle.step({...info,mode:'arrive'},.1,false).label,'即将到站');
assert.equal(cycle.step({...info,mode:'doors'},.1,false).text,'车门即将关闭');
assert.equal(cycle.step(info,.1,false).label,'下一站');
const ad=cycle.step(info,.1,true).text;
assert(ad.includes(CHARTER_LINE) && ad.includes(CHARTER_PHONE) && !/\d{4}/.test(CHARTER_PHONE));
assert.equal(cycle.step(info,.1,true).label,'下一站');
assert.equal(cycle.step(info,.1,true).text,'2026-12-16 12:34');
assert.equal(cycle.step({...info,tod:12.75},.1,false).text,'2026-12-16 12:45');
assert.equal(cycle.step({...info,tod:0,date:'2026-12-17'},.1,false).text,'2026-12-17 00:00');
assert.equal(cycle.step({...info,dest:'西城公交总站',next:'荷塘苑'},.1,false).label,'下一站');
assert.equal(cycle.cursor,0);
assert.equal(cabinCaption(info,3).text,PROTECT);
assert.equal(cabinCaption(info,4).text,DANGER);
assert.equal(cabinCaption({...info,mode:'off'}).text,'非营运');
assert.equal(cabinCaption({...info,mode:'dropoff'}).label,'车辆到场');

const noop=()=>{}, gradient=()=>({addColorStop:noop});
const image=(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)});
const buffers=new Set();
globalThis.document={createElement(){
  const canvas={};
  const g = new Proxy({
    canvas, createLinearGradient:gradient,createRadialGradient:gradient,
    createImageData:image,measureText:t=>({width:String(t).length*14}),
    getImageData(x,y,w,h){const v=image(w,h);v.data.set([255,0,0,255,255,255,255,255]);return v;},
    putImageData(im){
      if(im.height!==64||![512,256].includes(im.width))return;
      buffers.add(im);
      canvas.first=Array.from(im.data.slice(0,12));
    },
    fillText(t){ if(canvas.height===192) (canvas.captions ||= new Set()).add(t); }
  },{get:(o,k)=>o[k]??noop});
  canvas.getContext=()=>g;return canvas;
}};
let n=0, ledOnly=0;
for(const type of Object.keys(BUS_TYPES)){
  const bus=createBusMesh(type,{lineName:'1路',color:0xea271e}), u=bus.userData;
  const led=u.cabinLed,lcd=u.lcd, modern=modernScreen(type);
  const full=type==='b12'||type==='e12';
  const dt=1/60, seconds=full ? 120 : 2;
  const lv=led.tex.version, cv=lcd?.tex.version;
  const labels=new Set();
  for(let t=0;t<seconds*60;t++){
    u.updateCabin(info,dt,true);
    assert(led.tex.offset.x>=0 && led.tex.offset.x*256<16);
    if(t===90){
      const phys=led._scrollX+256*led.tex.offset.x;
      assert(Math.abs(phys-ledSpeed(modern)*.74)<.001);
    }
    labels.add(led._cfg.label);
  }
  assert.equal(led._cfg.modern,modern);
  const rgb=led.canvas.first;
  assert.equal(rgb.slice(0,3).join()!==rgb.slice(8,11).join(),modern);
  assert((led.tex.version-lv)/seconds<=4.5);
  if(full) assert.deepEqual([...labels],['下一站','公益','包车','','提示','安全']);
  if(lcd){
    assert.equal(lcd.state.modern,modern);
    assert((lcd.tex.version-cv)/seconds<=20.5);
    if (full) {
      const strings=lcd.canvas.captions;
      assert(strings.has('Xicheng Metro Station') && strings.has(CHARTER_LINE) && strings.has('2026-12-16  12:34'));
    }
    const v=lcd.tex.version;
    for(let j=0;j<240;j++)u.updateCabin(info,dt,false);
    assert(lcd.tex.version-v<=17);
    u.updateCabin({...info,dest:'外环方向',loop:true,mode:'dwell',cur:'荷塘苑'},dt);
    assert(lcd.canvas.captions.has('外环方向') && lcd.canvas.captions.has('荷塘苑'));
    u.updateCabin({...info,dest:'内环方向',loop:true,mode:'dwell',cur:'荷塘苑'},dt);
    assert(lcd.canvas.captions.has('内环方向'));
    const hold=lcd.tex.version;
    for(let j=0;j<240;j++)u.updateCabin({...info,dest:'内环方向',loop:true,mode:'dwell',cur:'荷塘苑'},dt);
    assert.equal(lcd.tex.version,hold,'停站且时分不变，不能反复上传 LCD');
  } else {ledOnly++;assert(['b10','r10'].includes(type));}
  u.updateCabin({...info,mode:'off'},dt,true);
  assert.equal(led._cfg.text,'非营运');
  // 同一共享工作区交还给普通点阵时，光晕色不能留在相邻像素。
  u.setInnerDisplay('欢迎乘车');
  assert.deepEqual(led.canvas.first.slice(4,8),[8,6,4,255]);
  assert.equal(led.tex.repeat.x,1);
  assert.equal(led.tex.offset.x,0);
  disposeObject3D(bus);n++;
}
assert.equal(buffers.size,2);assert.equal(ledOnly,2);
console.log('PIS OK:',n,'车型；时钟、方向、优先提示、LED UV / 色彩、LCD 轮播及刷新预算。');
if(process.env.RUN_CITY){
  const {buildCitySteps}=await import('../src/city.js');
  const seq=buildCitySteps(undefined,true);let step;
  while(!(step=seq.next()).done);
  const stops=step.value.stops,names=new Set(stops.map(s=>s.name));
  for(const name of names){
    for(const c of name)if(/\p{Script=Han}/u.test(c))assert(_pinyinChars[c],name+'：'+c);
    const en=stopEnglish(name);
    assert(en&&!/\p{Script=Han}|undefined/u.test(en),name+'：'+en);
  }
  console.log('站名覆盖:',stops.length,'站台 /',names.size,'站名。');
}
