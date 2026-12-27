import subprocess,concurrent.futures,pathlib,json,os,time
D=pathlib.Path('../results');(D/'logs').mkdir(exist_ok=True)
names='driving-1909 driving-1910 driving-1911 driving-controls driving-door-guards driving-observer driving-start human-brake-cue human-clock bus-moving-gap bus-short-physical-slot compact-signal-witness late-stop-live road-102-reservations road-102-short-link road-102-stopped-recenter road-bridge road-bus-exit-crosswalk road-diverging-sweeps road-driver-deck road-horn-crosswalk road-lane-kinematics road-light-start road-merge-courtesy road-paused-merge road-queued-turn-guards road-queued-turn road-queued-weave road-rolling-clearance roundabout-bus-queue roundabout-guards turn-crosswalk turn-reference bike-slot-clearance right-turn-certificates short-arc-observed-occupancy short-storage-guard skew-line-clearance intersection-throughput stopped-transit-site long-uturn occupied-lane-hook ambient-seam-uturn'.split()
def run(test):
 cmd=['node','tests/'+test.split()[0]+'.mjs']+test.split()[1:]
 start=time.time()
 with (D/'logs'/(test.split()[0]+'.log')).open('w') as f:
  try:rc=subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT,timeout=570).returncode
  except subprocess.TimeoutExpired:rc='timeout'
 print(rc,test,round(time.time()-start,1),flush=True)
 return dict(cmd=' '.join(cmd),rc=rc)
with concurrent.futures.ThreadPoolExecutor(2) as ex:
 out=list(ex.map(run,['follow15 . ../results/follow.json','threshold15','berth-events15','loop14 . ../results/loop.json','bend-walk-j13 . ../results/bends.json']+[x+'.test' for x in names]))
(D/'regression.json').write_text(json.dumps(out,indent=2))
