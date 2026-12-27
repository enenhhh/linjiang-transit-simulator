// CHROMIUM_PATH=/tmp/chromium BUSSIM_HTML=/path/to/release.html node tests/gameplay-stamp-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
url.search='debug';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true,offline:true});
  p.setDefaultTimeout(120_000);
  const failures=[];
  p.on('pageerror',e=>failures.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))failures.push(r.url());});
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'low',resolution:.55,shadows:false,reflections:'off',clouds:false,controlMode:'touch',voiceAnnounce:false,
  })));
  await p.goto(url.href);
  const check=async(name,modal=false)=>{
    const result=await p.evaluate(()=>{
      const stamp=document.querySelector('#lj-stamp'), d=document.querySelector('dialog:modal');
      const s=getComputedStyle(stamp), r=stamp.getBoundingClientRect();
      const active=[...document.querySelectorAll('button, .touch.pedals [data-a]')].filter(x=>{
        const t=x.getBoundingClientRect(), a=getComputedStyle(x);
        const l=Math.max(t.left,r.left), rgt=Math.min(t.right,r.right);
        const top=Math.max(t.top,r.top), bot=Math.min(t.bottom,r.bottom);
        if(x.id==='lj-intro'||!x.checkVisibility()||a.pointerEvents==='none'||rgt<l+.5||bot<top+.5) return false;
        // 搜索结果列表可滚动；在视口外或被不透明页脚裁掉的条目不算遮挡。
        return x.contains(document.elementFromPoint((l+rgt)/2,(top+bot)/2));
      }).map(x=>x.textContent.trim().slice(0,30)||x.dataset.a);
      return {text:stamp.textContent,version:document.querySelector('meta[name=application-version]').content,
        visibility:s.visibility, position:s.position,pointer:s.pointerEvents, b:innerHeight-r.bottom,q:innerWidth-r.right,
        duplicate:document.querySelectorAll('#lj-stamp,.mm-build').length, pseudo:d&&getComputedStyle(d,'::after').content,
        active};
    });
    assert.match(result.text,new RegExp('^'+result.version+'(?: [A-Za-z0-9]+)?$'));
    assert.equal(result.duplicate,1);assert.equal(result.position,'fixed');assert.equal(result.pointer,'none');
    assert(result.b>=1.95&&result.q>=3.95);
    if(modal) {
      assert.equal(result.visibility,'hidden');
      assert.equal(JSON.parse(result.pseudo),result.text);
    } else assert.equal(result.visibility,'visible');
    assert.deepEqual(result.active,[],name+' overlaps '+result.active);
    console.log(name, JSON.stringify(result));
    return result.text;
  };
  await check('opening');
  await p.locator('.mm-quick .gbtn.primary').waitFor({state:'visible'});
  const label=await check('menu');
  // This is the game's own map-spawn modal, not a test overlay.
  await p.locator('.mm-spawn-entry').tap();
  await p.locator('dialog:modal').waitFor({state:'visible'});
  assert.equal(await check('spawn map',true),label);
  await p.keyboard.press('Escape');
  await p.locator('dialog:modal').waitFor({state:'detached'});
  await p.locator('.mm-quick .gbtn.primary').tap();
  await p.waitForFunction(()=>window.__bussim?.game&&!document.querySelector('#loading'));
  await p.evaluate(()=>window.__bussim.renderer.setAnimationLoop(null));
  for(const [w,h]of [[844,390],[667,320],[568,275],[1366,768]]) {
    await p.setViewportSize({width:w,height:h});
    assert.equal(await check('drive '+w+'x'+h),label);
  }
  assert.deepEqual(failures,[]);
  if(process.env.STAMP_SHOT) {
    await p.setViewportSize({width:844,height:390});
    await p.evaluate(()=>window.__bussim.game.frame());
    await p.screenshot({path:process.env.STAMP_SHOT});
  }
} finally {await browser.close();}
