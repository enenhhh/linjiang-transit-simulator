"""Re-decode actual paired game canvas PNGs. No photo generation, color
adjustment, resizing, screenshots of a screenshot or browser readback.
Run after the actual capture: python3 tools/check-perf2601-pixels.py report.json ...
"""
import json,sys,hashlib
from pathlib import Path
from PIL import Image,ImageChops
rows=[];ok=True
for f0 in sys.argv[1:]:
 f=Path(f0).resolve();r=json.loads(f.read_text());aa=bool(r['config'].get('sameBuildAA'));seen=set()
 for pair in r['comparisons']:
  s=pair['scene'];q=pair['round'];key=(s,q);assert key not in seen;seen.add(key)
  A,B=([v for v in r['runs'] if v['round']==q and v['scene']==s and v['id']==k][0] for k in ['before','after'])
  def load(a):
   p=(f.parent/a['image']).resolve();assert p.is_relative_to(f.parent);v=p.read_bytes()
   assert hashlib.sha256(v).hexdigest()==a['imageSha256']
   i=Image.open(p).convert('RGBA');assert list(i.size)==a['state']['renderSize'];return i
  a,b=load(A),load(B);assert a.size==b.size
  alphaA=a.getchannel('A').getextrema();alphaB=b.getchannel('A').getextrema()
  rgba=ImageChops.difference(a,b);bands=rgba.split()
  pixels=lambda im:im.width*im.height-im.histogram()[0]
  rgbChanged=pixels(ImageChops.lighter(ImageChops.lighter(bands[0],bands[1]),bands[2]))
  alphaChanged=pixels(bands[3]);n=a.width*a.height
  passed=rgbChanged==pair['visual']['changed'] and alphaChanged==0 and (aa or rgbChanged==0)
  seenRow={'scene':s,'round':q,'report':f.parent.name,'pixels':n,'decodedRGBChanged':rgbChanged,'decodedAlphaChanged':alphaChanged,'rangeAlphaBefore':alphaA,'rangeAlphaAfter':alphaB,'sameNativeRGBA':rgbChanged==0 and alphaChanged==0,'expectedAAChange':aa,'pass':passed}
  rows.append(seenRow);ok=ok and passed
 complete=len(seen)==r['config']['rounds']*len(r['config']['scenes']);ok=ok and complete
 if not complete:rows.append({'report':f.parent.name,'error':'partial campaign; some planned frames did not complete'})
print(json.dumps({'allPassed':ok,'pairs':rows},indent=2));sys.exit(0 if ok else 1)
