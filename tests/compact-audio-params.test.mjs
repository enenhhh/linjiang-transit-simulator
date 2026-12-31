import assert from 'node:assert/strict';
import {COMPACT_SOUND_KEY,compactDriveParams,compactRpm} from '../src/compact_bus_sound.js';
import {CITY_ELECTRIC_6M as T} from '../src/city_electric_6m.js';
assert.equal(T.drive,'evM');assert.equal(T.soundProfile,COMPACT_SOUND_KEY);assert.equal(T.wheelRadius,.3835);
const table=[];
for(const kmh of [0,3,5,10,15,20,25,40,69]){
 const speed=kmh/3.6,rpm=compactRpm(speed);
 const pull=compactDriveParams({speed,motorRpm:rpm,motorLoad:.8,ready:true}),free=compactDriveParams({speed,motorRpm:rpm,motorLoad:0}),regen=compactDriveParams({speed,motorRpm:rpm,motorLoad:-.6,regen:.6});
 assert.equal(pull.base,regen.base,'regeneration does not change mechanical speed');
 assert(pull.base>=18&&pull.carrier>=2850&&pull.carrier<=3700);
 assert(Math.abs(pull.rpm-Math.abs(speed)/(T.wheelRadius)*(T.gearRatio||12)*60/(2*Math.PI))<1e-9);
 assert.equal(compactDriveParams({speed,motorRpm:rpm,motorLoad:.8,ready:false}).level,0);
 if(kmh===0){assert.equal(pull.level,0);assert.equal(pull.warningLevel,0);}
 else{assert(pull.level>free.level);assert(regen.level>free.level);}
 if(kmh>=25)assert.equal(pull.warningLevel,0);
 if(kmh>=3&&kmh<=15)assert(pull.warningLevel>0);
 table.push({kmh,rpm,base:pull.base,traction:pull.level,coast:free.level,recup:regen.level,warning:pull.warningLevel});
}
console.log(JSON.stringify(table,null,2));console.log('PASS physical wheel speed, traction/coast/recuperation, low-speed warning and no power/idle');
