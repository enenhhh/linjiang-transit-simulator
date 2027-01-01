// Same-speed force response and worst-compatible band headroom at 44.1 kHz.
import assert from 'node:assert/strict';import {build} from 'esbuild';import {chromium} from 'playwright';import {resolve} from 'node:path';import {mkdirSync,writeFileSync} from 'node:fs';
const root=resolve(new URL('..',import.meta.url).pathname),out=resolve(process.env.OUT||'test-results/bus-v3');mkdirSync(out,{recursive:true});
const {outputFiles}=await build({absWorkingDir:root,write:false,bundle:true,format:'iife',globalName:'V',logLevel:'silent',stdin:{resolveDir:root,contents:"export {BusV3Voice} from './src/bus_v3_audio.js';export {BUS_V3_PROFILES} from './src/bus_v3_profiles.js';export {BUS_TYPES} from './src/vehicles.js';export {BusAudio} from './src/audio.js';"}});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
try{
 const page=await b.newPage({offline:true});await page.route('http://localhost:8130/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));await page.goto('http://localhost:8130/');await page.addScriptTag({content:outputFiles[0].text});
 const keys=await page.evaluate(()=>Object.keys(V.BUS_V3_PROFILES)),rows=[];
 for(const key of keys){
  const r=await page.evaluate(async key=>{
   const fs=44100,sec=8,c=new OfflineAudioContext(2,sec*fs,fs),T=V.BUS_TYPES[key],p=V.BUS_V3_PROFILES[key],m=c.createChannelMerger(2),e=c.createGain(),a=c.createGain();e.connect(m,0,0);a.connect(m,0,1);m.connect(c.destination);
   let rnd=12343;const white=c.createBuffer(1,fs*2,fs),d=white.getChannelData(0);for(let j=0;j<d.length;j++)d[j]=((rnd=Math.imul(rnd,1664525)+1013904223>>>0)/4294967296)*2-1;
   const voice=new V.BusV3Voice(c,key,'cue',{engine:e,ambient:a,white});const dt=.04;
   for(let i=0;i<sec/dt;i++){const t=i*dt,v=t<6?9.5:T.maxSpeed,force=t<2?.22:t<4?.92:t<6?0:1,recovery=t>=5&&t<6?.65:0;voice.update({bus:true,ready:true,inside:true,speed:v,motorRpm:v*p.ratio*60/(2*Math.PI*T.wheelRadius),driveForce:force*T.maxDriveForce,maxDriveForce:T.maxDriveForce,regen:recovery,brakePressure:0,brakeForce:0},t,true);}
   const buf=await c.startRendering(),x=buf.getChannelData(0),y=buf.getChannelData(1),windows={light:[1.2,1.95],heavy:[3.2,3.95],coast:[4.65,4.95],regen:[5.55,5.95],max:[6.9,7.95]},rms={};let peak=0;
   for(const [key,[lo,hi]] of Object.entries(windows)){let m=0,n=0,b=0;for(let i=lo*fs|0;i<hi*fs;i++){m+=x[i]**2;b+=y[i]**2;n++;}rms[key]={motor:Math.sqrt(m/n),ambient:Math.sqrt(b/n)}}
   for(let i=0;i<x.length;i++){assertFinite(x[i]+y[i]);peak=Math.max(peak,Math.abs(x[i]+y[i]));}function assertFinite(x){if(!Number.isFinite(x))throw Error('NaN');}
   return {key,rate:fs,peak,rms,heavyLightDb:20*Math.log10(rms.heavy.motor/rms.light.motor),coastVsHeavyDb:20*Math.log10(rms.coast.motor/rms.heavy.motor)};
  },key);console.log(JSON.stringify(r));assert(r.peak<1&&r.heavyLightDb>3&&r.coastVsHeavyDb< -9);rows.push(r);
 }
 writeFileSync(out+'/same-speed-headroom.json',JSON.stringify(rows,null,2));console.log('PASS 11 models 44.1kHz');
}finally{await b.close()}
