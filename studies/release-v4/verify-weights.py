"""Verify all pinned model files before enabling the local inference runtime."""

import hashlib
import sys
from pathlib import Path

folder = Path(sys.argv[1])
manifest = Path(__file__).resolve().parent / "evidence/qwen-hashes.txt"
for line in manifest.read_text().splitlines():
    value, name = line.split()
    f = folder / Path(name).name
    with f.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != value:
        raise SystemExit(f"SHA256 mismatch: {f.name}")
    print(f"{f.name}: verified")
