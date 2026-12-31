"""Replay the selected system without retraining on any historical inputs."""
import argparse
import json
from pathlib import Path

from study import checked, choose, counts, fields, load, sha

SOURCES = {
    "original": ("phase4/model-benchmark/results.json",
                 "2165df5ffa3790763ff5161c72a6b72201d3e8cc48d5d6fcf06b497447c01ccb"),
    "repeat": ("fresh-release-gate-repeat/repeat-results.json",
               "ae447b1d3dd25b8b431d1e833d8d2c4f9bcec93aaf8dc479882f8af27491bc6a"),
}


def replay(source, root):
    evidence = root / "studies/release-v4/evidence"
    train, cal, dev, _ = load(source, evidence)
    chosen, model, _ = choose(train, cal)
    manifest = json.loads(checked(evidence / "split.json", "split.json"))
    history = [row for row in manifest if row["role"] == "history"]
    seen = set()
    result = {}
    pos = 0
    for key, (path, checksum) in SOURCES.items():
        data = (root / "evidence" / path).read_bytes()
        if sha(data) != checksum:
            raise ValueError("Wrong historical batch")
        batch = json.loads(data)["cases"]
        scores = model.decision_function([item["text"] for item in batch])
        rows = []
        for item, score in zip(batch, scores, strict=True):
            old = history[pos]
            pos += 1
            target = int(item["expected"] == "A")
            if (item["expected"] not in ["A","B"] or old["y"] != target or
                    old["group"] != item["slice"] or sha(item["text"].encode()) != old["input_hash"] or
                    old["id"] in seen):
                raise ValueError("Historical batch does not match the split")
            seen.add(old["id"])
            rows.append(dict(id=old["id"], group=item["slice"], truth=target,
                             score=float(score), candidate=int(score >= chosen["cutoff"])))
        results = {}
        for group in ("all", "priority", "standard"):
            part = [r for r in rows if group == "all" or r["group"] == group]
            results[group] = counts([r["truth"] for r in part], [r["candidate"] for r in part])
        result[key] = dict(summary=results, rows=rows)
    if pos != len(history) or pos != 360:
        raise ValueError("Incomplete replay")
    return {"scope": "Retrospective only. History informed the task and split. No fresh labels.",
            "chosen": chosen, **result}


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("csv", type=Path)
    args.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    args.add_argument("--out", type=Path, required=True)
    a = args.parse_args()
    result = replay(a.csv, a.root)
    print({key:result[key]["summary"] for key in SOURCES})
    a.out.write_text(json.dumps(result, indent=2, allow_nan=False)+"\n")
