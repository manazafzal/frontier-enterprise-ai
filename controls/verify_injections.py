"""Run the canonical input transformations through native local controls and compare exact evidence."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


def replay(root, check_only=False):
    frontier = root / "frontier"
    here = frontier / "controls"
    inj = here / "injections"
    release = frontier / "evidence/release-control-v1"
    pg_bin = os.environ.get("PG_BIN_DIR")
    pg_share = os.environ.get("PG_SHARE_DIR")
    cmds = [
        (
            ["python3", str(here / "gateway_failure_adapter.py")],
            inj / "gateway_failure_output.json",
        ),
        (
            ["python3", str(here / "register_failure_adapter.py")],
            inj / "decision-register-failure-results.json",
        ),
        (
            ["python3", str(release / "failure-injection.py")],
            release / "failure-injection-results.json",
        ),
        (
            [
                "python3",
                str(inj / "shared-proof-driver.py"),
                str(here / "failure_injectors.py"),
                str(root / "proof"),
                str(inj / "shared-proof-runner.mjs"),
            ],
            inj / "shared-proof-evidence.json",
        ),
        (
            [
                "python3",
                str(inj / "shared_failure_exercise.py"),
                "--lab-root",
                str(root / "lab"),
                "--injector-dir",
                str(here),
                "--pg-bin",
                pg_bin or "",
                "--pg-share",
                pg_share or "",
            ],
            inj / "shared_failure_results.json",
        ),
        (
            ["python3", str(here / "run_supporting.py"), "--root", str(root)],
            inj / "supporting-faults.json",
        ),
    ]
    result = []
    for argv, fixture in cmds:
        item = {"artifact": str(fixture.relative_to(frontier))}
        try:
            frozen = fixture.read_bytes()
            item["sha256"] = hashlib.sha256(frozen).hexdigest()
            if check_only:
                item["status"] = "NOT_RUN"
            else:
                if "shared_failure_exercise.py" in argv[1] and not (pg_bin and pg_share):
                    raise RuntimeError(
                        "PG_BIN_DIR and PG_SHARE_DIR must identify disposable PostgreSQL"
                    )
                proc = subprocess.run(
                    argv,
                    cwd=frontier,
                    capture_output=True,
                    timeout=300,
                    env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"),
                )
                if proc.returncode or proc.stdout != frozen:
                    raise RuntimeError("native exact replay mismatch or failure")
                item["status"] = "PASS"
        except (OSError, RuntimeError, subprocess.TimeoutExpired) as exc:
            item["status"] = "FAIL"
            item["error"] = str(exc)
        result.append(item)
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--root", type=Path, required=True)
    p.add_argument("--check-only", action="store_true")
    args = p.parse_args()
    results = replay(args.root.resolve(), args.check_only)
    print(json.dumps(results, indent=2))
    sys.exit(int(any(x["status"] == "FAIL" for x in results)))
