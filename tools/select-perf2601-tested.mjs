// Resolve only one of three known local candidate builds via an explicit,
// operator-reviewed fingerprint. Never execute commands or follow a path from
// the decision JSON. Failure blocks using the unapproved candidate.
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
const [root0,f1,receipt0]=process.argv.slice(2),root=fs.realpathSync(root0),receipt=path.resolve(receipt0);
assert(receipt.startsWith(root+path.sep)&&!fs.existsSync(receipt));
const read=p=>JSON.parse(fs.readFileSync(p)),dig=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const dec=read(path.join(root,'reviewed-build.json')),campaign=read(path.join(root,'campaign.json'));
const paths={F1:f1,F2:path.join(root,'bus-metro-triage/metro-shader-fallback/candidate/index.html'),F3:path.join(root,'env-recovery/candidate-env-build/index.html')};
assert(Object.hasOwn(paths,dec.selected));const file=fs.realpathSync(paths[dec.selected]);assert(/^[0-9a-f]{64}$/.test(dec.sha256)&&dec.sha256===dig(file));
assert.equal(dig(f1),campaign.candidateSHA256);
if(dec.selected==='F3'){
 const c=read(path.join(root,'env-recovery/conditional.json'));
 assert.equal(c.F3,dec.sha256);assert.equal(c.decision,'visual-state-pass-review-timing-before-release');
 for(const k of ['conditional-final-low','conditional-final-night']){
  const r=read(path.join(root,'env-recovery',k,'report.json'));
  assert(r.parityGate?.passed&&r.comparisons.length===4&&r.inputs[1].sha256===dec.sha256);
 }
}else if(dec.selected==='F2'){
 for(const k of ['bus-metro-triage/metro-shader-fallback/compare','bus-metro-triage/fallback-bus-interleaved']){
  const r=read(path.join(root,k,'report.json'));assert(r.parityGate?.passed&&r.inputs[1].sha256===dec.sha256);
 }
}
fs.writeFileSync(receipt,JSON.stringify({selected:dec.selected,sha256:dig(file),reason:dec.reason,selectedAt:dec.reviewedUTC,actualStageStart:new Date().toISOString()},null,2));
console.log(file);
