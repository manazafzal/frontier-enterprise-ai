"""Development only. PolyAI Banking77 CC BY 4.0 at revision 57ec275d8078af65b7731c2a98be812d844a6d6b."""
import csv
import hashlib
import json
import pickle
import re
import resource
import sys
import time
from pathlib import Path

import numpy as np
from scipy.sparse.csgraph import connected_components
from sklearn.calibration import calibration_curve
from sklearn.feature_extraction.text import TfidfVectorizer, CountVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import make_pipeline

root = Path(__file__).resolve().parents[2] / 'evidence'
history = []
for path in ['phase4/model-benchmark/results.json', 'fresh-release-gate-repeat/repeat-results.json']:
    history.extend(json.loads((root / path).read_text())['cases'])
policy = {r['category']: (r['slice'], r['expected']) for r in history}
source, output = map(Path, sys.argv[1:])
expected = 'b06e26ac675513959a63135f11b94ea7786ed02da65db93a5650d8838cbc664b'
assert hashlib.sha256(source.read_bytes()).hexdigest() == expected
def norm(text):
    return re.sub('[^a-z0-9]+', ' ', text.lower()).strip()

def save(name, rows):
    data = ''.join(json.dumps(r)+'\n' for r in rows)
    (output / name).write_text(data)
    print(name, len(rows), hashlib.sha256(data.encode()).hexdigest())

rows = [(i, r['text'], *policy[r['category']]) for i, r in enumerate(csv.DictReader(source.open()))
        if r['category'] in policy]
# Unsupervised template grouping only, never feed this matrix to a predictor.
texts = [norm(r['text']) for r in history]+[norm(r[1]) for r in rows]
from sklearn.preprocessing import normalize
x = normalize(CountVectorizer(analyzer='char', ngram_range=(3, 4), binary=True).fit_transform(texts))
graph = x @ x.T
graph.data = (graph.data >= .72).astype(int)
graph.eliminate_zeros()
groups = connected_components(graph, directed=False)[1]
exclude = set(groups[:len(history)])
clusters = groups[len(history):]
eligible = np.array([i for i, c in enumerate(clusters) if c not in exclude])
def split(ids, ratio):
    a, b = next(GroupShuffleSplit(n_splits=1, test_size=ratio, random_state=42).split(ids, groups=clusters[ids]))
    return ids[a], ids[b]

fit, held = split(eligible, .32)
cal, dev = split(held, .5)
assert len(set(clusters[fit]) & set(clusters[held])) == len(set(clusters[cal]) & set(clusters[dev])) == 0
dev = np.random.default_rng(42).permutation(dev)[:60]
parts = {i: part for part, ids in [('train', fit), ('calibration', cal), ('dev', dev)] for i in ids}
save('split.jsonl', [dict(id=r[0], cluster=int(clusters[i]), group=r[2],
                          role=parts.get(i, 'overlap' if clusters[i] in exclude else 'unused'))
                     for i, r in enumerate(rows)])
save('inputs.jsonl', [dict(id=rows[i][0], text=rows[i][1]) for i in dev])
save('labels.jsonl', [dict(id=rows[i][0], group=rows[i][2], truth=rows[i][3]) for i in dev])
def features(ids):
    return [rows[i][1] for i in ids]

def truth(ids):
    return np.array([int(rows[i][3]=='A') for i in ids])

arms = {'majority': [int(truth(fit).mean() >= .5)]*len(dev), 'alert': [1]*len(dev),
        'rule': [int(bool(re.search('stolen|lost|recognis|recogniz|fraud|compromis', s.lower())))
                 for s in features(dev)]}
for name, options in [('word', {}), ('char', dict(analyzer='char_wb', ngram_range=(3, 5))),
                      ('permuted', {})]:
    t = time.perf_counter()
    y = truth(fit)
    if name == 'permuted':
        y = np.random.default_rng(42).permutation(y)
    pipe = make_pipeline(TfidfVectorizer(**options), LogisticRegression()).fit(features(fit), y)
    def scores(ids):
        return pipe.decision_function(features(ids)).reshape(-1, 1)
    platt = LogisticRegression().fit(scores(cal), truth(cal))
    duration = time.perf_counter()-t
    def predict():
        return platt.predict_proba(scores(dev))[:, 1]
    times = []
    for _ in range(11):
        t = time.perf_counter()
        p = predict()
        times.append((time.perf_counter()-t)*1000)
    arms[name] = p.tolist()
    print(name, 'bytes', len(pickle.dumps((pipe, platt))), 'fit_s', duration,
          'cold_batch_ms', times[0], 'warm_ms', np.percentile(times[1:], [50, 95]))
    for group in ['priority', 'standard']:
        mask = np.array([rows[i][2]==group for i in dev])
        z = truth(dev)[mask]
        print(name, group, len(z), 'brier', brier_score_loss(z, p[mask]),
              'AP', average_precision_score(z, p[mask]), 'observed,predicted', calibration_curve(z, p[mask], n_bins=5))
print('peak_kib', resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
save('scores.jsonl', [dict(id=rows[i][0], **{a: v[j] for a,v in arms.items()}) for j,i in enumerate(dev)])
