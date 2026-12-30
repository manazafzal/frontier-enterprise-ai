"""Reproduce two local classifiers on the original writer-separated UCI split."""
import hashlib
import io
import json
from pathlib import Path
import sys
from zipfile import ZipFile

import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

HERE = Path(__file__).resolve().parent
protocol_bytes = (HERE / "protocol.json").read_bytes()
protocol = json.loads(protocol_bytes)
sha = lambda b: hashlib.sha256(b).hexdigest()
archive = Path(sys.argv[1])
output = Path(sys.argv[2])
assert sha(archive.read_bytes()) == protocol["archiveSha256"]
with ZipFile(archive) as z:
    train_raw, test_raw = z.read("optdigits.tra"), z.read("optdigits.tes")
assert sha(train_raw) == protocol["trainSha256"]
assert sha(test_raw) == protocol["testSha256"]
train = np.loadtxt(io.BytesIO(train_raw), delimiter=",", dtype=np.int16)
test = np.loadtxt(io.BytesIO(test_raw), delimiter=",", dtype=np.int16)
assert train.shape == (3823, 65) and test.shape == (1797, 65)
assert np.all((train[:, :64] >= 0) & (train[:, :64] <= 16))
assert np.all((test[:, :64] >= 0) & (test[:, :64] <= 16))
assert np.all((train[:, 64] >= 0) & (train[:, 64] <= 9))
assert np.all((test[:, 64] >= 0) & (test[:, 64] <= 9))
x_train, x_test = train[:, :64], test[:, :64]
y_train = np.isin(train[:, 64], (8, 9)).astype(int)
y_test = np.isin(test[:, 64], (8, 9)).astype(int)
threshold = float(np.median(x_train.sum(axis=1)))
group = np.where(x_test.sum(axis=1) < threshold, "light-ink", "regular-ink")
seed = protocol["seed"]
base = make_pipeline(StandardScaler(), LogisticRegression(C=1, max_iter=1000, solver="lbfgs", random_state=seed))
candidate = RandomForestClassifier(n_estimators=120, max_depth=10, min_samples_leaf=2, n_jobs=1, random_state=seed)
base.fit(x_train, y_train)
candidate.fit(x_train, y_train)
a, b = base.predict(x_test), candidate.predict(x_test)
predictions = []
expected = {s: 0 for s in protocol["comparisonPolicy"]["requiredSlices"]}
for i in range(len(x_test)):
    s = str(group[i])
    expected[s] += 1
    predictions.append({
        "id": f"uci-ocr-test-{i}", "slice": s, "truth": int(y_test[i]),
        "baseline": int(a[i]), "candidate": int(b[i]),
    })
digest = sha(json.dumps(predictions, sort_keys=True, separators=(",", ":")).encode())
np_features = [sha(x.astype("<i2").tobytes()) for x in x_test]
train_features = {sha(x.astype("<i2").tobytes()) for x in x_train}
overlap = sum(f in train_features for f in np_features)
artifact = {
    "scope": protocol["limitations"], "source": protocol["source"],
    "protocolSha256": sha(protocol_bytes), "sourceSha256": protocol["archiveSha256"],
    "numpyVersion": np.__version__, "sklearnVersion": sklearn.__version__,
    "trainRows": len(train), "testRows": len(test), "trainMedianInk": threshold,
    "identicalFeatureRowsAcrossSplits": overlap, "predictionSha256": digest,
    "sourceFeatureHashes": np_features,
    "request": {
        "mode": "paired", "expectedPairsBySlice": expected,
        "policy": protocol["comparisonPolicy"], "rows": predictions,
    }
}
output.write_text(json.dumps(artifact, indent=2) + "\n")
print(json.dumps({"train": len(train), "test": len(test), "median": threshold,
                  "predictionSha256": digest, "overlapFeatures": overlap,
                  "accuracy": {"baseline": float(np.mean(a == y_test)), "candidate": float(np.mean(b == y_test))}}))
