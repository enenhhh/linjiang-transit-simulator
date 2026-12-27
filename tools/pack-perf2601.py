"""Offline, provenance-checked release ZIP. No publication or source edits.
python3 tools/pack-perf2601.py SOURCE_DIR ORIGINAL_2401_ZIP TESTED_FINAL_HTML OUTPUT_NEW_ZIP
"""
import argparse,hashlib,json,sys,zipfile,os
from pathlib import Path,PurePosixPath
from datetime import datetime,timezone
p=argparse.ArgumentParser()
for n in ('source','original','tested_html','output'):p.add_argument(n,type=Path)
a=p.parse_args()
for key in ('source','original','tested_html','output'):setattr(a,key,getattr(a,key).resolve())
def sha(b):return hashlib.sha256(b).hexdigest()
if sha(a.original.read_bytes())!='6dbc98c767659633648d6bd635bb63834d9776b1b581646b324d9c9093145293':sys.exit('Unexpected original 2401 archive.')
if a.output.exists() or a.output.is_relative_to(a.source):sys.exit('Choose a new destination outside the source tree.')
if json.loads((a.source/'package.json').read_text())['version']!='2026.1226.1':sys.exit('Unexpected package version.')
expected_html=sha(a.tested_html.read_bytes())
if sha((a.source/'dist_single/index.html').read_bytes())!=expected_html:sys.exit('Refusing untested offline build.')
skip={'.git','node_modules','__pycache__','dist','release','.env','.DS_Store'}
def safe(k):return not k.is_absolute() and '..' not in k.parts and not any(s in skip or s.startswith('.env.') or s.endswith(('.pyc','.tmp')) for s in k.parts) and not k.as_posix().startswith('tests/artifacts/')
with zipfile.ZipFile(a.original) as z:original={i.filename for i in z.infolist() if not i.is_dir()}
files={f.relative_to(a.source).as_posix():f for f in a.source.rglob('*') if f.is_file() and not f.is_symlink() and safe(PurePosixPath(f.relative_to(a.source).as_posix()))}
missing=original-files.keys()
if missing:sys.exit('Missing original files: '+str(sorted(missing)[:12]))
a.output.parent.mkdir(parents=True,exist_ok=True)
tmp=a.output.with_suffix('.partial.zip')
if tmp.exists():sys.exit('Previous partial ZIP exists; choose a fresh destination.')
with zipfile.ZipFile(tmp,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
 for name,f in sorted(files.items()):
  info=zipfile.ZipInfo(name,(2026,12,26,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16
  z.writestr(info,f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=6)
with zipfile.ZipFile(tmp) as z:
 assert z.testzip() is None
 assert set(z.namelist())==set(files)
 assert sha(z.read('dist_single/index.html'))==expected_html
 # Verify every original path, including nested historical evidence ZIPs, not
 # just the playable entry or .js files; exact byte re-read verifies storage.
 for name,f in files.items():
  if sha(z.read(name))!=sha(f.read_bytes()):raise RuntimeError('Content mismatch: '+name)
os.replace(tmp,a.output)
print(json.dumps(dict(createdUTC=datetime.now(timezone.utc).isoformat(),originalEntries=len(original),releaseEntries=len(files),htmlSHA256=expected_html,zipSHA256=sha(a.output.read_bytes()).lower(),zipBytes=a.output.stat().st_size),ensure_ascii=False,indent=2))
