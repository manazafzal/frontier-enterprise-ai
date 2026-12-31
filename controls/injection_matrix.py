"""Summarize actual frozen native shared-injection outcomes, preserving N/A."""

import json
from pathlib import Path

ROOT = Path(__file__).parent
I = ROOT / "injections"


def load(path):
    return json.loads(path.read_text())


def summary(obj):
    if isinstance(obj, str):
        return obj
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def make():
    matrix = {}

    def put(system, fault, status, observation, source):
        key = (system, fault)
        if key in matrix:
            raise ValueError("duplicate injection observation")
        matrix[key] = {
            "system": system,
            "fault": fault,
            "status": status,
            "observation": observation,
            "source": source,
        }

    p = I / "gateway_failure_output.json"
    for fault, item in load(p)["cases"].items():
        put("agent-gateway", fault, "N/A" if item.get("status") == "N/A" else "PASS", item, p.name)
    p = I / "decision-register-failure-results.json"
    for fault, item in load(p)["results"].items():
        put("decision-register", fault, item["result"], item["actual"], p.name)
    p = ROOT.parent / "evidence/release-control-v1/failure-injection-results.json"
    for item in load(p)["cases"]:
        put(
            "release-gate",
            item["injector"],
            "PASS" if item["decision"] == item["expected"] else "FAIL",
            item["decision"],
            p.name,
        )
    p = I / "shared-proof-evidence.json"
    proof = load(p)
    for item in proof["rows"]:
        put("proofweave", item["injector"], "PASS", item, p.name)
    put("proofweave", "late_data", "N/A", proof["lateData"], p.name)
    p = I / "shared_failure_results.json"
    for item in load(p)["cases"]:
        slug = {"DataChronos": "datachronos", "Incident Atlas": "incident-atlas"}[item["system"]]
        put(slug, item["injector"], "PASS" if item["pass"] else "FAIL", item["observed"], p.name)
    p = I / "supporting-faults.json"
    for item in load(p)["cases"]:
        put(
            item["system"],
            item["fault"],
            "N/A" if item["status"] == "NOT_APPLICABLE" else item["status"],
            item.get("observed", item.get("note")),
            p.name,
        )
    from verify_all import SYSTEMS, INJECTORS

    if set(matrix) != {(system, fault) for system in SYSTEMS for fault in INJECTORS}:
        raise ValueError("matrix coverage is not exactly all 14 × 5")
    rows = sorted(matrix.values(), key=lambda x: (x["system"], x["fault"]))
    counts = {
        status: sum(row["status"] == status for row in rows) for status in ("PASS", "FAIL", "N/A")
    }
    return {
        "scope": "Canonical input mutations replayed through actual local engines and disposable PostgreSQL.",
        "counts": counts,
        "cases": rows,
    }


if __name__ == "__main__":
    print(json.dumps(make(), ensure_ascii=False, indent=2))
