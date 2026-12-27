// Semantic equality of original and candidate 48h real OD simulation,
// ignoring ONLY memory/timing and internal implementation counters.
import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const [a,b]=process.argv.slice(2).map(p=>JSON.parse(fs.readFileSync(p,'utf8')));assert(a&&b);
function publicState(x){return{scenario:x.scenario,hours:x.hours.map(({elapsedSec,heapMiB,heap,queueKeys,runs,...rest})=>rest),day:x.day,dayReports:x.dayReports,short:x.short,long:x.long};}
function canon(v){if(Array.isArray(v))return v.map(canon);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])]));return v;}
const A=canon(publicState(a)),B=canon(publicState(b));assert.equal(A.hours.length,B.hours.length);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function summarize(x){return {version:x.sourceVersion,simHours:x.hours.length,wallSeconds:x.totalWallSec,firstHeapMiB:x.hours[0].heapMiB,lastHeapMiB:x.hours.at(-1).heapMiB,peakHeapMiB:Math.max(...x.hours.map(v=>v.heapMiB)),peakWaiting:x.peakWait,dayBoardings:x.dayReports.map(v=>v.boardings),dayFinalWaiting:x.dayReports.map(v=>v.counts.waiting),denied:x.day.denied,simHash:hash(canon(publicState(x)))};}
const equal=JSON.stringify(A)===JSON.stringify(B);console.log(JSON.stringify({equal,before:summarize(a),after:summarize(b),unequalHours:A.hours.filter((o,i)=>JSON.stringify(o)!==JSON.stringify(B.hours[i])).map(o=>o.h)},null,2));if(!equal)process.exitCode=1;
