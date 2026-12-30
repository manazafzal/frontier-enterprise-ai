"""Resume journal merge. Preserve terminal rows, never overwrite a valid record."""

import json, sys
from pathlib import Path

seen = set()
with Path(sys.argv[-1]).open("w") as out:
    for path in sys.argv[1:-1]:
        for line in Path(path).read_text().splitlines():
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                raise SystemExit("truncated terminal input; investigate")
            # Explicitly repeated independent fictional challenge gets separate attempt ID.
            if r["id"] in seen and not r["id"].startswith("repeat/"):
                raise ValueError("duplicate valid prediction")
            seen.add(r["id"])
            out.write(json.dumps(r) + "\n")
