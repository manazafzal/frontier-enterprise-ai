#!/usr/bin/env python3
"""Run deterministic shared ordinary-fixture transformations against local Gateway."""
import argparse
import json
import subprocess
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parent.parent)
    args = parser.parse_args()
    repo = args.repo.resolve()
    sys.path.insert(0, str(repo / "controls"))
    from failure_injectors import conflicting_evidence, missing_field, schema_drift

    catalog = {"url": "https://catalog.example.com/v1/public/items"}
    pin = {
        "type": "object",
        "properties": {
            "url": {"type": "string", "maxLength": 2048, "const": catalog["url"]}
        },
        "required": ["url"],
        "additionalProperties": False,
    }
    typed_read = {
        "query": "SELECT id, name FROM public_catalog WHERE id = $1",
        "parameters": ["CAT-1"],
    }
    cases = {
        "baseline": catalog,
        "missing_field": missing_field(catalog, "url"),
        "original_schema": pin,
        "schema_drift": schema_drift(pin, "type", "schemaType"),
        "conflicting_evidence": conflicting_evidence(typed_read, "parameters", ["CAT-2"]),
    }
    result = subprocess.run(
        ["node", str(Path(__file__).with_suffix(".mjs")), str(repo)],
        input=json.dumps(cases, sort_keys=True),
        text=True, capture_output=True, timeout=20, check=True,
    )
    print(result.stdout, end="")


if __name__ == "__main__":
    main()
