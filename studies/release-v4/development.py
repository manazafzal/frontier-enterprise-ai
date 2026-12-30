"""Banking77 development only, never a confirmatory holdout."""

import csv
import hashlib
import json
import re
import pickle
import sys
import time
import resource
from collections import Counter
from pathlib import Path
import numpy as np
from scipy.sparse.csgraph import connected_components
from sklearn.feature_extraction.text import CountVectorizer, TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, average_precision_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import normalize

SEED = 20261230
HASH = "b06e26ac675513959a63135f11b94ea7786ed02da65db93a5650d8838cbc664b"


def digest(x):
    return hashlib.sha256(x.encode()).hexdigest()


def norm(x):
    return re.sub(r"[^a-z0-9]+", " ", x.lower()).strip()


def count(y, pred):
    y, pred = np.asarray(y), np.asarray(pred)
    return dict(
        n=len(y),
        correct=int(sum(y == pred)),
        alerts=int(sum(y)),
        caught=int(sum((y == 1) & (pred == 1))),
        false_alarms=int(sum((y == 0) & (pred == 1))),
        missed=int(sum((y == 1) & (pred == 0))),
    )


def run(csvpath, out):
    f = Path(csvpath)
    assert hashlib.sha256(f.read_bytes()).hexdigest() == HASH
    root = Path(__file__).resolve().parents[2]
    paths = ["phase4/model-benchmark/results.json", "fresh-release-gate-repeat/repeat-results.json"]
    hist = [c for p in paths for c in json.loads((root / "evidence" / p).read_text())["cases"]]
    mapping = {r["category"]: (r["slice"], int(r["expected"] == "A")) for r in hist}
    rows = list(csv.DictReader(f.open()))
    records = [
        dict(id="h" + str(i), text=r["text"], group=r["slice"], y=int(r["expected"] == "A"))
        for i, r in enumerate(hist)
    ]
    records += [
        dict(id=str(i), text=r["text"], group=mapping[r["category"]][0], y=mapping[r["category"]][1])
        for i, r in enumerate(rows)
        if r["category"] in mapping
    ]
    n_hist = len(hist)
    norms = [norm(r["text"]) for r in records]
    # Corpus similarity used for isolation only, not as a predictive feature.
    x = normalize(CountVectorizer(analyzer="char", ngram_range=(3, 4), binary=True).fit_transform(norms))
    gram = x @ x.T
    gram.data = (gram.data >= 0.60).astype(int)
    gram.eliminate_zeros()
    _, clusters = connected_components(gram, directed=False)
    historical = set(clusters[:n_hist])
    labels = {}
    for i, r in enumerate(records):
        c = int(clusters[i])
        labels.setdefault(c, set()).add((r["group"], r["y"]))
    # Exclude mixed-label clusters and all historically connected inputs.
    pools = {k: [] for k in ["train", "calibration", "development", "quarantine", "history"]}
    manifest = []
    for i, r in enumerate(records):
        c = int(clusters[i])
        if i < n_hist:
            role = "history"
        elif c in historical or len(labels[c]) != 1:
            role = "quarantine"
        else:
            bucket = int(digest(f"{SEED}:{c}")[:12], 16) % 100
            role = "train" if bucket < 65 else "calibration" if bucket < 85 else "development"
        item = {**r, "cluster": c, "role": role}
        pools[role].append(item)
        manifest.append(
            dict(
                id=r["id"],
                group=r["group"],
                y=r["y"],
                cluster=c,
                role=role,
                input_hash=digest(r["text"]),
                normalized_hash=digest(norms[i]),
            )
        )
    # Fixed 15 independent clusters per stratum (60 cases), or report smaller unavailable strata.
    dev = []
    for g in ["priority", "standard"]:
        for y in [0, 1]:
            candidates = sorted(
                (r for r in pools["development"] if r["group"] == g and r["y"] == y),
                key=lambda r: digest(f'{SEED}:{r["id"]}'),
            )
            seen = set()
            for r in candidates:
                if r["cluster"] in seen:
                    continue
                seen.add(r["cluster"])
                dev.append(r)
                if len(seen) == 15:
                    break
    train, cal = pools["train"], pools["calibration"]
    for a, b in [(train, cal), (train, dev), (cal, dev)]:
        assert not {r["cluster"] for r in a} & {r["cluster"] for r in b}
        assert not {norm(r["text"]) for r in a} & {norm(r["text"]) for r in b}
    assert len({r["cluster"] for r in dev}) == len(dev)

    def txt(rs):
        return [r["text"] for r in rs]

    def yy(rs):
        return np.array([r["y"] for r in rs])

    output = Path(out)
    output.mkdir(parents=True, exist_ok=True)
    (output / "split.json").write_text(json.dumps(manifest, indent=1) + "\n")
    report = dict(
        scope="development only; post-hoc grouping cutoff conservative; unresolved semantic ambiguity",
        seed=SEED,
        source_sha256=HASH,
        roles={k: len(v) for k, v in pools.items()},
        development_counts={
            f"{g}:{y}": sum(r["group"] == g and r["y"] == y for r in dev)
            for g in ["priority", "standard"]
            for y in [0, 1]
        },
        partition_method="connected normalized character 3–4 gram cosine >= .60; no historic cluster reused",
        split_sha256=hashlib.sha256((output / "split.json").read_bytes()).hexdigest(),
    )
    (output / "dev-inputs.json").write_text(
        json.dumps([{k: r[k] for k in ["id", "text"]} for r in dev], indent=2)
    )
    (output / "dev-labels.json").write_text(
        json.dumps([{k: r[k] for k in ["id", "group", "y"]} for r in dev], indent=2)
    )
    models = {}
    ledger = []
    challenges = [
        "I did not lose my phone, where is my new card?",
        "I lost my fone on the tram.",
        "My wallet vanished, including my debit plastic.",
        "Can you reset a garden sprinkler?",
    ]
    for name, kwargs in [("word", {}), ("char", dict(analyzer="char_wb", ngram_range=(3, 5)))]:
        t = time.perf_counter()
        clf = make_pipeline(TfidfVectorizer(**kwargs), LogisticRegression(random_state=SEED, max_iter=1000))
        clf.fit(txt(train), yy(train))

        def z(x):
            return clf.decision_function(x).reshape(-1, 1)

        calibrator = LogisticRegression(random_state=SEED).fit(z(txt(cal)), yy(cal))
        training = time.perf_counter() - t
        pcal = calibrator.predict_proba(z(txt(cal)))[:, 1]
        # Freeze operating threshold from calibration only: minimize FN*10+FP then favor lower threshold.
        grid = np.arange(0.10, 0.91, 0.05)

        def loss(th):
            return int(sum((pcal < th) & (yy(cal) == 1)) * 10 + sum((pcal >= th) & (yy(cal) == 0)))

        threshold = float(min(grid, key=lambda th: (loss(th), th)))
        widths = np.arange(0, 0.51, 0.05)
        width = float(max(w for w in widths if np.mean(abs(pcal - threshold) <= w) <= 0.20))
        cal_bins = []
        for lo in np.arange(0, 1, 0.1):
            mask = (pcal >= lo) & (pcal < (lo + 0.1) if lo < 0.9 else pcal <= 1)
            if mask.any():
                cal_bins.append(
                    dict(
                        lo=float(lo),
                        n=int(mask.sum()),
                        mean_p=float(pcal[mask].mean()),
                        observed=float(yy(cal)[mask].mean()),
                    )
                )
        t = time.perf_counter()
        p = calibrator.predict_proba(z(txt(dev)))[:, 1]
        batch_ms = (time.perf_counter() - t) * 1000
        pred = (p >= threshold).astype(int)
        per = {}
        for g in ["standard", "priority"]:
            ix = np.array([r["group"] == g for r in dev])
            per[g] = count(yy(dev)[ix], pred[ix])
            per[g]["brier"] = float(brier_score_loss(yy(dev)[ix], p[ix]))
            per[g]["average_precision"] = float(average_precision_score(yy(dev)[ix], p[ix]))
        stripped = [
            re.sub(r"\b(card|phone|account|transfer|payment|cash)\b", "", s, flags=re.I) for s in txt(dev)
        ]
        challenge_p = calibrator.predict_proba(z(challenges))[:, 1]
        rng = np.random.default_rng(SEED)
        perm = make_pipeline(TfidfVectorizer(**kwargs), LogisticRegression(random_state=SEED))
        perm.fit(txt(train), rng.permutation(yy(train)))
        start = time.perf_counter()
        clf.predict([dev[0]["text"]])
        single_first_ms = (time.perf_counter() - start) * 1000
        warm = []
        for r in dev:
            start = time.perf_counter()
            calibrator.predict_proba(z([r["text"]]))
            warm.append((time.perf_counter() - start) * 1000)
        model = dict(
            counts=count(yy(dev), pred),
            groups=per,
            threshold=threshold,
            calibration_bins=cal_bins,
            calibration_referral_cap=0.20,
            uncertainty_halfwidth=width,
            calibration_referral_fraction=float(np.mean(abs(pcal - threshold) <= width)),
            serialized_bytes=len(pickle.dumps((clf, calibrator))),
            first_call_after_fit_ms=single_first_ms,
            warm_p50_ms=float(np.quantile(warm, 0.5)),
            warm_p95_ms=float(np.quantile(warm, 0.95)),
            calibration_brier=float(brier_score_loss(yy(cal), pcal)),
            training_seconds=training,
            dev_batch_ms=batch_ms,
            feature_count=len(clf[0].vocabulary_),
            masked=count(yy(dev), (calibrator.predict_proba(z(stripped))[:, 1] >= threshold).astype(int)),
            permutation=count(yy(dev), perm.predict(txt(dev))),
            stress=[
                dict(input=s, probability=float(v), label=int(v >= threshold))
                for s, v in zip(challenges, challenge_p)
            ],
        )
        # Own process only: model pickle is generated locally, not accepted from users.
        (output / (name + ".local-pkl")).write_bytes(pickle.dumps((clf, calibrator, threshold)))
        models[name] = model
        for rec, prob, label in zip(dev, p, pred):
            ledger.append(
                dict(
                    case_id=rec["id"],
                    method=name,
                    score=float(prob),
                    label=int(label),
                    input_hash=digest(rec["text"]),
                    status="VALID",
                )
            )
    report["models"] = models
    report["controls"] = {
        "majority": count(yy(dev), np.repeat(int(yy(train).mean() >= 0.5), len(dev))),
        "always_escalate": count(yy(dev), np.ones(len(dev), dtype=int)),
        "keyword": count(
            yy(dev),
            np.array(
                [
                    int(bool(re.search(r"lost|stol|unauthor|recognis|recogniz|compromis", s, re.I)))
                    for s in txt(dev)
                ]
            ),
        ),
    }
    report["peak_rss_kib"] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    (output / "model-ledger.json").write_text(json.dumps(ledger, indent=1) + "\n")
    (output / "development.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2])
