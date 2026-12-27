import { chromium } from 'playwright';
import path from 'node:path';
const Q = process.argv[2] || 'medium', MOBILE = process.argv[3] === 'mobile';
const url = 'file://' + path.resolve('dist_single/index.html') + '?debug';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] });
const ctx = await browser.newContext(MOBILE ? { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1366, height: 768 } });
const page = await ctx.newPage();
await page.addInitScript((q) => { try { const k = Object.keys(localStorage).find(k => /bussim/.test(k)); } catch (e) {} window.__Q = q; }, Q);
await page.goto(url);
await page.waitForFunction(() => !!(window.__bussim && window.__bussim.city && document.querySelector('.mm-home')), null, { timeout: 240000 });
await page.evaluate((q) => { const b = window.__bussim; if (q !== 'default') b.settings.quality = q; b.ui.closeMenu(); return b.start({ lineId: b.city.lines[0].id, busType: 'b12', difficulty: 'normal', weather: 'clear', timeMode: 'fixed', timeOfDay: 8 }); }, Q);
await page.waitForFunction(() => !!(window.__bussim.game && window.__bussim.game.world), null, { timeout: 240000 });
await page.waitForTimeout(6000);
const r = await page.evaluate(() => {
  const b = window.__bussim, g = b.game, by = {}, mem = {}; let total = 0, vis = 0; const geos = new Set();
  g.scene.traverse(o => {
    if (!o.isMesh && !o.isPoints && !o.isLine) return; const ge = o.geometry; if (!ge) return;
    const n = (ge.index ? ge.index.count : ge.attributes.position ? ge.attributes.position.count : 0) / 3 * (o.isInstancedMesh ? o.count : 1);
    let p = o, chain = []; while (p && p !== g.scene) { chain.unshift(p.name || p.type); p = p.parent; }
    let visible = true; for (let q = o; q; q = q.parent) if (!q.visible) { visible = false; break; }
    const key = chain.slice(0, 3).join('/').replace(/[0-9,_-]+/g, '#');
    const e = by[key] || (by[key] = { tris: 0, visTris: 0, meshes: 0, bytes: 0 }); e.tris += n; e.meshes++; if (visible) e.visTris += n; total += n; if (visible) vis += n;
    if (!geos.has(ge)) { geos.add(ge); let bytes = 0; for (const k in ge.attributes) bytes += ge.attributes[k].array.byteLength; if (ge.index) bytes += ge.index.array.byteLength; e.bytes += bytes; }
  });
  const kids = g.world.root.children.filter(o => o.isMesh).map(o => { const ge = o.geometry; let bytes = 0; for (const k in ge.attributes) bytes += ge.attributes[k].array.byteLength; if (ge.index) bytes += ge.index.array.byteLength; return { n: Math.round((ge.index ? ge.index.count : ge.attributes.position.count) / 3 / 1000), mb: +(bytes / 1048576).toFixed(1), name: o.name, mat: (o.material && (o.material.name || o.material.type)) || '', map: !!(o.material && o.material.map), vis: o.visible, ro: o.renderOrder, ud: Object.keys(o.userData || {}).join(',') }; }).sort((a, b) => b.n - a.n).slice(0, 14);
  const info = b.renderer.info;
  return { kids, quality: g.quality, near: g.world.nearRadius(), gfx: { near: g.world.gfx?.near, viewDist: g.world.gfx?.viewDist, trees: g.world.gfx?.trees, px: g.world.gfx?.px }, total: Math.round(total), visible: Math.round(vis), drawTris: info.render.triangles, calls: info.render.calls, geometries: info.memory.geometries, textures: info.memory.textures, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
    top: Object.entries(by).sort((a, b) => b[1].tris - a[1].tris).slice(0, 14).map(([k, v]) => `${k}: ${Math.round(v.tris / 1000)}k tris (${Math.round(v.visTris / 1000)}k vis), ${v.meshes} meshes, ${(v.bytes / 1048576).toFixed(1)} MB`) };
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
