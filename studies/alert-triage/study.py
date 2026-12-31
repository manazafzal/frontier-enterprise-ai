"""Reproducible, offline alert triage comparison on the fixed Release v4 development split."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import FeatureUnion, make_pipeline
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parent
SEED = 20261230
EXPECTED = {
    "train.csv": "b06e26ac675513959a63135f11b94ea7786ed02da65db93a5650d8838cbc664b",
    "split.json": "6fb9d47d1d13c37177f2cd430109faccefe3d200404fb235d9bd2431d4ab20c8",
    "dev-labels.json": "27420252b585f21a0652fb52552a267d9fa07a5cf3cb7c98b82cc1f939a2c407",
    "model-ledger.json": "aa5dacd3fee641a8236c4b2d70e1f7d02f41d67388c3696b5949251915113420",
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def checked(path, name):
    data = path.read_bytes()
    if sha(data) != EXPECTED[name]:
        raise ValueError(f"Unexpected file digest for {name}")
    return data


def load(source, evidence):
    def read(name):
        return json.loads(checked(evidence / name, name))
    checked(source, "train.csv")
    with source.open(encoding="utf-8", newline="") as f:
        messages = list(csv.DictReader(f))
    manifest = read("split.json")
    requested = read("dev-labels.json")
    strata = {k: [] for k in ["train", "calibration", "development"]}
    used = {}
    for row in manifest:
        role = row["role"]
        if role not in strata:
            continue
        text = messages[int(row["id"])]["text"]
        if row["input_hash"] != sha(text.encode()):
            raise ValueError("Source row mismatch")
        for key in ("cluster", "normalized_hash", "id"):
            if used.setdefault((key, row[key]), role) != role:
                raise ValueError("Overlap between partitions")
        strata[role].append(dict(row, text=text))
    pool = {r["id"]: r for r in strata["development"]}
    dev = [pool[case["id"]] for case in requested]
    if len(dev) != 60 or len({r["cluster"] for r in dev}) != len(dev):
        raise ValueError("Incomplete or clustered development set")
    if any(case[k] != row[k] for case, row in zip(requested, dev) for k in case):
        raise ValueError("Mismatched development labels")
    # Keep originals separate. Model selection receives only train and calibration.
    ref = {r["case_id"]: r for r in read("model-ledger.json") if r["method"] == "char"}
    if set(ref) != {r["id"] for r in dev} or any(
        ref[r["id"]]["input_hash"] != r["input_hash"] for r in dev
    ):
        raise ValueError("Original classifier predictions do not pair")
    return strata["train"], strata["calibration"], dev, ref


def counts(y, pred):
    if len(y) == 0 or len(y) != len(pred) or set(y) != {0, 1} or not set(pred) <= {0, 1}:
        raise ValueError("Both reference classes and complete binary predictions required")
    tp = sum(1 for a, b in zip(y, pred) if a == b == 1)
    tn = sum(1 for a, b in zip(y, pred) if a == b == 0)
    positives = int(sum(y))
    n = len(y)
    return dict(n=n, correct=tp+tn, alerts=positives, caught=tp, missed=positives-tp,
                false_alarms=n-positives-tn, true_negatives=tn)


def boundary(y, scores):
    """Highest cutoff catching every labelled alert in calibration, with ties included."""
    if len(y) != len(scores) or set(y) != {0, 1} or not all(map(math.isfinite, scores)):
        raise ValueError("Invalid calibration data")
    return float(min(v for v, target in zip(scores, y) if target == 1))


def fields(rows):
    return [r["text"] for r in rows], [r["y"] for r in rows]


def choose(train, calibration):
    x, y = fields(train)
    cx, cy = fields(calibration)
    trials = []
    for kind in ["character", "word", "combined"]:
        for algorithm in ["logistic", "svm"]:
            char = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)
            word = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)
            vectorizer = {"character": char, "word": word,
                          "combined": FeatureUnion([("word", word), ("char", char)])}[kind]
            learner = (LinearSVC(C=1.0, dual="auto", random_state=SEED)
                       if algorithm == "svm" else
                       LogisticRegression(C=4.0, max_iter=2000, random_state=SEED))
            model = make_pipeline(vectorizer, learner).fit(x, y)
            scores = model.decision_function(cx)
            cutoff = boundary(cy, scores)
            fit = counts(cy, (scores >= cutoff).astype(int))
            trials.append((dict(name=f"{kind}-{algorithm}", cutoff=cutoff, calibration=fit), model))
    # Predefined tie order follows the fixed menu above. No tuning on the 60 rows.
    chosen, fitted = min(trials, key=lambda pair: pair[0]["calibration"]["false_alarms"])
    return chosen, fitted, [meta for meta, _ in trials]


def evaluate(chosen, model, dev, ref):
    scores = model.decision_function(fields(dev)[0])
    if not all(map(math.isfinite, scores)) or len(scores) != len(dev):
        raise ValueError("Incomplete or invalid scores")
    rows = [dict(id=r["id"], group=r["group"], truth=r["y"], baseline=ref[r["id"]]["label"],
                 candidate=int(score >= chosen["cutoff"]), score=float(score))
            for score, r in zip(scores, dev)]
    report = {}
    for group in ("all", "priority", "standard"):
        group_rows = [r for r in rows if group == "all" or r["group"] == group]
        actual = [r["truth"] for r in group_rows]
        arms = {arm: counts(actual, [r[arm] for r in group_rows]) for arm in ("baseline", "candidate")}
        wins = sum(r["baseline"] != r["truth"] == r["candidate"] for r in group_rows)
        losses = sum(r["baseline"] == r["truth"] != r["candidate"] for r in group_rows)
        d = wins + losses
        p = min(1., 2*sum(math.comb(d, k) for k in range(min(wins, losses)+1)) / 2**d)
        report[group] = dict(**arms, fixed=wins, regressed=losses, mcnemar_two_sided=p)
    # Post hoc feasibility diagnostic only. Never feed this back into the classifier.
    ceiling = boundary([r["truth"] for r in rows], scores)
    unavoidable = sum(r["truth"] == 0 and r["score"] >= ceiling for r in rows)
    return dict(results=report, rows=rows, false_alarm_floor_at_full_recall=unavoidable)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--evidence", type=Path, default=ROOT.parent / "release-v4" / "evidence")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    train, calibration, dev, ref = load(args.csv, args.evidence)
    chosen, model, trials = choose(train, calibration)
    result = evaluate(chosen, model, dev, ref)
    data = dict(scope="Reused development data. No release authorisation or prospective evidence.",
                source="PolyAI Banking77, CC BY 4.0. Derived binary intent labels.",
                hashes=EXPECTED, sklearn=sklearn.__version__, train=len(train),
                calibration=len(calibration), chosen=chosen, trials=trials, **result)
    args.out.write_text(json.dumps(data, indent=2, allow_nan=False)+"\n")
    print(json.dumps({k: data[k] for k in ["chosen", "results","false_alarm_floor_at_full_recall"]}, indent=2))


if __name__ == "__main__":
    main()
