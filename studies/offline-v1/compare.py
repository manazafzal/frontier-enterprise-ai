"""Score a development prediction ledger. Routing is a counterfactual replay."""
import json
import random
import statistics
import sys
from pathlib import Path

folder = Path(sys.argv[1])
def read(name):
    return [json.loads(line) for line in (folder / name).read_text().splitlines()]

labels, scores = read('labels.jsonl'), read('scores.jsonl')
header, *lm = read('localArm.log')
ids = [r['id'] for r in labels]
if len(set(ids)) != 60 or ids != [r['id'] for r in scores] or ids != [r['case_id'] for r in lm]:
    raise ValueError('missing, duplicate or misordered input')
word = ['A' if r['word']>=.5 else 'B' for r in scores]
local = [r['proposed_label'] for r in lm]
band = {i for i,r in enumerate(scores) if abs(r['word']-.5)<=.1}
random_set = set(random.Random(42).sample(range(len(ids)), len(band)))
elapsed = [r['latency_ms'] for r in lm]
print('full cold seconds',header['cold_seconds'],'warm median, p95 ms',statistics.median(elapsed[1:]),
      sorted(elapsed[1:])[55], 'peak KiB',max(r['peak_kib'] for r in lm))
def report(name, predictions, calls=()):
    for group in ['all','standard','priority']:
        indexes = [i for i,r in enumerate(labels) if group=='all' or r['group']==group]
        pairs = [(labels[i]['truth'], predictions[i]) for i in indexes]
        missing = sum(p is None for y,p in pairs)
        print(name, group, dict(n=len(pairs), correct=sum(y==p for y,p in pairs), misses=pairs.count(('A','B')),
              false_alarms=pairs.count(('B','A')), pending=missing, pending_alerts=pairs.count(('A',None)),
              overflow=max(0,missing-len(pairs)//10), calls=len(set(indexes)&set(calls)),
              model_ms=round(sum(elapsed[i] for i in indexes if i in calls))))
for arm in ('majority','alert','rule','char','permuted','word'):
    report(arm,['A' if r[arm]>=.5 else 'B' for r in scores])
report('qwen',local,range(60))
for name, calls in [('random',random_set),('routed',band),('defer',band)]:
    pred = word.copy()
    for i in sorted(calls):
        pred[i] = None if name=='defer' and word[i]!=local[i] else local[i]
        print('trace',name,ids[i],word[i],local[i],pred[i],labels[i]['truth'])
    report(name,pred,calls)
