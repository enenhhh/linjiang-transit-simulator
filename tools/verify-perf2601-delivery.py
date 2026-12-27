"""Independently rebuild a new release FROM THE DISTRIBUTED ZIP in a NEW directory.
Usage: python3 tools/verify-perf2601-delivery.py FULL_SOURCE.zip TESTED.html NEW_SOURCE_DIR NEW_RECEIPT.json
Supply a directory located under the locally installed locked dependencies. No installs/network.
The two files are never modified; extracted source (including original dist_single) is retained.
"""
import os,json,hashlib,sys,time,zipfile,subprocess,shutil,datetime,stat
from pathlib import Path, PurePosixPath
def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for chunk in iter(lambda:f.read(262144),b''):h.update(chunk)
    return h.hexdigest()
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
zfile,real,checkout,receipt=map(lambda p:Path(p).resolve(),sys.argv[1:5])
assert zfile.is_file() and real.is_file() and not checkout.exists() and not receipt.exists()
assert not receipt.is_relative_to(checkout) and checkout.parent.is_dir()
receipt.parent.mkdir(parents=True,exist_ok=True)
log=receipt.with_suffix('.build.log');assert not log.exists()
info={'started':now(),'sourceZipSHA256':digest(zfile),'testedHTMLSHA256':digest(real),'method':'fresh standalone source ZIP; canonical npm run build:single; original dist_single moved aside before building; no downloads'}
def save(): receipt.write_text(json.dumps(info,ensure_ascii=False,indent=2)+'\n')
try:
    with zipfile.ZipFile(zfile) as z:
        assert z.testzip() is None
        seen=set()
        for e in z.infolist():
            p=PurePosixPath(e.filename)
            assert not p.is_absolute() and '..' not in p.parts and not any(k in p.parts for k in ('.git','node_modules','.env'))
            assert p.as_posix() not in seen and not stat.S_ISLNK(e.external_attr>>16)
            seen.add(p.as_posix())
        assert {'package.json','package-lock.json','dist_single/index.html','src/main.js'}<=seen
        checkout.mkdir()
        z.extractall(checkout)
    info['fileCount']=len(seen)
    original=checkout/'dist_single/index.html';assert digest(original)==info['testedHTMLSHA256']
    # Do not allow an apparently working rebuild to inherit the embedded game.
    # Preserve it for inspection instead of deleting it.
    held=checkout.parent/(checkout.name+'-original-dist')
    assert not held.exists()
    os.replace(original.parent,held)
    assert not original.exists()
    pkg=json.loads((checkout/'package.json').read_text());lock=json.loads((checkout/'package-lock.json').read_text())
    assert pkg['version']==lock['version']=='2026.1226.1'
    npm=shutil.which('npm');assert npm
    start=time.monotonic()
    with log.open('x') as f:
        proc=subprocess.run([npm,'run','build:single'],cwd=checkout,stdout=f,stderr=subprocess.STDOUT,env={**os.environ,'npm_config_offline':'true','npm_config_audit':'false','npm_config_fund':'false'},timeout=600)
    info['buildSeconds']=round(time.monotonic()-start,3);info['code']=proc.returncode;assert proc.returncode==0
    info['rebuiltSHA256']=digest(original);info['byteIdentical']=info['rebuiltSHA256']==info['testedHTMLSHA256'];assert info['byteIdentical']
    info['bytes']=original.stat().st_size;info['status']='verified'
except BaseException as e:
    info['status']='unverified-or-failed';info['error']=repr(e);raise
finally:
    info['finished']=now();save()
print(json.dumps(info,ensure_ascii=False))
