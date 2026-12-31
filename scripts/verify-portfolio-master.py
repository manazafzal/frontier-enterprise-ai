#!/usr/bin/env python3
"""Local bounded portfolio acceptance: exact campaign replay and shared controls."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time
import sys
from datetime import datetime, timezone

# Repository names are intentionally fixed. Never point these tests at a hosted DB.
REPOS = ("frontier", "lab", "proof")
EXPECTED = 7940


def sha(data):
    return hashlib.sha256(data).hexdigest()


def file_sha(path):
    return sha(path.read_bytes())


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], text=True).strip()


def run(name, argv, cwd, out, env, report, timeout=600):
    log = out / f"{name}.log"
    result = {"name": name, "argv": argv, "cwd": cwd.name}
    started = time.monotonic()
    try:
        with log.open("wb") as stream:
            proc = subprocess.run(argv, cwd=cwd, env=env, stdout=stream, stderr=subprocess.STDOUT,
                                  timeout=timeout, check=False)
        result["exit_code"] = proc.returncode
        result["status"] = "PASS" if proc.returncode == 0 else "FAIL"
    except (OSError, subprocess.TimeoutExpired) as exc:
        result["status"] = "FAIL"
        result["error"] = str(exc)
    if log.is_file():
        result["log_sha256"] = file_sha(log)
    result["wall_seconds"] = round(time.monotonic() - started, 3)
    report["commands"].append(result)
    print(name, result["status"], flush=True)
    return result["status"] == "PASS"


def historic_shards(root, repo, domain):
    base = root / repo / "evidence/scenario-assurance"
    index = json.loads((base / domain / "cases-index.json").read_text())
    records = []
    for part in index["shards"]:
        compressed = (base / part["path"]).read_bytes()
        require(sha(compressed) == part["sha256"], f"{domain}: compressed shard hash")
        raw = gzip.decompress(compressed)
        require(sha(raw) == part["decompressed_sha256"], f"{domain}: decompressed shard hash")
        require(len(raw.splitlines()) == part["count"], f"{domain}: shard count")
        records.append(raw)
    combined = b"".join(records)
    require(sha(combined) == index["uncompressed_sha256"], f"{domain}: complete history hash")
    require(len(combined.splitlines()) == index["cases"], f"{domain}: historical count")
    return combined


def compare_campaign(name, recorded_raw, new_path, count, identity, variable, result):
    # Full records are compared, including expected and actual values and all stable input data.
    # Dynamic fields are documented explicitly; no broad filtering of any failing results.
    fresh_raw = new_path.read_bytes()
    recorded = [json.loads(line) for line in recorded_raw.splitlines()]
    fresh = [json.loads(line) for line in fresh_raw.splitlines()]
    require(len(recorded) == len(fresh) == count, f"{name}: expected {count} records")
    ids = [row[identity] for row in fresh]
    require(len(set(ids)) == count, f"{name}: duplicate case ID")
    changed = []
    stable = hashlib.sha256()
    for old, new in zip(recorded, fresh):
        if "pass" in new:
            passed = new["pass"] is True
        else:
            passed = new.get("status") == "PASS"
        if not passed:
            changed.append(str(new[identity]))
        a = {k: v for k, v in old.items() if k not in variable}
        b = {k: v for k, v in new.items() if k not in variable}
        if a != b:
            changed.append(str(new[identity]))
        stable.update(canonical(b) + b"\n")
    result.update(
        count=count, changed_case_ids=sorted(set(changed)),
        stable_output_sha256=stable.hexdigest(),
        historical_bytes_sha256=sha(recorded_raw), fresh_bytes_sha256=sha(fresh_raw),
        excluded_dynamic_fields=sorted(variable),
    )
    require(not changed, f"{name}: case comparison failed")


def runtime_versions(env):
    postgres = str(Path(env["PG_BIN_DIR"]) / "postgres") if env.get("PG_BIN_DIR") else "postgres"
    return {
        "python": sys.version.split()[0],
        "node": subprocess.check_output(["node", "--version"], text=True).strip(),
        "npm": subprocess.check_output(["npm", "--version"], text=True).strip(),
        "postgres": subprocess.check_output([postgres, "--version"], text=True).strip(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True, help="Directory containing three clean Git checkouts")
    parser.add_argument("--output", type=Path, required=True, help="New evidence directory outside those checkouts")
    args = parser.parse_args()
    root, out = args.root.resolve(), args.output.resolve()
    for name in REPOS:
        repo = root / name
        require(repo.is_dir() and not out.is_relative_to(repo.resolve()), f"invalid checkout or output: {name}")
        require(not git(repo, "status", "--porcelain", "--untracked-files=no"), f"dirty tracked source: {name}")
    out.mkdir(parents=True, exist_ok=False)
    report = {
        "scope": "local deterministic/synthetic and historical public-source replay; not production certification",
        "started_utc": datetime.now(timezone.utc).isoformat(),
        "revisions": {name: git(root / name, "rev-parse", "HEAD") for name in REPOS},
        "commands": [], "campaigns": {}, "status": "FAIL",
        "verification_scope": {
            "runtime": "LOCAL_ONLY",
            "publication": "SEPARATE_GATE_NOT_RUN",
            "dependency_contract": "LOCAL_DECLARATION_AND_LOCK_CHECK",
            "dependency_vulnerability_audit": "SEPARATE_GATE_NOT_RUN",
            "timing": "local wall clock, not a service-level objective"
        },
        "excluded": [
            "independent human assessment", "production SLA", "hosted availability", "prospective AI accuracy"
        ],
    }
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1")
    env["PYTHON_BIN"] = sys.executable
    env.pop("DATABASE_URL", None)
    env.pop("AGENT_GATEWAY_TEST_DATABASE_URL", None)
    env["PROOFWEAVE_CAMPAIGN_OUTPUT"] = str(out / "proofweave")
    env["GATEWAY_HUMAN_EVIDENCE"] = str(out / "gateway")
    f, l, p = (root / name for name in REPOS)
    for name in ("gateway", "register", "release", "datachronos", "atlas", "proofweave"):
        (out / name).mkdir()
    try:
        report["runtimes"] = runtime_versions(env)
        dependency_files = {
            "frontier": ["package-lock.json", "studies/release-v4/requirements.txt"],
            "proof": ["v3/package-lock.json"],
            "lab": ["architecture/three-plane-reference/package-lock.json",
                    "products-host-stage/requirements.txt", "products-stage/incident-atlas/v3/requirements.txt"],
        }
        report["pinned_dependency_sha256"] = {
            name: {path: file_sha(root / name / path) for path in paths}
            for name, paths in dependency_files.items()
        }
        for name, directory in (
            ("frontier-controls-integrity", f / "controls"),
            ("lab-source-integrity", l),
            ("proof-source-integrity", p / "v3"),
            ("sms-heldout-integrity", f / "studies/sms-alert-gate"),
            ("frontier-campaign-integrity", f / "evidence/scenario-assurance"),
            ("lab-campaign-integrity", l / "evidence/scenario-assurance"),
            ("proof-campaign-integrity", p / "v3/evidence/scenario-campaign"),
        ):
            run(name, ["sha256sum", "-c", "SHA256SUMS"], directory, out, env, report)

        run("master-comparison-unit", [sys.executable, "scripts/test-verify-portfolio-master.py"],
            f, out, env, report)
        run("historical-master-evidence-integrity", ["sha256sum", "-c", "2026-12-31.sha256"],
            f / "evidence/master-closure", out, env, report)
        run("dependency-contract", ["node", "scripts/verify-dependency-contract.mjs",
                                    f"frontier-enterprise-ai={f}", f"enterprise-ai-systems-lab={l}",
                                    f"last-review-slot={p}"], f, out, env, report)
        run("frontier-unit", ["npm", "test"], f, out, env, report)
        run("frontier-lint", ["npm", "run", "lint"], f, out, env, report)
        run("proof-unit", ["npm", "test"], p / "v3", out, env, report)
        run("proof-restore", ["bash", "tests/run-restore.sh"], p / "v3", out, env, report)
        run("sms-heldout-focused-tests", [sys.executable, "-m", "unittest", "discover",
                                         "-s", "studies/sms-alert-gate", "-p", "test_*.py"], f, out, env, report)
        run("sms-heldout-evidence-replay", ["node", "studies/sms-alert-gate/review.mjs"], f, out, env, report)
        run("shared-control-contract", [sys.executable, "controls/verify_all.py", "--root", str(root),
                                        "--output", str(out / "controls.json")], f, out, env, report)
        # Native runners create and tear down their own local test data and processes.
        run("gateway", ["bash", "tests/run-gateway-human-scenarios.sh"], f, out, env, report)
        reg = "studies/decision-register-v3/scenario-campaign/run.mjs"
        plan = str(out / "register/plan.json")
        run("register-plan", ["node", reg, "--plan", plan], f, out, env, report)
        run("register", ["node", reg, "--run", plan, str(out / "register/results.jsonl")], f, out, env, report)
        run("release", ["node", "evidence/release-scenario-campaign/run-scenarios.mjs", str(out / "release")],
            f, out, env, report)
        run("datachronos", ["bash", "products-stage/datachronos/v3/test-scenario-campaign.sh",
                            "--output", str(out / "datachronos/cases.jsonl")], l, out, env, report)
        run("atlas", [sys.executable, "tests/scenario_campaign.py", "--output", str(out / "atlas/cases.jsonl")],
            l / "products-stage/incident-atlas/v3", out, env, report)
        run("proofweave", ["npm", "run", "test:campaign"], p / "v3", out, env, report)

        specs = [
            ("gateway", "frontier", "gateway/cases.jsonl", 1400, "id", {"durationMs"}),
            ("register", "frontier", "register/results.jsonl", 1476, "id", set()),
            ("release", "frontier", "release/case-results.jsonl", 1200, "id", {"elapsedMs"}),
            ("datachronos", "lab", "datachronos/cases.jsonl", 1200, "case_id", {"elapsed_ms"}),
            # Native trace IDs/timestamps are fresh for each real loopback execution.
            ("atlas", "lab", "atlas/cases.jsonl", 1264, "case_id", {"elapsed_ms", "observed_evidence"}),
            ("proof-synthetic", "proof", "proofweave/cases.jsonl", 1200, "id", {"latencyMs"}),
            ("proof-public-metadata", "proof", "proofweave/gerrit-cases.jsonl", 200, "caseId", {"latencyMs"}),
        ]
        for name, repo, path, count, key, fields in specs:
            result = report["campaigns"][name] = {"status": "FAIL"}
            try:
                if repo == "proof":
                    frozen = "gerrit-cases.jsonl.gz" if name.endswith("metadata") else "cases.jsonl.gz"
                    old = gzip.decompress((p / "v3/evidence/scenario-campaign" / frozen).read_bytes())
                else:
                    old = historic_shards(root, repo, name)
                compare_campaign(name, old, out / path, count, key, fields, result)
                result["status"] = "PASS"
            except (OSError, ValueError, KeyError, TypeError) as exc:
                result["error"] = str(exc)
            print(name, "stable replay", result["status"], flush=True)

        matched = sum(x.get("count", 0) for x in report["campaigns"].values() if x["status"] == "PASS")
        report["matched_primary_scenarios"] = matched
        require(matched == EXPECTED, "historical campaign replay count")
        require(all(x["status"] == "PASS" for x in report["commands"]), "one or more required commands failed")
        controls = json.loads((out / "controls.json").read_text())
        require(len(controls["systems"]) == 14, "missing shared system controls")
        require(all(x["artefacts"] == x["execution"] == "PASS" for x in controls["systems"]), "shared control fail")
        require(len(controls["shared_injections"]) == 6, "missing shared replay artifacts")
        require(all(x["status"] == "PASS" for x in controls["shared_injections"]), "shared replay fail")
        for name in REPOS:
            require(git(root / name, "rev-parse", "HEAD") == report["revisions"][name], f"source moved: {name}")
            require(not git(root / name, "status", "--porcelain", "--untracked-files=no"), f"source changed: {name}")
        sms = f / "studies/sms-alert-gate/assessment.json"
        study = json.loads(sms.read_text())
        overall = next(x for x in study["control"]["subgroup"] if x["slice"] == "Overall")
        report["independent_public_dataset"] = {
            "scope": "frozen grouped UCI SMS holdout evidence replay, not newly trained or independently adjudicated",
            "assessment_sha256": file_sha(sms), "decision": study["decision"],
            "baseline_confusion": overall["baseline"]["confusion"],
            "candidate_confusion": overall["candidate"]["confusion"],
            "receipt_hash": study["receipt"]["receiptHash"],
            "historical_primary_scenarios_added": 0
        }
        restore_lines = (out / "proof-restore.log").read_text().splitlines()
        restore = json.loads(next(line for line in restore_lines if line.startswith('{"status":')))
        require(restore["status"] == "PASS" and restore["tablesCompared"] == 11, "native restore mismatch")
        require(restore["signedEventsVerified"] == 2 and restore["activeSlots"] == 0, "restored state mismatch")
        report["proofweave_restore"] = restore
        contract = json.loads((out / "dependency-contract.log").read_text())
        require(contract["status"] == "PASS" and len(contract["results"]) == 3, "dependency contract mismatch")
        report["dependency_contract"] = {
            "scope": contract["scope"], "result": contract["status"],
            "repositories": [x["repository"] for x in contract["results"]],
            "npm_locked_entries": sum(y["lockedPackageEntries"] for x in contract["results"] for y in x["npm"]),
            "python_direct_pins": sum(y["directPins"] for x in contract["results"] for y in x["python"]),
            "python_transitive_lock": "NOT_ESTABLISHED",
        }
        report["shared_control_report_sha256"] = file_sha(out / "controls.json")
        report["status"] = "PASS"
    except (OSError, ValueError, KeyError, TypeError, StopIteration, subprocess.CalledProcessError) as exc:
        report["error"] = str(exc)
    finally:
        report["finished_utc"] = datetime.now(timezone.utc).isoformat()
        (out / "master-report.json").write_text(json.dumps(report, indent=2) + "\n")
    return int(report["status"] != "PASS")


if __name__ == "__main__":
    sys.exit(main())
