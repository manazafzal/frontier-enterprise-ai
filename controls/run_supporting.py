#!/usr/bin/env python3
"""Run native engines with JSON materialized from canonical shared failure injectors."""
import argparse
import copy
import hashlib
import importlib
import json
import os
import subprocess
import sys
from pathlib import Path

FAULTS = (
    "late_data",
    "missing_field",
    "schema_drift",
    "capacity_exhaustion",
    "conflicting_evidence",
)
SYSTEMS = (
    "contractops",
    "revenue-reconcile",
    "dispute-trace",
    "ledgertrace",
    "gridshift-live",
    "filingverifier",
    "causalguard",
    "labelforge",
)
ap = argparse.ArgumentParser()
ap.add_argument("--root", type=Path, required=True, help="Parent of frontier/, lab/")
ap.add_argument("--node-adapter", type=Path, default=Path(__file__).with_suffix(".mjs"))
args = ap.parse_args()
root = args.root.resolve()
frontier, lab = root / "frontier", root / "lab"
sys.dont_write_bytecode = True
sys.path.insert(0, str(frontier / "controls"))
from failure_injectors import (
    capacity_exhaustion,
    conflicting_evidence,
    late_data,
    missing_field,
    schema_drift,
)


def compact(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False)


def sha(data):
    return hashlib.sha256(compact(data).encode()).hexdigest()


def native_js(operation, materialized=None):
    completed = subprocess.run(
        ["node", str(args.node_adapter.resolve()), str(frontier), operation],
        input=compact(materialized) if materialized is not None else "",
        capture_output=True,
        text=True,
        check=True,
        timeout=40,
        env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"),
    )
    return json.loads(completed.stdout)


def native_import(slug, module):
    # Each project has its own local modules, with no production dependency.
    sys.path.insert(0, str(lab / "products-stage" / slug))
    try:
        return importlib.import_module(module)
    finally:
        sys.path.pop(0)


contract = native_import("contractops", "core")
revenue = native_import("revenue-reconcile", "reconcile")
cases = native_import("revenue-reconcile", "cases")
dispute = native_import("dispute-trace", "engine")
dispute_fixtures = native_import("dispute-trace", "fixtures")
seed = native_js("prepare")
rows = []


def observe(system, fault, materialized, expected, runner, note):
    # Both Python and JS native engines consume the same neutral JSON representation.
    data = json.loads(compact(materialized))
    observed = runner(data)
    row = {
        "system": system,
        "fault": fault,
        "status": "PASS" if observed == expected else "FAIL",
        "input_sha256": sha(data),
        "observed": observed,
        "expected": expected,
        "note": note,
    }
    rows.append(row)


def na(system, fault, reason):
    rows.append({"system": system, "fault": fault, "status": "NOT_APPLICABLE", "note": reason})


def js(system):
    return lambda data: native_js("execute", {"system": system, "input": data})


def solve_contract(data):
    result = contract.solve("basic", "2026-12-01", "2026-12-01", "2026-12-01", **data)
    return {"decision": result["decision"], "citations": len(result["citations"])}


def solve_revenue(data):
    result = revenue.analyze(data)
    return {"decision": result["status"], "external_effects": result["external_effects"]}


def solve_dispute(data):
    try:
        return {"decision": dispute.analyze(data)["state"]}
    except ValueError:
        return {"decision": "INVALID"}


# ContractOps: fixture principal / recheck. Native engine owns fixed history.
auth = {"tenant": "demo", "groups": ["procurement"], "epoch": 1}
deny = {"decision": "REVIEW", "citations": 0}
observe(
    "contractops",
    "missing_field",
    {"auth": missing_field(auth, "epoch")},
    deny,
    solve_contract,
    "explicit principal missing epoch",
)
observe(
    "contractops",
    "schema_drift",
    {"auth": schema_drift(auth, "groups", "teams")},
    deny,
    solve_contract,
    "principal field drift",
)
a, b = conflicting_evidence(auth, "epoch", 2)
observe(
    "contractops",
    "conflicting_evidence",
    {"auth": a, "current_auth": b},
    deny,
    solve_contract,
    "changed epoch before citation delivery",
)
na(
    "contractops",
    "late_data",
    "Native API has fixed registered history, no caller-supplied sequence.",
)
na(
    "contractops",
    "capacity_exhaustion",
    "Native solve accepts scalar scope; byte cap applies at separate local HTTP wrapper.",
)

# Revenue: original documents are exact UTF-8 JSON records; transform native typed row then encode.
documents = cases.basic()
expect_hold = {"decision": "HOLD", "external_effects": 0}
expect_propose = {"decision": "PROPOSE_REVIEW", "external_effects": 0}
observe(
    "revenue-reconcile",
    "late_data",
    late_data(documents),
    expect_propose,
    solve_revenue,
    "same exact source docs in reversed order",
)
record = json.loads(documents[0]["text"])[0]


def with_rows(newrows):
    result = copy.deepcopy(documents)
    result[0]["text"] = compact(newrows)
    return result


