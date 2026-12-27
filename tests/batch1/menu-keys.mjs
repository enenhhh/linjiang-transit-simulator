// 只用真实键盘 Tab / Enter 与菜单交互，记录每一步实际取得焦点的元素。
import {open} from './browse.mjs'
const {p,record,close,evaluate:E,wait,shot}=await open('menu-keys',{width:1280,height:720,settings:{lineId:0,weather:'rain',difficulty:'normal',timeOfDay:17}})
const key=k=>p.keyboard.press(k)
const read=()=>E(()=>{const el=document.activeElement,g=__bussim.game;return {active:el.tagName,cls:el.className,text:el.innerText?.slice(0,25),inSettings:!!el.closest('.mm-set'),settings:!!document.querySelector('.mm-set'),home:!!document.querySelector('.mm-home'),launched:!!g,paused:g?.paused}})
try{
 record('quickCard',await E(()=>document.querySelector('.mm-quick')?.innerText))
 const path=[]
 for(let i=0;i<25;i++){await key('Tab');const r=await read();path.push(r);if(r.text?.includes('设置')&&r.active==='BUTTON')break}
 record('path',path)
 if(!path.at(-1).text?.includes('设置'))throw Error('找不到设置按钮')
 await key('Enter');record('opened',await read())
 const after=[]
 for (const dir of ['Tab','Shift+Tab'])for(let n=0;n<28;n++){await key(dir);const r=await read();after.push(r.inSettings)}
 record('inside',after.every(Boolean));await key('Escape');record('closed',await read())
}finally{await close()}
