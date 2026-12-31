#!/usr/bin/env python3
"""Build deterministic evidence cards from reviewed case descriptions and frozen files."""
import argparse
import json
from pathlib import Path

from receipt import digest, file_under, load_json, sha256_file
from verify_all import SYSTEMS


def build(spec, root):
    slug, repo = spec["system"], spec["repository"]
    if SYSTEMS[slug] != repo:
        raise ValueError("unexpected repository")
    repository = root / repo
    body = {
        k: v
        for k, v in spec.items()
        if k not in {"cases", "artifacts", "recorded_at", "policy_version"}
    }
    body["artifacts"] = [
        {
            "path": item["path"],
            "role": item["role"],
            "sha256": sha256_file(file_under(repository, item["path"])),
        }
        for item in spec["artifacts"]
    ]
    body["cases"] = []
    previous = None
    for case in spec["cases"]:
        envelope_evidence = [
            item for item in body["artifacts"] if item["path"] in case["artifacts"]
        ]
        if not envelope_evidence:
            raise ValueError("case must name its frozen artefacts")
        payload = {
            "version": 1,
            "system": slug,
            "case_id": case["name"],
            "decision": case["decision"],
            "policy_version": spec["policy_version"],
            "actor": "AI-assisted offline test runner",
            "timestamp": spec["recorded_at"],
            "previous_digest": previous,
            "evidence": [{k: item[k] for k in ("path", "sha256")} for item in envelope_evidence],
            "residual_risk_flags": [case["residual_risk"]],
        }
        signature = {"mode": "UNSIGNED_CHECKSUM", "reference": None}
        previous = digest(payload, signature)
        record = {k: v for k, v in case.items() if k != "artifacts"}
        record["receipt"] = {"payload": payload, "signature": signature, "digest": previous}
        body["cases"].append(record)
    return body


def render(card):
    out = [
        f"# {card['title']}",
        "",
        f"**Verification scope:** {card['readiness']}.",
        "",
        "This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, "
        "not independent production attestation.",
        "",
        "## Mechanism and limits",
        "",
    ]
    for k, label in [
        ("allowed", "Allowed"),
        ("forbidden", "Forbidden"),
        ("required_evidence", "Required evidence"),
        ("incomplete_evidence", "Incomplete evidence"),
        ("fail_closed", "Fail closed"),
        ("resource_bound", "Hard bound"),
        ("receipt_scope", "Native evidence/receipt"),
        ("engineering_decision", "Engineering choice"),
        ("residual_risk", "Residual risks"),
        ("dependencies", "Pinned runtime dependencies"),
    ]:
        out.append(f"- **{label}:** {card[k]}")
    if card.get("blocker"):
        out += ["", f"**Unresolved:** {card['blocker']}"]
    out += ["", "## Operational cases", ""]
    for case in card["cases"]:
        out.extend(
            [
                f"### {case['name']}",
                f"- **Input:** {case['input']}",
                f"- **Recorded decision:** {case['decision']}. {case.get('excerpt', '')}",
                f"- **Why it matters:** {case['why']}",
                f"- **Residual risk:** {case['residual_risk']}",
                f"- **Replay source:** `{case['test_reference']}`",
                f"- **Evidence envelope:** `{case['receipt']['digest']}`",
                "",
            ]
        )
    out += ["## Reproduce", ""]
    for cmd in card["commands"]:
        out.append(f"- From `{cmd['cwd']}`: `{' '.join(cmd['argv'])}`")
    out += ["", "## Common failure injection", "", "[Actual replay matrix](../failure-matrix.md)."]
    for fault, status in sorted(card["injections"].items()):
        out.append(f"- {fault}: {status['status']} — {status['reference']}")
    out += [
        "",
        "Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.",
        "The per-study source remains authoritative for native signatures and operational claims.",
        "",
    ]
    return "\n".join(out)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--root", type=Path, required=True)
    p.add_argument("specs", type=Path, nargs="+")
    args = p.parse_args()
    target = Path(__file__).parent / "systems"
    target.mkdir(exist_ok=True)
    for path in args.specs:
        card = build(load_json(path), args.root.resolve())
        (target / f"{card['system']}.json").write_text(
            json.dumps(card, ensure_ascii=False, indent=2) + "\n"
        )
        (target / f"{card['system']}.md").write_text(render(card), encoding="utf-8")


if __name__ == "__main__":
    main()
