#!/usr/bin/env python3
"""Verify frozen artefacts and run the explicitly listed local critical paths."""
import argparse
import json
import os
import subprocess
import sys
import hashlib
import re
from pathlib import Path

from receipt import file_under, load_json, sha256_file, verify
from verify_injections import replay

SYSTEMS = {
    "agent-gateway": "frontier",
    "release-gate": "frontier",
    "decision-register": "frontier",
    "proofweave": "proof",
    "datachronos": "lab",
    "incident-atlas": "lab",
    "contractops": "lab",
    "revenue-reconcile": "lab",
    "dispute-trace": "lab",
    "ledgertrace": "frontier",
    "gridshift-live": "frontier",
    "filingverifier": "frontier",
    "causalguard": "frontier",
    "labelforge": "frontier",
}
INJECTORS = {
    "late_data",
    "missing_field",
    "schema_drift",
    "capacity_exhaustion",
    "conflicting_evidence",
}
REQUIRED_TEXT = (
    "allowed",
    "forbidden",
    "required_evidence",
    "incomplete_evidence",
    "fail_closed",
    "resource_bound",
    "receipt_scope",
    "engineering_decision",
    "residual_risk",
    "dependencies",
)


def nonblank(value):
    return type(value) is str and bool(value.strip())


def validate_card(card, slug, repository):
    if card["system"] != slug or card["repository"] != SYSTEMS[slug]:
        raise ValueError("system/repository mismatch")
    for field in REQUIRED_TEXT:
        if not nonblank(card.get(field)):
            raise ValueError(f"missing {field}")
    if card["readiness"] not in ("LOCAL_VERIFIED", "PARTIAL", "BLOCKED"):
        raise ValueError("invalid readiness")
    if card["readiness"] != "LOCAL_VERIFIED" and not nonblank(card.get("blocker")):
        raise ValueError("unverified control requires blocker")
    artifacts = card["artifacts"]
    if not artifacts:
        raise ValueError("no frozen artefacts")
    names = set()
    for artifact in artifacts:
        name = artifact["path"]
        if name in names:
            raise ValueError("duplicate artefact")
        names.add(name)
        if sha256_file(file_under(repository, name)) != artifact["sha256"]:
            raise ValueError(f"digest mismatch: {name}")
    if not {"input", "output"}.issubset({item["role"] for item in artifacts}):
        raise ValueError("must identify input and output artefacts")
    if set(card["injections"]) != INJECTORS:
        raise ValueError("missing failure-injector coverage mapping")
    for injector, result in card["injections"].items():
        if result["status"] not in ("TESTED", "NOT_APPLICABLE", "PENDING") or not nonblank(
            result["reference"]
        ):
            raise ValueError(f"invalid injection entry: {injector}")
        if result["status"] == "TESTED":
            file_under(Path(__file__).resolve().parent.parent, result["reference"])
        if card["readiness"] == "LOCAL_VERIFIED" and result["status"] == "PENDING":
            raise ValueError("pending injection on a verified card")
    cases = card["cases"]
    if not 5 <= len(cases) <= 8:
        raise ValueError("five to eight named cases required")
    seen, previous, negative = set(), None, False
    for case in cases:
        for field in ("name", "input", "decision", "why", "residual_risk", "test_reference"):
            if not nonblank(case.get(field)):
                raise ValueError(f"missing case {field}")
        if case["name"] in seen:
            raise ValueError("duplicate name")
        seen.add(case["name"])
        negative |= case["decision"] in (
            "HOLD",
            "DENY",
            "BLOCK",
            "UNKNOWN",
            "REVIEW",
            "REJECT",
            "WITHHELD",
            "COMPUTE_WITHHELD",
            "PARTIAL",
            "STALE_REVIEW_REQUIRED",
            "ABSTAIN",
            "REFUSE",
            "INSUFFICIENT_EVIDENCE",
            "QUARANTINE",
            "INVALID",
        )
        file_under(repository, case["test_reference"])
        envelope = case["receipt"]
        if (
            envelope["payload"]["system"] != slug
            or envelope["payload"]["decision"] != case["decision"]
        ):
            raise ValueError("receipt case mismatch")
        if envelope["payload"]["case_id"] != case["name"]:
            raise ValueError("receipt ID mismatch")
        previous = verify(envelope, repository, previous)
    if not negative:
        raise ValueError("missing negative evidence")
    for command in card["commands"]:
        directory = (repository / command["cwd"]).resolve()
        if not directory.is_relative_to(repository.resolve()) or not directory.is_dir():
            raise ValueError("invalid working directory")
        argv = command["argv"]
        if (
            not argv
            or argv[0] not in ("node", "python3", "bash", "npm")
            or not all(nonblank(x) for x in argv)
        ):
            raise ValueError("invalid bounded local command")
        if (
            type(command["timeout_seconds"]) is not int
            or not 1 <= command["timeout_seconds"] <= 1800
        ):
            raise ValueError("invalid command timeout")
    if not card["commands"]:
        raise ValueError("missing critical path")
    return previous


