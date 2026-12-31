"""Verify portable evidence envelopes, not native signatures or operational claims."""

import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

HEX = re.compile(r"[a-f0-9]{64}\Z")
KEY = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\Z")
FIELDS = {
    "version",
    "system",
    "case_id",
    "decision",
    "evidence",
    "policy_version",
    "actor",
    "timestamp",
    "residual_risk_flags",
    "previous_digest",
}


def unique_pairs(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValueError(f"duplicate JSON member: {key}")
        out[key] = value
    return out


def load_json(path):
    return json.loads(
        Path(path).read_text(encoding="utf-8"),
        object_pairs_hook=unique_pairs,
        parse_constant=lambda value: (_ for _ in ()).throw(ValueError(value)),
    )


def canonical(value):
    def check(item):
        if item is None or type(item) is bool:
            return
        if type(item) is int and abs(item) <= 2**53 - 1:
            return
        if type(item) is str:
            item.encode("utf-8", errors="strict")
            return
        if type(item) is list:
            for child in item:
                check(child)
            return
        if type(item) is dict:
            for key, child in item.items():
                if type(key) is not str or not KEY.fullmatch(key):
                    raise ValueError("unsupported canonical key")
                check(child)
            return
        raise ValueError("unsupported canonical value")

    check(value)
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode("utf-8")


def sha256_file(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def file_under(root, name):
    if type(name) is not str or not name or Path(name).is_absolute():
        raise ValueError("invalid relative path")
    root = Path(root).resolve()
    target = (root / name).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise ValueError("missing or out-of-root artefact")
    return target


def digest(payload, signature):
    return hashlib.sha256(
        b"manaz.control-receipt.v1\0" + canonical({"payload": payload, "signature": signature})
    ).hexdigest()


def verify(receipt, root, previous=None):
    if type(receipt) is not dict or set(receipt) != {"payload", "digest", "signature"}:
        raise ValueError("invalid receipt fields")
    payload, signature = receipt["payload"], receipt["signature"]
    if type(payload) is not dict or set(payload) != FIELDS or type(payload["version"]) is not int:
        raise ValueError("invalid payload fields")
    if payload["version"] != 1:
        raise ValueError("unsupported version")
    for field in ("system", "case_id", "decision", "policy_version", "actor", "timestamp"):
        if type(payload[field]) is not str or not payload[field].strip():
            raise ValueError(f"invalid {field}")
    stamp = datetime.fromisoformat(payload["timestamp"].replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("timestamp must include timezone")
    if payload["previous_digest"] != previous:
        raise ValueError("chain discontinuity")
    if previous is not None and not HEX.fullmatch(previous):
        raise ValueError("invalid previous digest")
    risks = payload["residual_risk_flags"]
    if (
        type(risks) is not list
        or not risks
        or any(type(x) is not str or not x.strip() for x in risks)
    ):
        raise ValueError("missing residual risk")
    evidence = payload["evidence"]
    if type(evidence) is not list or not evidence:
        raise ValueError("missing evidence")
    for artifact in evidence:
        if type(artifact) is not dict or set(artifact) != {"path", "sha256"}:
            raise ValueError("invalid artefact")
        if (
            not HEX.fullmatch(artifact["sha256"])
            or sha256_file(file_under(root, artifact["path"])) != artifact["sha256"]
        ):
            raise ValueError("artefact digest mismatch")
    if type(signature) is not dict or set(signature) != {"mode", "reference"}:
        raise ValueError("invalid signature descriptor")
    if signature["mode"] == "UNSIGNED_CHECKSUM":
        if signature["reference"] is not None:
            raise ValueError("unsigned receipt cannot claim signature")
    elif signature["mode"] == "NATIVE_REFERENCE":
        if signature["reference"] not in [item["path"] for item in evidence]:
            raise ValueError("native reference must be a frozen artefact")
    else:
        raise ValueError("unsupported signature mode")
    expected = digest(payload, signature)
    if receipt["digest"] != expected:
        raise ValueError("receipt digest mismatch")
    return expected
