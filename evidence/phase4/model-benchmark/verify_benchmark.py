#!/usr/bin/env python3
"""Verify JSON and compare reruns, without treating invalid generations as binary predictions."""
import argparse
import json
from pathlib import Path
from run_benchmark import select, summary, MODELS

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("result", type=Path)
p.add_argument("--dataset", type=Path, required=True)
p.add_argument("--rerun", type=Path)
a = p.parse_args()
r = json.loads(a.result.read_text())
expected = select(a.dataset)
assert len(r["cases"]) == len(expected) == 120
for actual, reference in zip(r["cases"], expected):
    assert {k: actual[k] for k in reference} == reference
    for role, *_ in MODELS:
        out = actual[role]
        assert out["label"] == (out["output"].strip()
                               if out["output"].strip() in ("A", "B") else None)
        assert out["correct"] == (out["label"] == reference["expected"])
        assert len(out["prompt_sha256"]) == 64
for role, *_ in MODELS:
    assert summary(r["cases"], role) == r["results"][role]
for section, values in r["paired_correctness"].items():
    rows = [x for x in r["cases"] if section == "overall" or x["slice"] == section]
    pairs = [(x["baseline"]["correct"], x["candidate"]["correct"]) for x in rows]
    assert values == {"candidate_wins": pairs.count((False, True)),
                      "baseline_wins": pairs.count((True, False)),
                      "both_correct": pairs.count((True, True)),
                      "both_wrong": pairs.count((False, False))}
if a.rerun:
    second = json.loads(a.rerun.read_text())
    assert r["cases"] == second["cases"], "Case-level model outputs differ from rerun"
    assert r["results"] == second["results"]
    assert r["paired_correctness"] == second["paired_correctness"]
    print("PASS exact 120/120 paired cases and all output token IDs identical on rerun")
print("PASS 120 source records, strict generations, label correctness and all paired summary counts")
