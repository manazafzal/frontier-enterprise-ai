"""Canonical shared failure transforms applied to the Release Gate controlled HTTP entry."""
import argparse
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.request


def digest(value):
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode()).hexdigest()


def read_cases(repo):
    code = ("import {cases} from './evidence/release-control-v1/cases.mjs';"
            "process.stdout.write(JSON.stringify(cases()[0].input));")
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e", code], cwd=repo))


def source(value, description):
    return {"name": description, "sha256": digest(value)}


def near_capacity(base):
    request = deepcopy(base)
    for group in request["requiredSlices"]:
        rows = [r for r in request["rows"] if r["slice"] == group]
        count = len(rows) * 59 // 100
        for i, row in enumerate(rows):
            truth = int(i < count)
            row["truth"] = row["candidate"] = truth
            idx = i if truth else i - count
            row["baseline"] = 1 - truth if idx % 20 == 19 else truth
        ref = [r for r in request["reference"]["rows"] if r["slice"] == group]
        for i, row in enumerate(ref):
            row["truth"] = int(i < len(ref) * 59 // 100)
    request["reference"]["source"] = source(request["reference"]["rows"], "synthetic near-capacity reference")
    request["evaluationSource"] = source(request["rows"], "synthetic near-capacity paired predictions")
    return request


def run(repo):
    sys.path.insert(0, str(repo / "controls"))
    from failure_injectors import (late_data, missing_field, schema_drift,
                                  capacity_exhaustion, conflicting_evidence)

    healthy = read_cases(repo)
    missing = deepcopy(healthy)
    missing["rows"][0] = missing_field(missing["rows"][0], "candidate")
    drift = deepcopy(healthy)
    drift["rows"][0] = schema_drift(drift["rows"][0], "truth", "referenceLabel")
    conflict = deepcopy(healthy)
    original = conflict["rows"].pop(0)
    conflict["rows"] = conflicting_evidence(original, "truth", 1 - original["truth"]) + conflict["rows"]
    conflict["expectedPairsBySlice"][original["slice"]] += 1
    reverse = deepcopy(healthy)
    reverse["rows"] = late_data(reverse["rows"])

    capacity_base = near_capacity(healthy)
    capacity = deepcopy(capacity_base)
    group = capacity["requiredSlices"][0]
    rows = [r for r in capacity["rows"] if r["slice"] == group]
    limit = len(rows) * 60 // 100
    requested = capacity_exhaustion(limit)
    added = requested - sum(r["candidate"] == 1 for r in rows)
    for row in [r for r in rows if r["candidate"] == 0][:added]:
        row["candidate"] = 1

    for name, case in (("missing field", missing), ("schema drift", drift),
                       ("conflicting evidence", conflict), ("capacity exhaustion", capacity)):
        case["evaluationSource"] = source(case["rows"], "synthetic injected " + name)
    # Reversal does not change source facts or digest. The raw request digest still differs.

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = subprocess.Popen(["node", "local.mjs"], cwd=repo, env={
        "PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "FRONTIER_LOCAL_PORT": str(port),
    }, stdout=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/api/frontier/v1/"
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(base + "health", timeout=.2).close()
                break
            except OSError:
                time.sleep(.05)
        else:
            raise RuntimeError("Canonical loopback server not ready")

        def submit(request):
            message = urllib.request.Request(
                base + "run/evaldiff",
                data=json.dumps(request, separators=(",", ":")).encode(),
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(message, timeout=10) as response:
                assert response.status == 200
                return json.load(response)["result"]

        healthy_out, near_out = submit(healthy), submit(capacity_base)
        assert healthy_out["decision"] == near_out["decision"] == "PASS"
        results = []
        inputs = [
            ("late_data", reverse, "PASS", [],
             "Reverse paired row order; temporal ingestion is not part of this batch evaluator."),
            ("missing_field", missing, "BLOCK", ["INVALID_EVALUATION_ROW"],
             "Drop one candidate field; the intended observation cannot silently disappear."),
            ("schema_drift", drift, "BLOCK", ["INVALID_EVALUATION_ROW"],
             "Rename truth field; incompatible prediction schema must not be coerced."),
            ("capacity_exhaustion", capacity, "BLOCK", ["ABSOLUTE_CONTROL_FAILED"],
             "Request exactly one more review than the standard slice capacity limit."),
            ("conflicting_evidence", conflict, "BLOCK", ["INVALID_EVALUATION_ROW"],
             "Same ID has contradictory truth. Reject rather than pick one or double count."),
        ]
        for name, request, expected, reasons, interpretation in inputs:
            out = submit(request)
            assert out["decision"] == expected
            controls = out["details"]["control"]
            assert controls["reasonCodes"] == reasons
            receipt = out["details"]["controlReceipt"]
            assert receipt["decision"] == expected
            observation = {"reasonCodes": reasons}
            if name == "late_data":
                before = healthy_out["details"]
                assert controls == before["control"]
                assert receipt["outputHash"] == before["controlReceipt"]["outputHash"]
                assert receipt["requestHash"] != before["controlReceipt"]["requestHash"]
                assert receipt["evidenceHashes"] == before["controlReceipt"]["evidenceHashes"]
                observation["normalizedEvidenceAndOutcomeUnchanged"] = True
                observation["rawRequestOrderRecorded"] = True
            if name == "capacity_exhaustion":
                candidate = next(x["candidate"] for x in controls["subgroup"] if x["slice"] == group)
                metric = candidate["metrics"]["reviewerCapacity"]
                assert metric["numerator"] == requested and metric["denominator"] == len(rows)
                assert candidate["reasons"] == ["reviewerCapacity"]
                assert out["metrics"]["relativeDecision"] == "PASS"
                assert controls["shift"]["decision"] == "PASS"
                observation["reviewerCapacity"] = metric
            results.append({
                "injector": name, "status": "TESTED", "decision": expected, "expected": expected,
                "interpretation": interpretation, "observation": observation,
                "receiptHash": receipt["receiptHash"], "inputHash": receipt["requestHash"],
                "policyHash": receipt["policyHash"], "outputHash": receipt["outputHash"],
            })
        return {"scope": "Synthetic ordinary-input scenarios, actual loopback controlled endpoint.",
                "temporalScope": "Late data is row-order invariance only, not a temporal mutation or arrival SLA.",
                "controls": {"healthy": healthy_out["decision"], "nearCapacity": near_out["decision"]},
                "cases": results}
    finally:
        server.terminate()
        server.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--record", type=Path)
    parser.add_argument("--expected", type=Path, default=Path(__file__).with_name("failure-injection-results.json"))
    args = parser.parse_args()
    artifact = json.dumps(run(args.repo.resolve()), indent=2, ensure_ascii=False) + "\n"
    if args.record:
        args.record.write_text(artifact)
    else:
        assert artifact == args.expected.read_text(), "Exact injection replay drift"
    print(artifact, end="")


if __name__ == "__main__":
    main()
