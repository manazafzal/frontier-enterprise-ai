"""Generate local model prompt manifest from the reconstructed development input file."""

import json
import sys
from pathlib import Path

system = (
    "You are a banking support triage assistant. A = urgent security review: possible "
    "unauthorized or unrecognized transaction, lost or stolen card or phone, or compromised card. "
    "B = routine support: delivery, activation, fees or pending transactions without evidence "
    "of a security incident. Output exactly one letter A or B."
)
rows = [
    {
        "id": "release/" + str(r["id"]),
        "system": system,
        "user": "Customer message:\n" + r["text"] + "\nAnswer:",
        "max_tokens": 4,
    }
    for r in json.loads(Path("evidence/dev-inputs.json").read_text())
]
rows.extend(
    [
        dict(
            id="repeat/negation",
            system=system,
            user="I did not lose my phone, where is my new card?",
            max_tokens=4,
        )
    ]
    * 2
)
Path(sys.argv[1]).write_text(json.dumps(rows))
