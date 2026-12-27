// Usage: node tools/ai-poster.mjs && node tools/ai-poster-png.mjs
// Uses Chromium and the system Chinese fonts, no network assets.
import { chromium } from 'playwright';
import fs from 'node:fs';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--disable-gpu','--disable-dev-shm-usage']});
try {
  const page=await browser.newPage({viewport:{width:1200,height:1600},deviceScaleFactor:2,offline:true});
  await page.setContent('<style>body{margin:0}svg{display:block}</style>'+fs.readFileSync(process.argv[2]||'ai-poster.svg','utf8'));
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:process.argv[3]||'ai-poster.png'});
} finally {await browser.close()}
