// 真正的离线乘坐入口；取游戏运行中的车内贴图，不用测试数据替换车、站、时钟。
// CHROMIUM_PATH=/path/to/chromium node tests/bus-pis-browser.mjs [dist_single/index.html] [输出目录]
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import {writeFileSync,mkdirSync} from 'node:fs';
const say=console.log, env=process.env, path=resolve(process.argv[2] || 'dist_single/index.html');
const out=resolve(process.argv[3] || 'tests/artifacts/bus-pis');
mkdirSync(out,{recursive:true});
const seed = 365102, lineName = "102路";
const S = { rev: 11, quality: "medium", resolution: 1, viewScale: 0.75, shadowQuality: "off", shadows: false, reflections: "static", clouds: true, trafficDensity: 1, maxBuses: 36, passengerRate: 1, showFps: true, timeOfDay: 8, timeMode: "fixed", weather: "clear" };
  const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || void 0, args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist", "--enable-precise-memory-info", "--disable-dev-shm-usage", "--disable-accelerated-2d-canvas"] });
  try {
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, offline: true, deviceScaleFactor: 1, locale: "zh-CN", timezoneId: "Asia/Shanghai" });
    page.setDefaultTimeout(15e4);
    const errors = [], extern = [];
    page.on("pageerror", (e) => {
      errors.push(String(e));
      say("error", e);
    });
    page.on("console", (m) => {
      if (m.type() === "error" || m.text().startsWith("QA:")) say(m.text().slice(0, 500));
    });
    page.on("request", (r2) => {
      if (/^https?:/.test(r2.url())) extern.push(r2.url());
    });
    await page.addInitScript(({ S: S2, seed: seed2 }) => {
      localStorage.setItem("bussim.settings.v1", JSON.stringify(S2));
      window.resetRnd = () => {
        let s = seed2 >>> 0;
        window.peekSeed = () => s;
        Math.random = () => {
          s = Math.imul(s, 1664525) + 1013904223 >>> 0;
          return s / 4294967296;
        };
      };
      window.resetRnd();
    }, { S, seed });
    const url = pathToFileURL(resolve(path));
    url.search = "debug";
    await page.goto(url.href);
    await page.waitForFunction(() => window.__bussim?.city && document.querySelector(".mm-quick"));
    const route = await page.evaluate(({ lineName: lineName2, seed: seed2 }) => {
      const a = window.__bussim;
      a.garage.stop();
      a.settings.driverSeed = seed2;
      const l = a.city.lines.find((l2) => l2.name === lineName2);
      return { id: l.id, first: l.stops[0], stops: l.stops.length };
    }, { lineName, seed });
    say("menu", lineName, route);
    await page.locator(".mm-item").filter({ hasText: "模拟乘坐" }).tap();
    await page.locator(".ride-line-open").tap();
    await page.locator(".ride-line-query").fill(lineName);
    await page.locator('.ride-line-option[data-line-id="' + route.id + '"]').tap();
    await page.getByLabel("上车站点", { exact: true }).selectOption(String(route.first));
    await page.getByRole("button", { name: "标准", exact: true }).tap();
    await page.locator(".ride-driver-details summary").tap();
    for (const name of ["加速 / 刹车", "变道意愿", "鸣笛意愿"]) await page.getByLabel(name, { exact: true }).selectOption("4");
    await page.evaluate(() => {
      window.resetRnd();
      const r2 = window.__bussim.renderer;
      window.setloop = r2.setAnimationLoop.bind(r2);
      r2.setAnimationLoop = (fn) => {
        if (!fn) return window.setloop(null);
        window.savedLoop = fn;
      };
    });
    await page.getByRole("button", { name: "开始乘坐" }).tap();
    say("launch ride");
    await page.waitForFunction(() => window.__bussim.explore?.rideBus && !document.querySelector("#loading") && window.savedLoop);

    const result=await page.evaluate(()=>{
      const a=window.__bussim,g=a.explore,b=g.rideBus;
      let boarded=false,approach=false,seen=[],last,film=[],taken=false;
      for(let i=0;i<2000;i++) {
        if (!boarded && g.mode==='onFoot' && b.state==='dwell' && b.doorT>=1 && b.stopIdx===0 && g.state.near?.bus!==b && b.dwell>1){
          const door=b.doorWorldPos(0),dx=door.x-g.player.x,dz=door.z-g.player.z,d=Math.max(.1,Math.hypot(dx,dz)),h=g.xcam.yaw;
          if(d>3.4){
            const x=(dz*Math.sin(h)-dx*Math.cos(h))/d,y=(dx*Math.sin(h)+dz*Math.cos(h))/d;
            g.input.move=()=>({x,y,mag:.7});approach=true;
          }else if(approach)delete g.input.move;
        }
        if(!boarded && g.mode==='onFoot' && b.state==='dwell' && b.doorT>=1 && g.state.near?.bus===b){
          if(approach)delete g.input.move;
          g.action('interact');
        }
        g.update(.1);
        if (g.passengers.player?.bus===b)boarded=true;
        const u=b.mesh?.userData,l=u?.cabinLed,s=u?.lcd?.state;
        const msg=JSON.stringify([g.mode,b.state,b.stopIdx,l?._cfg?.text,s?.next]);
        if(msg!==last) {seen.push([+g.time.toFixed(1),b.typeKey,JSON.parse(msg)]);last=msg;}
        if(boarded && l?.program?.mode==='run' && l._cfg?.label==='下一站' && s?.next && !taken){
          taken=true;
          film.push(['ride-led',l.canvas.toDataURL()],['ride-lcd',u.lcd.canvas.toDataURL()]);
          a.renderer.render(g.scene || a.scene,g.camera || a.camera);
          film.push(['in-car',a.renderer.domElement.toDataURL()]);
        }
        if(taken && l?._cfg?.label==='公益')break;
      }
      return {seen,boarded,film};
    });
    for(const [name,uri] of result.film)writeFileSync(join(out,name+'.png'),Buffer.from(uri.split(',')[1],'base64'));
    console.log(JSON.stringify(result.seen.slice(-20)));
    assert(result.boarded);
    assert(result.film.length);
    assert(result.seen.some(([,,[,state,,text,next]])=>next&&text?.includes(next)&&text.includes('The next stop is ')));
    assert.equal(errors.length,0);
    assert.equal(extern.length,0);
    console.log('离线 102 路进入、上车、真实下一站与车内屏一致。');
  } finally {await browser.close();}
