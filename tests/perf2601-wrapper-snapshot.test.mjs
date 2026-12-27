// Reproduce editing a stage manager after start. A new script must not change
// the rest of a shell stage which already has a captured source & $0/$1.
import {promises as fs} from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import assert from 'node:assert/strict';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'perf-stage-wrapper-')),file=path.join(dir,'stage.sh');const body='echo READY\nread -r echoGate\ncase "$1" in\noriginal) echo "$0 / $echoGate";;\nesac\n';
try{await fs.writeFile(file,body);const original=await fs.readFile(file,'utf8'),p=spawn('bash',['-c',original,file,'original'],{stdio:['pipe','pipe','pipe']});
 let stdout='',stderr='';p.stderr.on('data',b=>stderr+=String(b));let unblock;
 const gate=new Promise(r=>unblock=r);p.stdout.on('data',b=>{stdout+=String(b);if(stdout.includes('READY'))unblock()});const status=new Promise((r,j)=>{p.on('error',j);p.on('close',c=>r(c))});
 await gate;await fs.writeFile(file,';;\nmalformed later revision\n');p.stdin.end('PASS\n');assert.equal(await status,0);assert(stdout.includes(file+' / PASS'));assert.equal(stderr,'');console.log('PASS: immutable shell/body/arguments unaffected by concurrent edit.');
}finally{await fs.unlink(file);await fs.rmdir(dir);}
