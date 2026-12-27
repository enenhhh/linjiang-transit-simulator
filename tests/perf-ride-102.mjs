// 通过真正的单文件界面进入 102 路，比较两版 CPU 更新及游戏状态，不测手机 FPS。
// 用法：node tests/perf-ride-102.mjs 上一版.html dist_single/index.html
// 只传可信的本游戏单文件；使用本机 Playwright Chromium 或指定 CHROMIUM_PATH。
// 每版使用独立浏览器，固定触屏分辨率、车流、驾驶风格、时段与随机序列。
// 轨迹、截图、统计存放于 tests/artifacts/replay-102。固定步长与渲染分离，
// 不能将 1000 除以模拟耗时视为帧率。另见 npm run test:perf 进行图形测试。
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { resolve, join } from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
const say = (...a) => console.log((new Date()).toISOString(), ...a);
const report = (k, p) => {
  writeFileSync(k + ".json", JSON.stringify(p));
};
const env = process.env;
const seed = 365102, lineName = "102路";
const S = { rev: 11, quality: "medium", resolution: 1, viewScale: 0.75, shadowQuality: "off", shadows: false, reflections: "static", clouds: true, trafficDensity: 1, maxBuses: 36, passengerRate: 1, showFps: true, timeOfDay: 8, timeMode: "fixed", weather: "clear" };
// 诊断时可设 NATURAL_RNG=1 观察普通游戏的随机漂移，PROBE=1 只跑前 601 步。
const natural = env.NATURAL_RNG === "1", probe = env.PROBE === "1";
const out = resolve("tests/artifacts/replay-102", natural ? "natural" : "controlled");
mkdirSync(out, { recursive: true });
const inputs = process.argv.slice(2);
if (!inputs.length) inputs.push("dist_single/index.html");
const summary = [];
const metric = (a, key) => {
  const values = a.map((p) => p[key]).filter(Number.isFinite).sort((x, y) => x - y);
  if (!values.length) return { n: 0 };
  const at = (x) => +values[Math.ceil(x * values.length) - 1].toFixed(2);
  return { n: values.length, avg: +(values.reduce((v, x) => v + x, 0) / values.length).toFixed(3), p50: at(0.5), p95: at(0.95), p99: at(0.99) };
};
const digest = (p) => createHash("sha256").update(JSON.stringify(p)).digest("hex");
for (const [index, version] of inputs.entries()) {
  const path = resolve(version);
  const key = join(out, "run-" + index);
  const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
  say("launch", key, hash);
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
    const init = await page.evaluate(() => {
      const a = window.__bussim, g2 = a.explore, t2 = g2.traffic, b2 = g2.rideBus, r2 = a.renderer, gl2 = r2.getContext(), ext = gl2.getExtension("WEBGL_debug_renderer_info");
      r2.setAnimationLoop = window.setloop;
      window.a = a;
      window.g = g2;
      window.t = t2;
      window.b = b2;
      window.r = r2;
      window.gl = gl2;
      window.savedLoopFn = window.savedLoop;
      return { line: g2.city.lines[b2.lineId].name, model: b2.typeKey, style: b2.driverStyle, eff: b2.efficiency, station: g2.busWait?.stopId, s: b2.s, time: g2.time, tod: g2.tod, touch: g2.touch, city: g2.city.lines.length, quality: g2.quality, gfx: g2.gfx, stats: t2.stats, density: t2.density, mobile: t2.mobileFactor, res: [gl2.drawingBufferWidth, gl2.drawingBufferHeight], gpu: ext && gl2.getParameter(ext.UNMASKED_RENDERER_WEBGL), render: r2.info.render, memory: r2.info.memory, heap: performance.memory.usedJSHeapSize, boot: a.bootT };
    });
    say("ready", JSON.stringify(init));
    const meta = { hash, key, seed, settings: S, version, chromium: browser.version(), lineName, route, init, errors, extern };
    report(key + "-init", meta);
    const result = await replay(page, key);
    if ((!result.done && (!probe || result.r.length !== 601)) || result.bad.length || !result.boarded || errors.length || extern.length) throw Error("未能离线跑完全程");
    const rows = result.r, late = rows.filter((p) => p.time >= 1200 && p.time < 1360);
    // 只把状态纳入指纹；耗时、内存和渲染资源数量单独查看。
    const fingerprint = { path: digest(rows.map((p) => [p.time, p.s, p.v, p.road, p.wx, p.wz, p.lco, p.lcStep, p.lcWait, p.waitsignal, p.cur, p.state, p.mode, p.cars, p.buses, p.peds, p.stop, p.doors])), samples: digest(result.samples.map(sample => natural ? sample.slice(0,7) : sample)), events: digest(result.events) };
    const stats = { hash, natural, probe, fingerprint, update: metric(rows, "all"), passengers: metric(rows, "pass"), minimap: metric(rows, "map"), lateUpdate: metric(late, "all"), latePassengers: metric(late, "pass") };
    summary.push(stats);
    console.log(stats);
    report(join(out, "summary"), summary);
    if (index && JSON.stringify(fingerprint) !== JSON.stringify(summary[0].fingerprint)) throw Error("状态指纹与首版不同，请对照轨迹/车辆/候车人/上下客事件");
    report(key + "-meta", meta);
    say("finished", key, errors, extern);
  } catch (e) {
    say("error", e);
    process.exitCode = 1;
    throw e;
  } finally {
    await browser.close();
  }
}
// 固定 0.1 秒逻辑步，分批执行；仍从站外步行到门边，正常触发交互上车。
async function replay(page, key) {
  const n = probe ? 601 : 15000, batch = 200, dt = .1;
  await page.evaluate(({natural,seed}) => {
    const tg = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    window.s1 = { ready: tg, flush: performance.now() - tg, entered: false, firstDwell: null, interact: null, initialStopName: g.city.stops[b.geo.stopAt[0].stopId].name, stopNames: b.geo.stopAt.map((p) => g.city.stops[p.stopId].name), events: [], bad: [], r: [], last: "", iniClock: g.time, startS: b.s, busId: b.id };
    const now = () => performance.now();
    const wrap = (o, k, key2) => {
      if (!o || !o[k]) return;
      const fn = o[k];
      o[k] = function(...args) {
        const ts = now();
        const v = fn.apply(this, args);
        if (s1.qq) s1.qq[key2] = now() - ts;
        return v;
      };
    };
    wrap(t, "update", "traffic");
    wrap(t, "_render", "sync");
    wrap(g.world, "update", "world");
    wrap(t, "_dispatchBuses", "dispatch");
    wrap(g.passengers, "update", "pass");
    // 渲染会按墙钟预算分批建模，Three 的 UUID 也调用全局 Math.random。
    // 只在测试中为地铁上下客单独给定相同的随机输入；不改变游戏源码和列车运算。
    // 整体随机序列仍保留为诊断数据，但不将其视作实际游戏状态的一部分。
    s1.renderRng = [];
    s1.atoSeed = g.metroOps._atoSeed;
    s1.metroRandom = seed;
    if (!natural) {
      const stepMetro = g.metroOps.update;
      const random = () => {
        s1.metroRandom = (Math.imul(s1.metroRandom, 1664525) + 1013904223) >>> 0;
        return s1.metroRandom / 4294967296;
      };
      g.metroOps.update = function(...args) {
        const savedRandom = Math.random;
        Math.random = random;
        try { return stepMetro.apply(this, args); }
        finally { Math.random = savedRandom; }
      };
    }
    wrap(g.metroOps, "update", "metro");
    wrap(g.hud, "drawMap", "map");
    wrap(g.world, "syncDepotVisuals", "depot");
  },{natural,seed});
  for (let i = 0; i < n; i += batch) {
    const outcome = await page.evaluate(({ dt: dt2, count }) => {
      const q2 = s1, o = [];
      for (let j = 0; j < count; j++) {
        if (!s1.boarded && g.mode === "onFoot" && b.state === "dwell" && b.doorT >= 1 && b.stopIdx === 0 && g.state.near?.bus !== b && b.dwell > 1) {
          const door = b.doorWorldPos(0), dx = door.x - g.player.x, dz = door.z - g.player.z, d = Math.max(0.1, Math.hypot(dx, dz)), h = g.xcam.yaw;
          if (d > 3.4) {
            const x = (dz * Math.sin(h) - dx * Math.cos(h)) / d, y = (dx * Math.sin(h) + dz * Math.cos(h)) / d;
            g.input.move = () => ({ x, y, mag: 0.7 });
            q2.approach = (q2.approach || 0) + 1;
          } else if (q2.approach) delete g.input.move;
        }
        if (!q2.boarded && g.mode === "onFoot" && b.state === "dwell" && b.doorT >= 1 && g.state.near?.bus === b) {
          if (q2.approach) delete g.input.move;
          g.action("interact");
          if (g.mode === "busPassenger") {
            s1.interact = g.time;
            s1.entered = true;
          }
        }
        const trace = { time: g.time, heap: performance.memory.usedJSHeapSize, waitsignal: !!b._waitingSignal, lcWait: b._lcWait, lcStep: b.laneStep, lco: b.laneOffset, road: b.roadEdge, wx: b.x, wz: b.z };
        q2.qq = trace;
        const t0 = performance.now();
        g.update(dt2);
        trace.all = performance.now() - t0;
        q2.qq = null;
        if (!q2.boarded && g.passengers.player?.bus === b) q2.boarded = g.time;
        const id = [g.mode, b.state, b.stopIdx, b.curStop, b.opsPhase].join(" ");
        if (id !== q2.last) {
          q2.last = id;
          q2.events.push([+g.time.toFixed(2), id, +b.s.toFixed(2), +b.v.toFixed(2)]);
          o.push(q2.events.at(-1));
        }
        if (!Number.isFinite(b.x + b.z + b.s + b.v) || g.paused || gl.isContextLost()) q2.bad.push([g.time, b.s, g.paused, gl.isContextLost()]);
        if (!q2.samples) q2.samples = [];
        if (q2.r.length % 300 === 0 || b.stopIdx === b.geo.stopAt.length - 1 && b.state === "dwell" && b.doorT === 1) {
          const ps = g.passengers;
          // 每 300 步检查双精度的高低位，涵盖车流、行人、全城候车队列和地铁。
          let lo = 2166136261, hi = 0;
          const add = (v) => {
            lo = Math.imul((lo ^ (v | 0)) >>> 0, 16777619);
            hi = Math.imul(hi + (v | 0) >>> 0, 2246822519);
          };
          const x = new Float64Array(1), ints = new Uint32Array(x.buffer);
          const val = (v) => {
            x[0] = v;
            add(ints[0]);
            add(ints[1]);
          };
          for (const list of ps.waiting) for (const p of list) {
            add(p.seed);
            add(p.dest);
            val(p.wait);
            val(p.patience);
            val(p.x);
            val(p.y);
            val(p.z);
            val(p.h);
            val(p.phase);
            add(p.state.charCodeAt(0));
          }
          const pax = [lo,hi];
          const vehicle = (v) => {
            val(v.x);
            val(v.z);
            val(v.v);
            val(v.d);
            val(v.a);
            val(v.h);
            val(v.s);
            val(v.load);
            add(v.stopIdx);
          };
          for (const arr of [t.cars,t.buses,t.bikes,t.peds]) for (const v of arr) vehicle(v);
          const road = [lo,hi];
          for (const v of g.metroOps.trains) vehicle(v);
          q2.samples.push([q2.r.length, ps.totalWaiting(), ps._nid, pax, road, JSON.stringify(ps.stats), JSON.stringify(t.stats), [lo,hi], q2.atoSeed, q2.metroRandom]);
          q2.renderRng.push(window.peekSeed());
        }
        q2.r.push({ ...trace, s: b.s, v: b.v, cur: b.stopIdx, state: b.state, mode: g.mode, cars: t.cars.length, buses: t.buses.length, peds: t.peds.length, resources: [r.info.memory.geometries, r.info.memory.textures], stop: b.curStop, doors: b.doorT });
        if (b.stopIdx === b.geo.stopAt.length - 1 && b.state === "dwell" && b.doorT === 1) {
          q2.done = true;
          break;
        }
      }
      return { t: g.time, s: b.s, v: b.v, n: q2.r.length, entered: q2.entered, boarded: q2.boarded, wrong: q2.bad.length, events: o, ms: q2.r.slice(-count).reduce((a, b2) => a + b2.all, 0), done: q2.done };
    }, { dt, count: Math.min(n - i, batch) });
    if (!i) say("stopAt", JSON.stringify(await page.evaluate(() => b.geo.stopAt.map((v) => [v.s, g.city.stops[v.stopId].name]))));
    say("batch", JSON.stringify(outcome));
    if (i === 0 || outcome.done || Math.floor(i / batch) % 10 === 9) {
      const status = await page.evaluate(() => {
        const t0 = performance.now();
        r.render(g.scene, g.camera);
        const t1 = performance.now();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        return { name: g.mode, s: b.s, render: t1 - t0, flush: performance.now() - t1, ...r.info.render, ...r.info.memory };
      });
      say("render frame", JSON.stringify(status));
      await page.screenshot({ path: key + "-" + i + ".png", timeout: 25e3 });
    }
    if (outcome.done || outcome.wrong || !outcome.entered && outcome.t > 55) break;
  }
  const q = await page.evaluate(() => s1);
  report(key + "-ride", q);
  say("ride", JSON.stringify({ length: q.r.length, enter: q.interact, boarded: q.boarded, stops: q.stopNames, events: q.events, ms: q.r.reduce((a, b2) => a + b2.all, 0) }));
  return q;
}
