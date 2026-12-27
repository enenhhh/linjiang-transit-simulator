"""Make a bounded, offline evidence ZIP from explicit local results only.
python3 tools/pack-perf2601-evidence.py EVIDENCE_ROOT NEW_ZIP FILE_OR_MEASUREMENT_DIR...
Does not read nonselected directories, archive binaries of rejected releases,
browser profiles, session data, or credentials. Values/numbers/images unchanged.
"""
from pathlib import Path
import sys, re, zipfile, os, hashlib, json
root=Path(sys.argv[1]).resolve(); output=Path(sys.argv[2]).resolve(); names=sys.argv[3:]
assert names and not output.exists() and not output.is_relative_to(root)
exts={'.json','.jsonl','.tsv','.md','.log','.txt','.csv','.png','.jpg','.svg','.html','.sha256','.py','.mjs','.sh','.patch'}
skip={'node_modules','.git','src','dist','dist_single','test-results','__pycache__','Default','.cache','Cache','inputs','run-2401','run-2601'}
sources={}
for name in names:
    a=(root/name).resolve()
    if not a.is_relative_to(root) or a==root or not a.exists():raise ValueError('Must select an existing proper receipt path: '+name)
    # Reject any directory tree containing build/source fixtures; callers may
    # select specific result files from a parent instead.
    files=[a] if a.is_file() else [x for x in a.rglob('*') if x.is_file()]
    for f in files:
        k=f.relative_to(root)
        if f.is_symlink() or f.suffix.lower() not in exts or set(k.parts)&skip or any(p.startswith(('.', 'candidate-', 'router-r1-variant','router-r2-variant')) for p in k.parts):continue
        if (f.suffix=='.html' and f.name not in {'实测结果.html','实际游戏与客流.html','report.html'}) or f.stat().st_size>45*1024**2:continue
        sources[k.as_posix()]=f
texttypes=exts-{'.png','.jpg'}
if not sources:sys.exit('No selected evidence to pack.')
def H(b):return hashlib.sha256(b).hexdigest()
manifest=[];output.parent.mkdir(parents=True,exist_ok=True)
tmp=output.with_name(output.name+'.partial');assert not tmp.exists()
with zipfile.ZipFile(tmp,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for k,f in sorted(sources.items()):
        raw=f.read_bytes(); b=raw
        if f.suffix.lower() in texttypes:
            # Preserve all timing/actor hashes/device data. Replace private
            # machine-specific path prefixes ONLY in the exported copy.
            s=raw.decode('utf-8',errors='strict')
            # Use stable relative prefixes for the captured project/runner.
            s=s.replace(str(root.parent)+'/','PROJECT/').replace(str(root.parent),'PROJECT')
            s=s.replace('file://PROJECT/','file:///PROJECT/')
            workspace=str(root.parent.parent);home=str(Path.home())
            if workspace!='/':s=s.replace(workspace+'/', 'WORKSPACE/')
            if home!='/':s=s.replace(home+'/', 'HOME/')
            s=re.sub(r'/tmp/(?:playwright[-_][\w.-]+|chrome[-_][\w.-]+)', 'TEMP/BROWSER',s)
            b=s.encode()
        z.writestr(k,b)
        manifest.append(dict(file=k,sourceSHA256=H(raw),deliveredSHA256=H(b),bytes=len(b),machinePrefixesRemoved=raw!=b))
    z.writestr('收录清单.json',json.dumps({'method':'仅遮去私有运行环境的绝对路径；原始数值、图片与日志次序不变。测试工具随完整源码一起交付。','files':manifest},ensure_ascii=False,indent=1))
with zipfile.ZipFile(tmp) as z:
    assert z.testzip() is None
    for row in manifest:assert H(z.read(row['file']))==row['deliveredSHA256']
os.replace(tmp,output);print(json.dumps({'files':len(manifest),'sanitizedPathPrefixesIn':sum(x['machinePrefixesRemoved'] for x in manifest),'zipBytes':output.stat().st_size,'zipSHA256':H(output.read_bytes())}))
