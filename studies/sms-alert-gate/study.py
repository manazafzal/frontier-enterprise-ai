"""Frozen UCI SMS grouped-holdout protocol. Does not redistribute message text."""
import argparse
import hashlib
import importlib.metadata
import json
import re
import unicodedata
import zipfile
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import FeatureUnion, Pipeline

HERE = Path(__file__).resolve().parent
SOURCE_SHA = "1587ea43e58e82b14ff1f5425c88e17f8496bfcdb67a583dbff9eefaf9963ce3"
PROTOCOL_SHA = "4853a6e8b6b4f22b187d82ef4ce0d350d95ae0e4487ff2336d7b74f8451dc817"
SLICES = ["short-80-or-less", "long-over-80"]
SEED = 17031


def sha(data):
    return hashlib.sha256(data).hexdigest()


def normalize(text):
    text = unicodedata.normalize("NFKC", text).casefold()
    text = re.sub(r"https?://\S+|www\.\S+", " urlplaceholder ", text)
    text = re.sub(r"\d+", " numberplaceholder ", text)
    text = re.sub(r"[^\w]+|_", " ", text)
    return " ".join(text.split())


def read_source(archive):
    if sha(Path(archive).read_bytes()) != SOURCE_SHA:
        raise ValueError("Unexpected source archive digest")
    if sha((HERE / "protocol.json").read_bytes()) != PROTOCOL_SHA:
        raise ValueError("Protocol bytes differ from preregistration")
    with zipfile.ZipFile(archive) as zf:
        raw = zf.read("SMSSpamCollection")
    rows = []
    for row_id, line in enumerate(raw.decode("utf-8").splitlines()):
        label, text = line.split("\t", 1)
        if label not in {"spam", "ham"}:
            raise ValueError("Invalid labelled source row")
        rows.append((row_id, int(label == "spam"), normalize(text)))
    return raw, rows


def partition(rows):
    """Label-blind similarity graph, then quarantine mixed-label components."""
    norms = sorted({r[2] for r in rows})
    by_norm = {}
    for r in rows:
        by_norm.setdefault(r[2], []).append(r)
    parent = list(range(len(norms)))

    def root(i):
        while i != parent[i]:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def merge(i, j):
        a, b = root(i), root(j)
        if a != b:
            parent[max(a, b)] = min(a, b)

    # Fit only for leakage grouping, never used by either predictive model.
    matrix = TfidfVectorizer(analyzer="char", ngram_range=(3, 5)).fit_transform(norms)
    links = 0
    for start in range(0, len(norms), 128):
        similarity = (matrix[start:start + 128] @ matrix.T).tocoo()
        for r, c, score in zip(similarity.row, similarity.col, similarity.data):
            i, j = start + int(r), int(c)
            if i < j and score >= .85:
                merge(i, j)
                links += 1
    components = {}
    for i, n in enumerate(norms):
        components.setdefault(root(i), []).extend(by_norm[n])
    output = {k: [] for k in ("train", "calibration", "test")}
    quarantined = []
    for component in components.values():
        hashes = sorted({sha(r[2].encode("utf-8")) for r in component})
        group_hash = sha("".join(hashes).encode("ascii"))
        labels = {r[1] for r in component}
        if len(labels) != 1:
            quarantined.extend(r[0] for r in component)
            continue
        # Integer comparison avoids platform-dependent floating point bucket assignment.
        bucket = int(group_hash[:16], 16) * 100 // (1 << 64)
        split = "train" if bucket < 60 else "calibration" if bucket < 75 else "test"
        output[split].append((min(component), group_hash, len(component)))
    for p in output.values():
        p.sort(key=lambda item: item[0][0])
    return output, {"sourceRows": len(rows), "uniqueNormalized": len(norms),
                    "components": len(components), "similarityLinks": links,
                    "quarantinedRows": sorted(quarantined),
                    "retainedRepresentatives": sum(map(len, output.values()))}


def features(candidate):
    words = TfidfVectorizer(ngram_range=(1, 2), token_pattern=r"(?u)\b\w+\b")
    chars = TfidfVectorizer(analyzer="char", ngram_range=(3, 5))
    return FeatureUnion([("words", words), ("characters", chars)]) if candidate else words


def fitted(train, candidate):
    model = Pipeline([("features", features(candidate)),
                      ("logistic", LogisticRegression(C=1.0, class_weight="balanced",
                                                       max_iter=1000, random_state=SEED))])
    model.fit([r[0][2] for r in train], [r[0][1] for r in train])
    if model.named_steps["logistic"].n_iter_[0] >= 1000:
        raise ValueError("Model convergence not established")
    return model


def calibrated_threshold(labels, margins):
    positive = sorted((m for y, m in zip(labels, margins) if y == 1), reverse=True)
    if not positive or not np.isfinite(positive).all():
        raise ValueError("Calibration positives unavailable")
    required = (95 * len(positive) + 99) // 100
    return float(positive[required - 1])


def slice_for(text):
    return SLICES[int(len(text) > 80)]


def report_row(item):
    (idx, truth, text), group, size = item
    return {"id": f"uci-sms-{idx:05d}", "slice": slice_for(text), "truth": truth,
            "clusterSize": size, "clusterSha256": group}


def run(archive):
    raw, rows = read_source(archive)
    parts, grouping = partition(rows)
    assert all({r[0][1] for r in p} == {0, 1} for p in parts.values())
    assert len({r[1] for p in parts.values() for r in p}) == grouping["retainedRepresentatives"]
    # Retain every selected arm and the single frozen threshold before obtaining test margins.
    models, thresholds, calibration = {}, {}, {}
    for arm in ("baseline", "candidate"):
        model = fitted(parts["train"], candidate=(arm == "candidate"))
        cal = parts["calibration"]
        y = [r[0][1] for r in cal]
        margins = model.decision_function([r[0][2] for r in cal])
        cutoff = calibrated_threshold(y, margins)
        preds = margins >= cutoff
        calibration[arm] = {"threshold": cutoff, "n": len(cal),
                            "positive": sum(y), "captured": sum(bool(p) and t == 1 for p, t in zip(preds, y)),
                            "falseAlarms": sum(bool(p) and t == 0 for p, t in zip(preds, y))}
        thresholds[arm], models[arm] = cutoff, model
    records = [report_row(item) for item in parts["test"]]
    for arm, model in models.items():
        margins = model.decision_function([r[0][2] for r in parts["test"]])
        if not np.isfinite(margins).all():
            raise ValueError("Nonfinite model margin")
        for record, margin in zip(records, margins):
            record[arm] = int(margin >= thresholds[arm])
            record[arm + "Margin"] = round(float(margin), 12)
    refs = [report_row(item) for name in ("train", "calibration") for item in parts[name]]
    return {"protocolSha256": PROTOCOL_SHA, "archiveSha256": SOURCE_SHA,
            "rawFileSha256": sha(raw), "grouping": grouping,
            "packageVersions": {p: importlib.metadata.version(p) for p in (
                "numpy", "scipy", "scikit-learn", "joblib", "threadpoolctl")},
            "partition": {name: [report_row(item) for item in p] for name, p in parts.items()
                          if name != "test"},
            "calibration": calibration, "test": records,
            "referencePartition": [r["id"] for r in refs]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    args.out.write_text(json.dumps(run(args.archive), indent=2, sort_keys=True) + "\n")
