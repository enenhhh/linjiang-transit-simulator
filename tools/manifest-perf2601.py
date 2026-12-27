"""Actual changed file list + invariants between an unpacked 2401 and 2601.
No network, commands or discovery outside the two supplied projects.
"""
import argparse,hashlib,json,sys
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument("baseline",type=Path);p.add_argument("candidate",type=Path);p.add_argument("output",type=Path);args=p.parse_args()
def h(path):
 d=hashlib.sha256()
 with path.open("rb") as f:
  for b in iter(lambda:f.read(2**18),b""):d.update(b)
 return d.hexdigest()
def inventory(root):
 skip={'.git','node_modules','dist','dist_single','release','__pycache__'}
 return {k.as_posix():h(f) for f in root.rglob('*') if f.is_file() and not f.is_symlink() and (k:=f.relative_to(root)).parts[0] not in skip and not any(x in skip for x in k.parts[:-1]) and not k.as_posix().startswith("tests/artifacts/")}
A=inventory(args.baseline);B=inventory(args.candidate)
changes=[dict(path=k,beforeSHA256=A.get(k),afterSHA256=B.get(k),status="added" if k not in A else ("removed" if k not in B else "changed")) for k in sorted(set(A)|set(B)) if A.get(k)!=B.get(k)]
protected=['src/settings.js','src/gfx.js','src/city.js','src/baked_net.js','src/sim_tick_clock.js','src/signals.js','src/signal_geometry.js','src/flow_network.js','src/bus_depot_ops.js','src/metro/train.js','src/tram/ops.js']
protected+=sorted(k for k in A if k.startswith('src/baked/'))
audit=[dict(path=k,original=A.get(k),release=B.get(k),identical=k in A and A.get(k)==B.get(k)) for k in protected]
# This is a source-scope guarantee, not an assertion that an unchanged config
# proves a dynamic scene stayed identical. Runtime checks complement it.
bad=[a['path'] for a in audit if not a['identical']]
res={'baselineVersion':json.loads((args.baseline/'package.json').read_text())['version'],'releaseVersion':json.loads((args.candidate/'package.json').read_text())['version'],'parentCount':len(A),'candidateCount':len(B),'changed':changes,'scopeProtectedFiles':audit,'unchangedProtected':not bad,'separateRuntimeValidationRequired':True}
args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(res,ensure_ascii=False,indent=2))
print(json.dumps({'originalFiles':len(A),'releaseFiles':len(B),'changed':len(changes),'protectedFiles':len(audit),'violations':bad}));sys.exit(bool(bad))
