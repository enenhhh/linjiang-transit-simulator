// Rebuild against the same recorded siting decisions as the paired benchmark.
// For changed city or route data, use npm run build:single instead.
import {build} from 'vite';
import config from '../vite.config.single.js';
import fs from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const raw=fs.readFileSync(process.argv[2],'utf8');
assert.equal(JSON.parse(raw).seed,20261029);
config.plugins[0]={name:'paired-plan',load(id){
  if(resolve(id)===resolve('src/startup_plan.js'))
    return 'export const STARTUP_PLAN = JSON.parse('+JSON.stringify(raw)+');';
}};
await build({...config,configFile:false});
