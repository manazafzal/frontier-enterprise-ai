"""Compare available development arms with explicit missing/unresolved outcomes."""

import json
import sys
import hashlib
import random
from pathlib import Path
from collections import Counter
from statistics import median

e = Path("evidence")
dev = json.loads((e / "dev-labels.json").read_text())
truth = {str(r["id"]): r for r in dev}
report = json.loads((e / "development.json").read_text())
# Selection is development-only; not a prospective lock.
name = min(
    report["models"],
    key=lambda n: (
        10 * report["models"][n]["counts"]["missed"] + report["models"][n]["counts"]["false_alarms"],
        n,
    ),
)
th = report["models"][name]["threshold"]
base = {r["case_id"]: r for r in json.loads((e / "model-ledger.json").read_text()) if r["method"] == name}
raw = []
if len(sys.argv) > 1:
    for line in Path(sys.argv[1]).read_text().splitlines():
        r = json.loads(line)
        if r["id"].startswith("release/"):
            r["id"] = r["id"].split("/", 1)[1]
            raw.append(r)
lm = {}
for r in raw:
    assert r["id"] not in lm and r["id"] in truth
    s = r["raw"].strip()
    lm[r["id"]] = int(s == "A") if s in ("A", "B") else None
band = report["models"][name]["uncertainty_halfwidth"]
calls = [i for i, b in base.items() if abs(b["score"] - th) <= band]
random_ids = set(random.Random(20261230).sample(list(base), len(calls)))


def summarize(rows):
    total = len(rows)
    out = Counter()
    per = {}
    for g in ("standard", "priority"):
        c = Counter()
        for i, p in rows.items():
            if truth[i]["group"] != g:
                continue
            y = truth[i]["y"]
            c["n"] += 1
            if p is None:
                c["unresolved"] += 1
                c["unresolved_alerts"] += y
            else:
                c["accepted"] += 1
                c["correct"] += int(p == y)
                c["misses"] += int(y == 1 and p == 0)
                c["false_alarms"] += int(y == 0 and p == 1)
        out.update(c)
        per[g] = dict(c)
    out["n"] = total
    return dict(overall=dict(out), groups=per)


arms = {
    "classifier": {i: b["label"] for i, b in base.items()},
    "offline": {i: lm.get(i) for i in base},
    "routing": {i: lm.get(i) if i in calls else b["label"] for i, b in base.items()},
    "defer_disagreement": {
        i: (b["label"] if lm.get(i) == b["label"] else None) if i in calls else b["label"]
        for i, b in base.items()
    },
    "random": {i: lm.get(i) if i in random_ids else b["label"] for i, b in base.items()},
}
out = {
    "scope": "development comparison only; missing local rows unresolved, not imputed; no observed human outcomes",
    "baseline": name,
    "threshold": th,
    "band": band,
    "intended": len(base),
    "actual_local_calls": len(raw),
    "routing_intended_calls": len(calls),
    "random_intended_calls": len(random_ids),
    "arms": {},
}
for k, v in arms.items():
    out["arms"][k] = summarize(v)
# Review workload bounds: one synthetic reviewer minute per referred case (scenario only).
sens = []
for width in [0, 0.05, 0.10, 0.15, 0.25]:
    uncertain = {i for i, b in base.items() if abs(b["score"] - th) <= width}
    for prevalence in [0.02, 0.10, 0.50]:
        p = [i for i in base if truth[i]["y"] == 1]
        n = [i for i in base if truth[i]["y"] == 0]
        referral = 1000 * (
            prevalence * sum(i in uncertain for i in p) / len(p)
            + (1 - prevalence) * sum(i in uncertain for i in n) / len(n)
        )
        misses = 1000 * prevalence * sum(i not in uncertain and base[i]["label"] == 0 for i in p) / len(p)
        false_alarms = (
            1000 * (1 - prevalence) * sum(i not in uncertain and base[i]["label"] == 1 for i in n) / len(n)
        )
        unresolved_alerts = 1000 * prevalence * sum(i in uncertain for i in p) / len(p)
        sens.append(
            dict(
                width=width,
                prevalence=prevalence,
                expected_referrals_per_1000=referral,
                expected_accepted_misses_per_1000=misses,
                expected_accepted_false_alarms_per_1000=false_alarms,
                missed_alert_bound=[misses, misses + unresolved_alerts],
                unresolved_alerts=unresolved_alerts,
                risk_cost_bound=[
                    10 * misses + false_alarms,
                    10 * (misses + unresolved_alerts) + false_alarms + referral,
                ],
                reviewer_minutes_if_one_minute_each=referral,
                overflow_at_50=max(0, referral - 50),
                scope="constructed prevalence, unresolved referrals; no observed reviewer outcomes",
            )
        )
out["sensitivity"] = sens
out["local_attempts"] = [
    dict(
        case_id=r["id"],
        run_id=r["run_id"],
        method="qwen-offline",
        attempt_id="local-" + r["id"],
        reason="parsed exact letter or invalid",
        model_revision=r["revision"],
        status="VALID" if lm[r["id"]] is not None else "INVALID",
        proposed_label=lm[r["id"]],
        score_type="none",
        score=None,
        latency_ms=r["latency_ms"],
        input_hash=base[r["id"]]["input_hash"],
        output_hash=hashlib.sha256(r["raw"].encode()).hexdigest(),
        raw=r["raw"],
        output_tokens=r["output_tokens"],
    )
    for r in raw
]

# An immutable terminal-status row per proposed classifier and local result.
# Missing attempts are unavailable, not model answers. The local run was bounded;
# the interrupted record is distinguishable only at process level, not per case.
by_id = {r["case_id"]: r for r in out["local_attempts"]}
out["attempt_ledger"] = []
out["comparison_examples"] = []
for i, b in base.items():
    digest = hashlib.sha256(str(b["label"]).encode()).hexdigest()
    out["attempt_ledger"].append(
        dict(
            case_id=i,
            attempt_id="classifier-" + i,
            method=name,
            model_revision="development-v1",
            status="VALID",
            proposed_label=b["label"],
            score_type="calibrated-logistic",
            score=b["score"],
            latency_ms=None,
            input_hash=b["input_hash"],
            output_hash=digest,
            reason="classifier threshold",
            run_id="release-v4-development",
        )
    )
    out["attempt_ledger"].append(
        by_id.get(
            i,
            dict(
                case_id=i,
                attempt_id="local-" + i,
                method="qwen-offline",
                model_revision="7ae557604adf67be50417f59c2c2f167def9a775",
                status="UNAVAILABLE",
                proposed_label=None,
                score_type="none",
                score=None,
                latency_ms=None,
                input_hash=b["input_hash"],
                output_hash=None,
                reason="no terminal response in bounded run",
                run_id="release-v4-offline",
            ),
        )
    )
    if i in calls:
        pred = lm.get(i)
        y = truth[i]["y"]
        disposition = (
            "unresolved"
            if pred is None
            else "same" if pred == b["label"] else "corrected" if pred == y else "introduced_error"
        )
        out["comparison_examples"].append(
            dict(case_id=i, expected=y, classifier=b["label"], local=pred, disposition=disposition)
        )
out["attempt_latency_limitations"] = (
    "Offline per-attempt generation latency measured; "
    "classifier per-call latency aggregate only; no integrated end-to-end reviewer measurement"
)
(e / "routing.json").write_text(json.dumps(out, indent=2) + "\n")
print(json.dumps({k: v for k, v in out.items() if k not in ("local_attempts", "sensitivity")}, indent=2))
