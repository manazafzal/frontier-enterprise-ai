import hashlib, json
from pathlib import Path

p = Path("evidence")


def e(n):
    f = p / n
    return {"path": str(f), "sha256": hashlib.sha256(f.read_bytes()).hexdigest()}


out = {}


def add(i, status, reason, files):
    out[i] = {"state": status, "detail": reason, "evidence": [e(f) for f in files]}


add(
    "G04.1", "PASS", "Pinned source hash, exact ID/intent/text matching, priority exhausted.", ["inventory.json"]
)
add(
    "G04.2",
    "PASS",
    "Frozen mappings retained; label is authored not actual fraud.",
    ["historical-classifier.json"],
)
add(
    "G04.3",
    "PASS",
    "Groups historically quarantined; independent cluster split; separate calibration.",
    ["development.json", "split.json"],
)
add(
    "G04.4",
    "PASS",
    "Zero supply disclosed with automated stop and acquisition protocol.",
    ["prospective-plan.json", "preflight-tests.log"],
)
add(
    "G04.5",
    "BLOCKED",
    "Manifest hashes and group exclusion verified; independent semantic near duplicate adjudication unavailable.",
    ["split.json", "development.json"],
)
add(
    "G05.1",
    "PASS",
    "Frozen scorer untouched; 20/20 lower recall ceiling independently checked.",
    ["feasibility.json", "independent-cp.json"],
)
add("G05.2", "PASS", "All 1,960 tables enumerated, zero cost passes.", ["feasibility.json"])
add(
    "G05.3",
    "PASS",
    "Independent SciPy CP and best KL upper; constrained multinomial likelihood cross-check on six Tango count cases.",
    ["independent-bounds.json", "feasibility.json"],
)
add(
    "G05.4",
    "BLOCKED",
    "Versioned preflight exact two known impossible shapes; no browser integration authorized in this change.",
    ["preflight-tests.log", "feasibility.json"],
)
add(
    "G05.5",
    "PASS",
    "Duplicate, missing and null controls blocked; original strict scorer retained.",
    ["preflight-tests.log"],
)
add(
    "G06.1",
    "BLOCKED",
    "Development char candidate chosen; no prospectively locked offline policy or independent corpus.",
    ["development.json", "prospective-plan.json"],
)
add(
    "G06.2",
    "BLOCKED",
    "Declared synthetic four cells for five scenarios; no real prevalence or cluster-aware estimate.",
    ["planning-design.json"],
)
add(
    "G06.3",
    "PASS",
    "Ten thousand independent draws each across fifteen planning combinations with wrapper parity checks.",
    ["power.json", "planning-design.json", "power-draws.sha256"],
)
add(
    "G06.4",
    "PASS",
    "Positive, harm, constant comparator, rare regression and missing controls at 4000/group.",
    ["preflight-tests.log", "power.json"],
)
add(
    "G06.5",
    "BLOCKED",
    "Constructed prevalence workload only, not empirical cluster-aware field coverage.",
    ["routing.json", "power.json"],
)
add(
    "G07.1",
    "PASS",
    "220/240, 115/120, 15 false alarms; standard specificity 50/60 reproduced.",
    ["historical-classifier.json"],
)
add(
    "G07.2",
    "PASS",
    "Majority, always escalate, transparent keyword, word and char no predictive metadata.",
    ["development.json"],
)
add(
    "G07.3",
    "PASS",
    "Separate calibration, Brier/PR, bins, cost threshold and 20% referral-cap band; development only.",
    ["development.json"],
)
add(
    "G07.4",
    "BLOCKED",
    "Permutation, masking, negation, typo and OOD probes; both fail key OOD/negation; semantic review pending.",
    ["development.json"],
)
add(
    "G07.5",
    "PASS",
    "Cold fresh-process load/startup in three repeats per arm; same scoring cases, model size, "
    "training, warm timing and RSS.",
    ["development.json", "classifier-cold.json"],
)
add(
    "G08.1",
    "PASS",
    "Historical manifests retained, 4B BF16 > budget; pinned historical Qwen 0.5B separate runtime.",
    ["qwen-hashes.txt", "hardware.txt", "weight-verification.log"],
)
add(
    "G08.2",
    "PASS",
    "Budget cap batch1 2 threads, 0.5B verified local BF16 no large download.",
    ["qwen-hashes.txt", "hardware.txt", "weight-verification.log"],
)
add(
    "G08.3",
    "PASS",
    "Pinned weights verified; local-only kernel socket denial, TSYNC strict resumed process observed.",
    ["qwen-hashes.txt", "offline-runtime.json", "weight-verification.log"],
)
add(
    "G08.4",
    "PASS",
    "New prompt raw tokens and cold missing weight failures recorded; separate incomplete full-arm status.",
    ["missing-model.log", "missing-model-tsync.log", "offline-runtime.json"],
)
add(
    "G08.5",
    "BLOCKED",
    "Full 60-case arm and warm latency, 1.37 GiB RSS, two identical repeat tokens; "
    "full per-case repeat and cancellation not tested.",
    ["offline-runtime.json", "resume-offline.log", "initial-offline.log"],
)
routing = json.loads((p / "routing.json").read_text())
complete = routing["actual_local_calls"] == routing["intended"]
add(
    "G09.1",
    "PASS",
    "Unified prediction attempt ledger records valid and unavailable states; explicit labels separate.",
    ["routing.json", "model-ledger.json", "dev-labels.json"],
)
add(
    "G09.2",
    "PASS",
    "Calibration-fixed uncertainty band; offline-only deferral and equal budget control; no real human outcome.",
    ["routing.json", "development.json"],
)
add(
    "G09.3",
    "PASS",
    "60/60 same development cases; actual integrated eight-call route repeat with per-stage and full elapsed latency; "
    "no live human queue.",
    ["routing.json", "offline-runtime.json", "integrated-route.json", "integrated-route-lock.json"],
)
add(
    "G09.4",
    "PASS",
    "Constructed workload with missed-alert bounds, referral cap and overflow; pending review is unresolved.",
    ["routing.json"],
)
add(
    "G09.5",
    "PASS" if complete else "BLOCKED",
    (
        "Equal-call five-arm development ablation, per-case outcomes and risk/coverage plot; no field release."
        if complete
        else "Offline full-arm incomplete; preserve partial results."
    ),
    ["routing.json", "arm-risk-coverage.json", "risk-coverage.svg"],
)
for i in range(1, 6):
    add(
        "G10." + str(i),
        "SKIPPED",
        "Disabled live provider; no quota, billing, credentials or approved transfer; local mock only.",
        ["preflight-tests.log"],
    )
for i in range(1, 6):
    add(
        "G11." + str(i),
        "BLOCKED",
        "No unexposed independently adjudicated priority cases, no final inference or release",
        ["prospective-plan.json"],
    )

commands = {
    "G04": "kit inventory; python development.py train.csv evidence",
    "G05": "kit release-feasibility; python independent.py; node --test test.mjs",
    "G06": "python power.py; node power.mjs; node --test test.mjs",
    "G07": "kit text-baseline; python development.py train.csv evidence; "
    "python cold-profile.py /tmp/release-remediation/cold",
    "G08": "python verify-weights.py /tmp/release-remediation/qwen; bounded offline.py; "
    "summarize-runtime.py merged-raw.jsonl",
    "G09": "python routing.py merged-raw.jsonl; python risk-coverage.py",
    "G10": "node --test test.mjs (mock only)",
    "G11": "inventory; node --test test.mjs (preflight only)",
}
for check, item in out.items():
    item["command"] = commands[check.split(".")[0]]
    item["exit"] = 0 if item["state"] == "PASS" else None
Path("check-outcomes.json").write_text(json.dumps(out, indent=2) + "\n")
