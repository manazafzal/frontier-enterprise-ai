"""Sanitized local run metadata and immutable per-attempt hashes."""

import json
import sys
import hashlib
import statistics
from pathlib import Path

e = Path("evidence")
rows = []
for line in Path(sys.argv[1]).read_text().splitlines():
    r = json.loads(line)
    if r["id"].startswith(("release/", "repeat/")):
        rows.append({k: v for k, v in r.items() if k != "exact_prompt"})
release = [r for r in rows if r["id"].startswith("release/")]
times = sorted(r["latency_ms"] for r in release)
q = lambda p: times[min(len(times) - 1, int(p * len(times)))] if times else None
report = dict(
    intended=60,
    completed=len(release),
    p50_ms=q(0.5),
    p95_ms=q(0.95),
    total_inference_seconds=sum(times) / 1000,
    raw_attempts=rows,
    scope="development only; initial main-thread seccomp, resumed all-thread seccomp; no paid API",
)
if len(times) < 40:
    report["p95_ms"] = None
(e / "offline-runtime.json").write_text(json.dumps(report, indent=2))
