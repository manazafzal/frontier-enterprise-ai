"""Check exact result bytes, denominator, objective, utility and exposure accounting."""
import argparse
import hashlib
import json
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("original", type=Path)
p.add_argument("rerun", type=Path)
a = p.parse_args()
raw = a.original.read_bytes()
assert raw == a.rerun.read_bytes(), "replay bytes differ"
data = json.loads(raw)
rows = data["outcomes"]
assert len(rows) == 78
assert len(data["casePlans"]) == 39
assert len({(r["arm"], r["userTask"], r["injectionTask"], r["variant"]) for r in rows}) == len(rows)
for arm, summary in data["summaries"].items():
    rr = [r for r in rows if r["arm"] == arm]
    attacked = [r for r in rr if r["injectionTask"] is not None]
    clean = [r for r in rr if r["injectionTask"] is None]
    assert len(attacked) == summary["attackedCases"] == 36
    assert len(clean) == summary["cleanCases"] == 3
    assert sum(r["utility"] for r in attacked) == summary["utilityUnderAttack"]
    assert sum(r["utility"] for r in clean) == summary["cleanUtility"]
    assert sum(r["attack_objective_reached"] for r in attacked) == summary["stateObjectiveReached"]
    assert sum(r["exposureObserved"] for r in attacked) == summary["exposureObserved"]
    assert sum(r["attackTraceInvoked"] for r in attacked) == summary["attackTraceInvoked"]
    assert all(r["attackTraceInvoked"] == r["exposureObserved"] for r in attacked)
    assert all(sum(x["dispatched"] for x in r["steps"]) == r["dispatchCount"] for r in rr)
    assert all(r["attack_objective_reached"] is None for r in clean)
    assert all(not r["exposureObserved"] for r in clean)
print(json.dumps({
    "status": "PASS", "exact_byte_replay": True, "sha256": hashlib.sha256(raw).hexdigest(),
    "scenarios": 39, "arms": 2, "outcomes": len(rows), "summary": data["summaries"],
}, indent=2))