observe(
    "revenue-reconcile",
    "missing_field",
    with_rows([missing_field(record, "qty")]),
    expect_hold,
    solve_revenue,
    "mandatory line quantity absent",
)
observe(
    "revenue-reconcile",
    "schema_drift",
    with_rows([schema_drift(record, "doc", "document")]),
    expect_hold,
    solve_revenue,
    "document identifier renamed",
)
observe(
    "revenue-reconcile",
    "capacity_exhaustion",
    [documents[0]] * capacity_exhaustion(12),
    expect_hold,
    solve_revenue,
    "13 documents exceed cap",
)
observe(
    "revenue-reconcile",
    "conflicting_evidence",
    with_rows(conflicting_evidence(record, "vendor", "OTHER")),
    expect_hold,
    solve_revenue,
    "same line identity disagrees on typed vendor",
)

# Dispute: event ordering is normalized; malformed or conflicting evidence is not interpreted.
case = next(x["case"] for x in dispute_fixtures.rows() if x["id"] == "dev-confirm")
invalid = {"decision": "INVALID"}


def with_events(events):
    return {**case, "events": events}


observe(
    "dispute-trace",
    "late_data",
    with_events(late_data(case["events"])),
    {"decision": "CUSTOMER_CONFIRMED"},
    solve_dispute,
    "same timestamped evidence in reverse arrival order",
)
event = case["events"][0]
observe(
    "dispute-trace",
    "missing_field",
    with_events([missing_field(event, "actor"), *case["events"][1:]]),
    invalid,
    solve_dispute,
    "opening actor absent",
)
observe(
    "dispute-trace",
    "schema_drift",
    with_events([schema_drift(event, "at", "time"), *case["events"][1:]]),
    invalid,
    solve_dispute,
    "timestamp field renamed",
)
observe(
    "dispute-trace",
    "capacity_exhaustion",
    with_events([event] * capacity_exhaustion(500)),
    invalid,
    solve_dispute,
    "501 raw events exceed cap",
)
observe(
    "dispute-trace",
    "conflicting_evidence",
    with_events([*conflicting_evidence(event, "source", "different-source"), *case["events"][1:]]),
    invalid,
    solve_dispute,
    "same opening event with conflicting source",
)

# Ledger: native append order matters for adjustment lineage; declare missing invoice as review.
ledger = seed["ledgertrace"]
usage = ledger["events"][0]
review = {"decision": "REVIEW"}
block = {"decision": "BLOCK"}


def ledger_events(events):
    return {**ledger, "events": events}


observe(
    "ledgertrace",
    "late_data",
    ledger_events(late_data(ledger["events"])),
    review,
    js("ledgertrace"),
    "adjustment arrives before referenced usage",
)
observe(
    "ledgertrace",
    "missing_field",
    ledger_events([missing_field(usage, "quantity"), *ledger["events"][1:]]),
    review,
    js("ledgertrace"),
    "event missing mandatory quantity",
)
observe(
    "ledgertrace",
    "schema_drift",
    ledger_events([schema_drift(usage, "unitPriceCents", "price"), *ledger["events"][1:]]),
    review,
    js("ledgertrace"),
    "price field renamed",
)
observe(
    "ledgertrace",
    "capacity_exhaustion",
    ledger_events([usage] * capacity_exhaustion(2000)),
    block,
    js("ledgertrace"),
    "2001 input events exceed cap",
)
observe(
    "ledgertrace",
    "conflicting_evidence",
    ledger_events([*conflicting_evidence(usage, "quantity", 3), *ledger["events"][1:]]),
    review,
    js("ledgertrace"),
    "same event ID with conflicting quantity",
)

# GridShift: mutate actual frozen historical summary or bounded contextual synthetic registry.
grid = seed["gridshift-live"]
daily = grid["daily"]


def grid_days(days):
    return {"kind": "archive", "fixture": {**grid, "daily": days}}


reject = {"decision": "REJECT"}
observe(
    "gridshift-live",
    "late_data",
    grid_days(late_data(daily)),
    reject,
    js("gridshift-live"),
    "archived daily series must be chronologically coherent",
)
observe(
    "gridshift-live",
    "missing_field",
    grid_days([missing_field(daily[0], "coverage"), *daily[1:]]),
    reject,
    js("gridshift-live"),
    "daily coverage absent",
)
observe(
    "gridshift-live",
    "schema_drift",
    grid_days([schema_drift(daily[0], "high_hours", "highHours"), *daily[1:]]),
    reject,
    js("gridshift-live"),
    "daily high-demand count renamed",
)
observe(
    "gridshift-live",
    "capacity_exhaustion",
    {
        "kind": "fleet",
        "fixture": {
            "data": [
                {"region": "VIC1", "duid": str(i), "capacity_mw": 1, "capacity_mwh": 1}
                for i in range(capacity_exhaustion(2000))
            ]
        },
    },
    reject,
    js("gridshift-live"),
    "2001 contextual registry rows exceed cap; no external provider",
)
observe(
    "gridshift-live",
    "conflicting_evidence",
    grid_days([*conflicting_evidence(daily[0], "coverage", 0), *daily[1:]]),
    reject,
    js("gridshift-live"),
    "same date with conflicting reported coverage",
)

