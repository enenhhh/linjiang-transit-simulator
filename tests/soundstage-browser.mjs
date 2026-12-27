// CHROMIUM_PATH=/tmp/chromium node tests/soundstage-browser.mjs
// Render the live graph in Chromium, not a mocked AudioParam graph. OfflineAudioContext
// starts suspended; only override the state getter while scheduling at sample zero.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const {outputFiles} = await build({
  absWorkingDir: root, write: false, bundle: true, format: 'iife', globalName: 'Sound',
  stdin: {resolveDir: root, contents: "export { BusAudio, Announcer } from './src/audio.js'; export { MetroAudio } from './src/metro/drive_audio.js'"},
});
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
try {
  const page = await browser.newPage();
  await page.context().setOffline(true);
  await page.addScriptTag({content: outputFiles[0].text});
  const samples = await page.evaluate(async () => {
    async function render(setup) {
      // Identical noise buffers for comparisons (this page contains no game or application state).
      let seed = 123;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const c = new OfflineAudioContext(2, 44100 * 1.25, 44100);
      Object.defineProperty(c,'state',{value:'running',configurable:true});
      const a = new Sound.BusAudio();
      a.ctx = c; a._build();
      const result = setup(a);
      delete c.state;
      const buf = await c.startRendering();
      const rms = [0,1].map(i => {
        const tail = buf.getChannelData(i).subarray(44100);
        return +Math.sqrt(tail.reduce((s,v)=>s + v*v,0) / tail.length).toFixed(7);
      });
      return {rms, result};
    }
    const values = {};
    values.idle = await render(a => { a.update({inside:false}); a.setMetroAmbience({k:0}); });
    values.hiss = await render(a => {
      let n=0; a.playBrakeHiss=()=>n++;
      for(const v of [1.5,1,.7,.4,.24,.17,.13,.09,.07,.04,0,.1,.04,0,0]) a.update({bus:true, speed:v});
      return n;
    });
    values.hissReset = await render(a => {
      let n=0; a.playBrakeHiss=()=>n++;
      a.update({bus:true,speed:3}); a.update({inside:false});
      a.update({bus:true,speed:0}); return n;
    });
    values.normal = await render(a => {a.update({speed:8,bus:true,motorLoad:.65});});
    values.rough = await render(a => {a.update({speed:8,bus:true,motorLoad:.65,rough:true});});
    values.openAir = await render(a => {new Sound.MetroAudio(a).update({v:18,inside:true});});
    values.tunnel = await render(a => {new Sound.MetroAudio(a).update({v:18,inside:true,tunnel:true});});
    values.farTrain = await render(a => {new Sound.MetroAudio(a).update({v:18,k:0,inside:false,tunnel:true});});
    const scene = { mode:'onFoot', listener:{x:0,z:0,h:0}, hour:12, buses:[{x:5,z:0,v:12,len:12,acc:1}] };
    values.left = await render(a => a.updateScene(.1,scene));
    values.right = await render(a => a.updateScene(.1,{...scene,heading:Math.PI}));
    values.cabin = await render(a => a.updateScene(.1,{...scene,cabin:true}));
    values.ambientMute = await render(a => { a.updateScene(.1,scene); a.setEnabled('ambient',false); });
    values.masterMute = await render(a => {
      a.updateScene(.1,scene); a.update({speed:12,bus:true,motorLoad:.8});
      a.playHorn(true); a.setMaster(0);
    });
    values.sceneExit = await render(a => { a.updateScene(.1,scene); a.clearScene(); });
    values.keep = await render(a => {
      const buses = Array.from({length:35}, (_,i)=>({id:i,x:i+1,z:0,v:10}));
      const occupied = buses[0];
      for (let i=0;i<50;i++) {
        a.updateScene(.1,{...scene,buses,occupied});
        buses.reverse();
      }
      return a.street.voices.map(v=>v.bus.id).sort();
    });
    values.land = await render(a => {
      const player = {x:0,z:0,v:1.25,phase:0};
      let bursts = 0;
      a._burst = () => bursts++;
      const step = () => a.updateScene(.08,{...scene,walker:player});
      step(); player.x += .75; player.phase += Math.PI; step();
      const walk = bursts; player.phase += Math.PI; step();
      const blocked = bursts; player.phase += Math.PI; player.x += 1.5;
      a.updateScene(.08,{...scene,mode:'busPassenger'});
      return [walk,blocked,bursts];
    });
    values.duck = await render(a => {a.update({speed:8,bus:true,motorLoad:.65}); a.setNarration(true);});
    values.railRelease = await render(a => {
      const m = new Sound.MetroAudio(a);
      let n = 0; m.airRelease=()=>n++;
      for(const brake of [.6,.38,.27,.22,.12,.07,.02,.03,0]) m.update({v:.3, brake});
      return n;
    });
    return values;
  });
  console.log(JSON.stringify(samples));
  assert.deepEqual(samples.idle.rms,[0,0]);
  assert.equal(samples.hiss.result,1);
  assert.equal(samples.hissReset.result,0);
  assert(samples.rough.rms[0]>samples.normal.rms[0]);
  assert(samples.tunnel.rms[0]>samples.openAir.rms[0]);
  assert(samples.farTrain.rms[0] < .00001);
  assert(samples.left.rms[0] > 1.8 * samples.left.rms[1]);
  assert(samples.right.rms[1] > 1.8 * samples.right.rms[0]);
  assert(samples.cabin.rms[0] < samples.left.rms[0] * .5);
  assert(samples.duck.rms[0] < samples.normal.rms[0] * .6);
  for(const key of ['ambientMute','masterMute','sceneExit']) assert.deepEqual(samples[key].rms,[0,0]);
  assert.deepEqual(samples.keep.result,[1,2,3]);
  assert.deepEqual(samples.land.result,[2,2,2]);
  assert.equal(samples.railRelease.result,1);
} finally { await browser.close(); }
