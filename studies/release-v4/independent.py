"""Independent scipy reference for CP and KL endpoints; Tango restricted likelihood."""

import math
import json
import numpy as np
from scipy.special import xlogy
from scipy.optimize import brentq, minimize_scalar
from scipy.stats import beta, norm
from pathlib import Path


def kl(x, p):
    return xlogy(x, x / p) + xlogy(1 - x, (1 - x) / (1 - p))


def interval(k, n, tail):
    x = k / n
    target = -math.log(tail) / n
    if k == 0:
        return 0, 1 - math.exp(-target)
    if k == n:
        return math.exp(-target), 1
    lo = brentq(lambda p: kl(x, p) - target, 1e-15, x, xtol=1e-14)
    hi = brentq(lambda p: kl(x, p) - target, x, 1 - 1e-15, xtol=1e-14)
    return lo, hi


def tango(w, l, n, tail):
    # independently maximise constrained multinomial log likelihood, including endpoints.
    def score(d):
        def ll(q):
            vals = [(q + d) / 2, (q - d) / 2, 1 - q]
            counts = [w, l, n - w - l]
            return sum(xlogy(c, max(v, 0)) for c, v in zip(counts, vals))

        low = abs(d)
        high = 1
        if high - low < 1e-14:
            q = high
        else:
            res = minimize_scalar(
                lambda q: -ll(q), bounds=(low, high), method="bounded", options={"xatol": 1e-12}
            )
            q = max([low, high, res.x], key=ll)
        var = q - d * d
        delta = (w - l) / n
        return (
            (delta - d) / math.sqrt(var / n)
            if var > 0
            else (0 if delta == d else math.copysign(math.inf, delta - d))
        )

    delta = (w - l) / n
    z = norm.isf(tail)
    lo = brentq(lambda d: score(d) - z, -1 + 1e-10, delta) if delta > -1 + 1e-10 else -1
    hi = brentq(lambda d: score(d) + z, delta, 1 - 1e-10) if delta < 1 - 1e-10 else 1
    return lo, hi


def main():
    # Best historical case has cfn=cfp=0, bfn=2,bfp=6; four events k=[0,2,0,6]
    tail = 0.05 / 9 / 8
    n = 120
    bounds = [interval(k, n, tail) for k in [0, 2, 0, 6]]
    upper = 10 * (bounds[0][1] - bounds[1][0]) + (bounds[2][1] - bounds[3][0])
    got = {
        "cp": float(beta.ppf(0.05 / 12, 20, 1)),
        "best_cost_upper": upper,
        "expected_cost_upper": 0.6388577440013739,
        "tango": [],
    }
    for w, l, n in [(0, 0, 100), (1, 1, 100), (8, 3, 60), (0, 10, 120), (10, 0, 120), (25, 5, 800)]:
        lo, hi = tango(w, l, n, 0.05 / 9)
        got["tango"].append([w, l, n, lo, hi])
    assert abs(got["cp"] - 0.7603077859533318) < 1e-10
    assert abs(upper - got["expected_cost_upper"]) < 1e-10
    Path("evidence/independent-bounds.json").write_text(json.dumps(got, indent=2))


if __name__ == "__main__":
    main()
