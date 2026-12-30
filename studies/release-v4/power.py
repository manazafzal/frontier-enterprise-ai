"""Planning scenarios, not actual observed accuracy. Four cells: both, baseline only, candidate only, neither."""

import json
import numpy as np
from pathlib import Path

rng = np.random.default_rng(20261230)
scenarios = {
    "benefit": [[[0.955, 0.005, 0.035, 0.005], [0.90, 0.01, 0.08, 0.01]]] * 2,
    "null": [[[0.94, 0.035, 0.025, 0], [0.91, 0.04, 0.04, 0.01]]] * 2,
    "harm": [[[0.90, 0.07, 0.02, 0.01], [0.91, 0.04, 0.04, 0.01]]] * 2,
    "rare_regression": [
        [[0.955, 0.005, 0.035, 0.005], [0.90, 0.01, 0.08, 0.01]],
        [[0.90, 0.07, 0.02, 0.01], [0.91, 0.04, 0.04, 0.01]],
    ],
    "shared_failure": [[[0.90, 0.005, 0.005, 0.09], [0.83, 0.01, 0.01, 0.15]]] * 2,
}
with Path("evidence/power-draws.jsonl").open("w") as f:
    for size in (800, 1600, 4000):
        for name, probs in scenarios.items():
            # each required slice, positives and negatives have fixed equal strata
            cells = np.stack(
                [rng.multinomial(size // 2, p, size=10000) for group in probs for p in group], axis=1
            )
            for t in cells:
                f.write(json.dumps([size, name, t.tolist()], separators=(",", ":")) + "\n")
Path("evidence/planning-design.json").write_text(
    json.dumps(
        dict(
            seed=20261230,
            scenarios=scenarios,
            groupSizes=[800, 1600, 4000],
            repeats=10000,
            scope="synthetic iid fixed strata only; not field evidence",
        ),
        indent=2,
    )
)
