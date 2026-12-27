import assert from 'node:assert/strict'
import {rebind,keysFor,codeOf} from '../../src/keymap.js'
import {DriveInput} from '../../src/metro/drive_input.js'
import {Scoring,dockState} from '../../src/scoring.js'

const b={}
for(const id of ['bus:frontDoor','metro:doorL'])assert.ok(rebind(b,id,'KeyJ').ok)
assert.equal(codeOf('bus','frontDoor',b),'KeyJ')
assert.equal(codeOf('metro','doorL',b),'KeyJ')
for (const key of ['Equal','Minus','NumpadAdd','NumpadSubtract'])assert.equal(rebind(b,'bus:frontDoor',key).ok,false)
assert.equal(rebind(b,'metro:doorL','Space').ok,false)
assert.equal(keysFor('metro',{'metro:doorL':'Space'}).Space,'eb')
assert.equal(codeOf('metro','doorL',b),'KeyJ')

const sc=new Scoring('normal')
assert.deepEqual([1,2,3].map(()=>{sc.tick(.05);return sc.collision(3)}),[true,false,false])
assert.deepEqual([sc.score,sc.satisfaction],[95,95])
sc.tick(2)
assert.equal(sc.collision(3),true)
assert.deepEqual([sc.score,sc.satisfaction],[90,90])
const dock=lateral=>dockState({routeS:0,stopS:0,lateral,laneIdx:1,lanes:2,busLength:12,difficulty:'normal',speed:0}).ok
assert.deepEqual([-3,0,3].map(dock),[false,true,false])

globalThis.window=new EventTarget()
Object.defineProperty(globalThis.navigator,'getGamepads',{value:()=>{throw new DOMException('disabled','SecurityError')},configurable:true})
const di=new DriveInput(window,()=>{})
di.update(.05)
di.pollPause()
di.dispose()
console.log('PASS: bindings, collision cooldown, stop tolerance, gamepad access denied')
