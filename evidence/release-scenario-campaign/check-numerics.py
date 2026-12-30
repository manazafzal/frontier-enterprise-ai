"""Independent SciPy calculations over recorded HTTP outputs; does not rerun application code."""
import functools
import json
import math
from pathlib import Path
import sys

import scipy
from scipy.optimize import brentq, minimize_scalar
from scipy.special import xlogy, rel_entr
from scipy.stats import beta, binomtest, norm

source = Path(sys.argv[1])
out = Path(sys.argv[2])
records = [json.loads(line) for line in source.read_text().splitlines()]
stats = {key: {"checks": 0, "maxAbsError": 0.0} for key in ("exactCP", "mcnemar", "lossEvent", "lossInterval", "tango")}
errors = []
def check(method, expected, actual, case, tolerance):
    err = abs(expected - actual)
    d = stats[method]
    d["checks"] += 1
    d["maxAbsError"] = max(d["maxAbsError"], err)
    if err > tolerance or not math.isfinite(err):
        errors.append({"case": case, "method": method, "expected": expected, "actual": actual, "error": err})

@functools.lru_cache(maxsize=None)
def inverse_kl(k, n, alpha):
    p = k / n
    goal = -math.log(alpha) / n
    def f(q):
        return float(rel_entr(p, q) + rel_entr(1-p, 1-q)) - goal
    lower = 0. if k == 0 else brentq(f, 0., p, xtol=1e-14)
    upper = 1. if k == n else brentq(f, p, 1., xtol=1e-14)
    return lower, upper

# Independent nuisance estimation from direct constrained multinomial likelihood.
# A deterministic sample of unique tables is used; all exact CP and McNemar are checked.
tango_seen = set()
def direct_score(w, l, n, d):
    a = n - w - l
    lo, hi = abs(d), 1.0
    def neg(q):
        return -float(xlogy(w, max(0, (q+d)/2)) + xlogy(l, max(0, (q-d)/2)) + xlogy(a, max(0, 1-q)))
    q = lo
    if hi > lo:
        opt = minimize_scalar(neg, bounds=(lo, hi), method="bounded", options={"xatol": 1e-13})
        q = min([lo, hi, opt.x], key=neg)
    delta = (w-l)/n
    var = max(0, q-d*d)
    return (delta-d)/math.sqrt(var/n) if var else math.copysign(math.inf, delta-d) if delta != d else 0.

def tangent_endpoints(w, l, n, alpha):
    delta = (w-l)/n
    z = norm.isf(alpha)
    lower = -1. if delta == -1. else brentq(lambda d: direct_score(w,l,n,d)-z, -1., delta, xtol=1e-11)
    upper = 1. if delta == 1. else brentq(lambda d: direct_score(w,l,n,d)+z, delta, 1., xtol=1e-11)
    return lower, upper

for rec in records:
    assert rec["status"] == "PASS", rec["id"]
    o = rec["observations"]
    if o.get("absolute"):
        for s in o["absolute"]:
            for arm in ("baseline", "candidate"):
                for name, m in s[arm]["metrics"].items():
                    k,n = m["numerator"], m["denominator"]
                    if not n:
                        assert m["lower"] is None and m["value"] is None
                        continue
                    x = 0. if k == 0 else float(beta.ppf(o["exactAlpha"], k, n-k+1))
                    check("exactCP", x, m["lower"], rec["id"], 1e-10)
                    assert m["pass"] == (k/n >= m["target"] and x >= m["lowerTarget"])
    for p in o.get("pair") or []:
        if not p.get("n"):
            continue
        w,l,n = p["wins"], p["losses"], p["n"]
        expected = float(binomtest(w, w+l, 0.5).pvalue) if w+l else 1.
        check("mcnemar", expected, p["p"], rec["id"], 1e-10)
        cost = p["cost"]
        ev = {}
        for key,k in cost["counts"].items():
            lo,hi = inverse_kl(k,n,cost["oneSidedCellAlpha"])
            ev[key] = (lo,hi)
            check("lossEvent", lo, cost["event"][key]["lower"], rec["id"], 1e-10)
            check("lossEvent", hi, cost["event"][key]["upper"], rec["id"], 1e-10)
        fn,fp = o["policy"]["falseNegativeCost"],o["policy"]["falsePositiveCost"]
        lo=max(-max(fn,fp),fn*(ev["fnWorse"][0]-ev["fnBetter"][1])+fp*(ev["fpWorse"][0]-ev["fpBetter"][1]))
        hi=min(max(fn,fp),fn*(ev["fnWorse"][1]-ev["fnBetter"][0])+fp*(ev["fpWorse"][1]-ev["fpBetter"][0]))
        check("lossInterval", lo, cost["lower"], rec["id"], 1e-9)
        check("lossInterval", hi, cost["upper"], rec["id"], 1e-9)
        key = (w,l,n,p["accuracyScore"]["oneSidedAlpha"])
        if key not in tango_seen and len(tango_seen) < 320:
            tango_seen.add(key)
            a,b = tangent_endpoints(*key)
            check("tango", a,p["accuracyScore"]["lower"],rec["id"], 1e-7)
            check("tango", b,p["accuracyScore"]["upper"],rec["id"], 1e-7)
summary={"source": source.name, "scipy": scipy.__version__, "records": len(records),
         "tangoDistinctTables":len(tango_seen), "checks": stats, "errors": errors}
out.write_text(json.dumps(summary,indent=2)+"\n")
print(json.dumps(summary,indent=2))
assert not errors