def verify_observations(stdout, spec, repository):
    """Check emitted structured observations against frozen exact result records.

    TAP may prefix diagnostic lines with '# '. Only explicit marker rows count;
    no interpretation of human-readable test summaries as native receipts.
    """
    expected = load_json(file_under(repository, spec["fixture"]))
    for part in spec["collection"]:
        expected = expected[part]
    keyed = {row[spec["id_key"]]: row[spec["observed_key"]] for row in expected}
    wanted = set(spec["ids"])
    if not wanted or not wanted <= set(keyed):
        raise ValueError("invalid exact observation selection")
    observed = {}
    prefix = spec["prefix"]
    for line in stdout.splitlines():
        line = re.sub(r"^# ", "", line)
        if not line.startswith(prefix):
            continue
        case_id, raw = line[len(prefix) :].split(" ", 1)
        if case_id not in wanted:
            continue
        if case_id in observed:
            raise ValueError("duplicate exact replay observation")
        observed[case_id] = json.loads(raw)
    if set(observed) != wanted or any(observed[k] != keyed[k] for k in wanted):
        raise ValueError("exact replay observation mismatch")
    stable = json.dumps(
        observed, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).encode("utf-8")
    return {"matched": len(observed), "sha256": hashlib.sha256(stable).hexdigest()}


def verify_named_tests(stdout, stderr, spec, repository):
    expected = load_json(file_under(repository, spec["fixture"]))["cases"]
    wanted = {x["name"] for x in expected if x["result"] == "PASS"}
    if len(wanted) != len(expected):
        raise ValueError("recorded test results are not all unique passes")
    if spec["format"] == "tap":
        observed = set(re.findall(r"^ok \d+ - (.*)$", stdout, re.MULTILINE))
    elif spec["format"] == "unittest":
        observed = set(re.findall(r"^(test_\w+) \(.*?\) \.\.\. ok$", stderr, re.MULTILINE))
    else:
        raise ValueError("unsupported test reporter")
    if observed != wanted:
        raise ValueError("named test replay mismatch")
    stable = json.dumps(sorted(observed), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return {"matched_test_assertions": len(observed), "sha256": hashlib.sha256(stable).hexdigest()}


def verify_all(root, manifest_dir, check_only, selected):
    results = []
    for system, repo in SYSTEMS.items():
        if selected and system not in selected:
            continue
        report = {"system": system, "repository": repo, "artefacts": "FAIL", "execution": "NOT_RUN"}
        try:
            card = load_json(manifest_dir / f"{system}.json")
            repository = (root / repo).resolve()
            report["recorded_chain_head"] = validate_card(card, system, repository)
            report["artefacts"] = "PASS"
            report["readiness"] = card["readiness"]
            if not check_only:
                report["commands"] = []
                for command in card["commands"]:
                    env = dict(
                        os.environ,
                        PYTHONDONTWRITEBYTECODE="1",
                        OMP_NUM_THREADS="1",
                        OPENBLAS_NUM_THREADS="1",
                        PYTHONPATH=".",
                    )
                    proc = subprocess.run(
                        command["argv"],
                        cwd=repository / command["cwd"],
                        env=env,
                        capture_output=True,
                        text=True,
                        timeout=command["timeout_seconds"],
                    )
                    report["commands"].append(
                        {
                            "argv": command["argv"],
                            "exit_code": proc.returncode,
                            "output_tail": (proc.stdout + proc.stderr)[-2000:],
                        }
                    )
                    if proc.returncode:
                        raise RuntimeError("critical-path check failed")
                    if "named_tests" in command:
                        report["commands"][-1]["assertion_replay"] = verify_named_tests(
                            proc.stdout, proc.stderr, command["named_tests"], repository
                        )
                    if "stdout_fixture" in command:
                        frozen = file_under(repository, command["stdout_fixture"]).read_bytes()
                        actual = proc.stdout.encode("utf-8")
                        if actual != frozen:
                            raise ValueError("exact replay bytes mismatch")
                        report["commands"][-1]["exact_replay"] = {
                            "sha256": hashlib.sha256(actual).hexdigest()
                        }
                    if "observations" in command:
                        report["commands"][-1]["exact_replay"] = verify_observations(
                            proc.stdout, command["observations"], repository
                        )
                report["execution"] = "PASS"
        except (
            OSError,
            ValueError,
            RuntimeError,
            KeyError,
            TypeError,
            subprocess.TimeoutExpired,
        ) as exc:
            report["error"] = str(exc)
            if report["artefacts"] == "PASS":
                report["execution"] = "FAIL"
        results.append(report)
        print(json.dumps(report, ensure_ascii=False))
    return results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--check-only", action="store_true")
    parser.add_argument("--system", action="append", choices=SYSTEMS)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    results = verify_all(
        args.root.resolve(), Path(__file__).parent / "systems", args.check_only, args.system
    )
    if not args.system:
        injection_results = replay(args.root.resolve(), args.check_only)
        print(json.dumps({"shared_injections": injection_results}))
    else:
        injection_results = []
    if args.output:
        args.output.write_text(
            json.dumps({"systems": results, "shared_injections": injection_results}, indent=2)
            + "\n"
        )
    return int(
        any(x["status"] == "FAIL" for x in injection_results)
        or any(
            x["artefacts"] != "PASS"
            or x.get("readiness") != "LOCAL_VERIFIED"
            or (not args.check_only and x["execution"] != "PASS")
            for x in results
        )
    )


if __name__ == "__main__":
    sys.exit(main())
