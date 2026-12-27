// 从项目根目录运行。默认逐个启动浏览器用例，--check 仅读取同一构建的已有测量值。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
const dir=process.env.RESULTS_DIR||'review-results'
const sha=createHash('sha256').update(fs.readFileSync('dist_single/index.html')).digest('hex')
function read(name,script=name){
 if(!process.argv.includes('--check')){
  execFileSync(process.execPath,['tests/batch1/'+script+'.mjs'],{stdio:'inherit'})
 }
 const log=JSON.parse(fs.readFileSync(path.join(dir,name,'measure.json'),'utf8'))
 assert.equal(log.sha256,sha)
 assert.deepEqual(log.pageErrors,[])
 return log.results
}
const t=read('touch-hit')
assert.equal(t['480camera'].latest.target,'camera')
assert.equal(t['480more'].open,true)
assert.equal(t['568more'].open,true)
assert.equal(t['568right'].indicator,'right')
assert.equal(t['568rightControl'].indicator,'off')
assert.ok(t.pedalBefore>0)
assert.deepEqual([t.pedalBlur,t.pedalPause,t.pedalReleased],[0,0,0])
for(const w of [480,568,640,740,844]){
 const r=t['cab'+w]
 assert.deepEqual(r.misses,[])
 assert.equal(r.overlap,false,'cab '+w)
 assert.deepEqual(r.hit,[true,true])
}
const b=read('bus','bus-browser')
assert.equal(b.hornAgain.horn,false)
assert.equal(b.hornAgain.hornKeys,0)
assert.equal(b.pauseAfterFC.handbrake,b.paused.handbrake)
assert.equal(b.pauseAfterFC.cam,b.paused.cam)
assert.ok(b.escapeSettings.paused&&!b.escapeSettings.settings)
assert.deepEqual(b.docking.results.map(x=>x.dockOk),[true,false,false,false,false,false])
assert.equal(b.docking.docked,null)
const ped=b.pedestrianGreen
assert.ok(ped.before.walk.walk&&ped.after.kind==='ped'&&ped.after.score<ped.before.score)
assert.doesNotMatch(ped.after.toasts,/行人闯红灯/)
assert.match(b.emptySession,/暂不评级/)
assert.match(b.emptySession,/准点率\s+-/)
assert.match(b.roundDuration,/1 分 0 秒/)
const m=read('metro','metro-browser')
assert.equal(m.fast.n,5)
assert.ok(m.reselected.tag.includes('普通车')&&m.reselected.n===20&&m['metro-initial'].stops===21)
assert.ok(m['Escape-up'].paused&&m['F1-up'].help&&m['h-down'].horn&&!m['h-up'].horn)
assert.ok(m['touch-while-paused'].touch&&m['touch-after-resume'].touch)
assert.match(m.pauseKeys,/J \/ E/)
assert.match(m['help-keys'].help,/J \/ E/)
assert.deepEqual(m.actualJQ,[['doorL',true],['doorL',false]])
const e=read('explore','explore-browser')
assert.equal(e.lastDeparture.tableLast,82440)
assert.equal(e.lastDeparture.next,null)
assert(!e.lastDeparture.plans.some(p=>p.first?.lineId===0 && p.first.fromStopId===0))
assert.match(e.lastDeparture.visibleText,/N1/)
assert.ok(e.pressGInPhone.phone&&e.pressGInPhone.mode==='onFoot')
assert.ok(!e.escapeFrame.settingsOpen&&e.escapeFrame.paused&&e.escapeFrame.pausePanel)
for(const r of [m,e])assert.deepEqual(r.padPause.slice(0,4).map(x=>x.paused),[false,true,true,false])
const k=read('menu-keys')
assert.ok(k.inside&&k.opened.inSettings&&!k.closed.settings&&!k.closed.launched&&k.closed.home)
console.log('PASS: touch, bus, metro, explore, keyboard focus',sha)