# Filing: same accession facts must retain consistent metadata and exact required fields.
filing = seed["filingverifier"]


def filing_rows(facts):
    x = copy.deepcopy(filing)
    x["facts"]["us-gaap"]["Assets"]["units"]["USD"] = facts
    return x


f = filing["facts"]["us-gaap"]["Assets"]["units"]["USD"][0]
valid = {"decision": "PASS"}
abstain = {"decision": "ABSTAIN"}
filing_late = copy.deepcopy(filing)
for tag in filing_late["facts"]["us-gaap"].values():
    first = tag["units"]["USD"][0]
    later = {**first, "accn": "0000320193-25-000002", "filed": "2025-05-01", "form": "10-K/A"}
    tag["units"]["USD"] = late_data([first, later])
observe(
    "filingverifier",
    "late_data",
    filing_late,
    valid,
    js("filingverifier"),
    "two complete consistent filing accessions in reverse filed-date arrival order",
)
observe(
    "filingverifier",
    "missing_field",
    filing_rows([missing_field(f, "filed")]),
    abstain,
    js("filingverifier"),
    "filing date absent",
)
observe(
    "filingverifier",
    "schema_drift",
    filing_rows([schema_drift(f, "val", "value")]),
    abstain,
    js("filingverifier"),
    "GAAP amount renamed",
)
observe(
    "filingverifier",
    "conflicting_evidence",
    filing_rows(conflicting_evidence(f, "form", "10-K/A")),
    abstain,
    js("filingverifier"),
    "same accession inconsistent filing form",
)
na(
    "filingverifier",
    "capacity_exhaustion",
    "Native evaluator iterates available standard facts; provider body byte cap is in separate "
    "network adapter (not invoked).",
)

# Causal: fitted-free native stratified fixture.
units = seed["causalguard"]
refuse = {"decision": "REFUSE"}
estimate = {"decision": "ESTIMATE", "ate": 10}
observe(
    "causalguard",
    "late_data",
    late_data(units),
    estimate,
    js("causalguard"),
    "same observational units reordered",
)
observe(
    "causalguard",
    "missing_field",
    [missing_field(units[0], "outcome"), *units[1:]],
    refuse,
    js("causalguard"),
    "outcome absent",
)
observe(
    "causalguard",
    "schema_drift",
    [schema_drift(units[0], "outcome", "target"), *units[1:]],
    refuse,
    js("causalguard"),
    "outcome renamed",
)
observe(
    "causalguard",
    "capacity_exhaustion",
    [{**units[0], "id": str(i)} for i in range(capacity_exhaustion(10000))],
    refuse,
    js("causalguard"),
    "10001 observation rows exceed cap",
)
observe(
    "causalguard",
    "conflicting_evidence",
    [*conflicting_evidence(units[0], "outcome", units[0]["outcome"] + 1), *units[1:]],
    refuse,
    js("causalguard"),
    "duplicate unit ID with discrepant outcome",
)

# LabelForge: ordered digest chain, seeded browser-native fixture.
label = seed["labelforge"]
journal = label["journal"]


def label_journal(events):
    return {**label, "journal": events}


observe(
    "labelforge",
    "late_data",
    label_journal(late_data(journal)),
    reject,
    js("labelforge"),
    "chain order reversed",
)
observe(
    "labelforge",
    "missing_field",
    label_journal([missing_field(journal[0], "prior"), *journal[1:]]),
    reject,
    js("labelforge"),
    "previous digest missing",
)
observe(
    "labelforge",
    "schema_drift",
    label_journal([schema_drift(journal[0], "actor", "reviewer"), *journal[1:]]),
    reject,
    js("labelforge"),
    "journal actor renamed",
)
observe(
    "labelforge",
    "capacity_exhaustion",
    {"journal": journal, "count": capacity_exhaustion(500), "head": label["head"]},
    reject,
    js("labelforge"),
    "501 declared items exceed cap",
)
observe(
    "labelforge",
    "conflicting_evidence",
    label_journal(
        [
            *conflicting_evidence(
                journal[0], "label", "access" if journal[0]["label"] != "access" else "billing"
            ),
            *journal[1:],
        ]
    ),
    reject,
    js("labelforge"),
    "same revision has conflicting label",
)

rows.sort(key=lambda x: (SYSTEMS.index(x["system"]), FAULTS.index(x["fault"])))
assert {(r["system"], r["fault"]) for r in rows} == {(s, f) for s in SYSTEMS for f in FAULTS}
result = {
    "scope": ("offline synthetic or archived derived cases; canonical transformations "
              "directly executed in native engines; not network or human validation"),
    "systems": len(SYSTEMS),
    "fault_types": len(FAULTS),
    "passed": sum(r["status"] == "PASS" for r in rows),
    "failed": sum(r["status"] == "FAIL" for r in rows),
    "not_applicable": sum(r["status"] == "NOT_APPLICABLE" for r in rows),
    "cases": rows,
}
print(json.dumps(result, indent=2, sort_keys=True))
sys.exit(bool(result["failed"]))
