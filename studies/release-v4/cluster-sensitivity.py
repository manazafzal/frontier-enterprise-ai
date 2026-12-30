"""Illustrate coverage failure from duplicate outcomes; no operational field claim."""

import json
from pathlib import Path
import numpy as np
from scipy.stats import t

rng = np.random.default_rng(20261230)
# probability both-correct/baseline-only/candidate-only/both-wrong.
prob = [0.9, 0.02, 0.06, 0.02]
values = np.array([0, -1, 1, 0])
mean = float(np.dot(prob, values))
results = []
for n in [50, 100, 400]:
    for duplicates in [1, 4]:
        raw = rng.choice(values, size=(10000, n), p=prob)
        sample = raw.mean(axis=1)
        cluster_se = raw.std(axis=1, ddof=1) / np.sqrt(n)
        expanded = np.repeat(raw, duplicates, axis=1)
        naive_se = expanded.std(axis=1, ddof=1) / np.sqrt(n * duplicates)
        results.append(
            dict(
                independent_clusters=n,
                rows=n * duplicates,
                naive_coverage=float(np.mean(abs(sample - mean) <= t.ppf(0.975, n * duplicates - 1) * naive_se)),
                cluster_coverage=float(np.mean(abs(sample - mean) <= t.ppf(0.975, n - 1) * cluster_se)),
            )
        )
Path("evidence/cluster-coverage.json").write_text(
    json.dumps(
        dict(
            seed=20261230,
            repeats=10000,
            scope="constructed perfectly dependent repeated outcomes; illustrative paired mean CI, not release gate",
            results=results,
            true_paired_mean=mean,
        ),
        indent=2,
    )
)
