#!/usr/bin/env python3
"""Exercise canonical ordinary failure transforms through Register's executable controls."""
import argparse
import json
import subprocess
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parent.parent)
    args = parser.parse_args()
    root = args.repo.resolve()
    sys.path.insert(0, str(root / "controls"))
    from failure_injectors import (
        capacity_exhaustion, conflicting_evidence, late_data, missing_field, schema_drift,
    )

    facts = {
        "date": "current", "appEntity": "yes", "arranged": "yes",
        "personal": "yes", "significant": "yes", "role": "sole",
    }
    plan = {
        "missing_field": missing_field(facts, "personal"),
        "schema_drift": schema_drift(facts, "role", "renamedRole"),
        "capacity_exhaustion": capacity_exhaustion(4),
        "conflicting_evidence": conflicting_evidence({"personal": "yes"}, "personal", "no"),
        "late_data": late_data([{"version": 1, "personal": "yes"}, {"version": 2, "personal": "no"}]),
    }
    result = subprocess.run(
        ["node", str(Path(__file__).with_name("register_failure_native.mjs")), str(root)],
        input=json.dumps(plan, sort_keys=True), capture_output=True, text=True,
        cwd=root, timeout=30, check=True,
    )
    parsed = json.loads(result.stdout)
    assert set(parsed["results"]) == set(plan), "all transformations must run"
    print(json.dumps(parsed, sort_keys=True, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
