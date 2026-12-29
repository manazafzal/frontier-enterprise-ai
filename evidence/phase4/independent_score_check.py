"""Independent Tango verification against directly maximized multinomial log likelihood."""
import json
import math
import subprocess
from pathlib import Path

import numpy as np
from scipy.optimize import brentq, minimize_scalar
from scipy.special import gammaln, xlogy
from scipy.stats import norm

ROOT = Path(__file__).resolve().parents[2]
JS = """
import { tango } from './apps/evaldiff.mjs';
let out=[];
for (const n of [1,20,100,800,100000])
  for (const [w,l] of [[0,0],[n,0],[0,n],[Math.floor(n/3),Math.floor(n/5)],
     [Math.floor(n/2),Math.floor(n/2)],[1,0],[0,1]])
    if(w+l<=n) for(const tail of [.025,.05/9,.05/6])
      out.push({w,l,n,tail,r:tango(w,l,n,tail)});
console.log(JSON.stringify(out));
"""
rows = json.loads(subprocess.check_output(
    ["node", "--input-type=module", "-e", JS], cwd=ROOT, text=True,
))
errors = []
for row in rows:
    w, l, n, tail, r = (row[k] for k in ["w", "l", "n", "tail", "r"])
    d0, z = (w-l)/n, norm.isf(tail)

    def score(d):
        if abs(d) >= 1:
            return math.copysign(math.inf, d0-d) if d0 != d else 0

        def nll(q):
            terms = [(w,(q+d)/2), (l,(q-d)/2), (n-w-l,1-q)]
            return -sum(k*math.log(max(v,1e-300)) for k,v in terms if k)

        opt = minimize_scalar(nll, bounds=(abs(d),1), method="bounded",
                              options={"xatol":1e-13})
        q = min([abs(d), opt.x, 1], key=nll)
        v = q-d*d
        return (d0-d)/math.sqrt(v/n) if v>0 else 0

    lo = -1 if d0 == -1 else brentq(lambda x:score(x)-z, -1, d0, xtol=1e-12)
    hi = 1 if d0 == 1 else brentq(lambda x:score(x)+z, d0, 1, xtol=1e-12)
    errors.append(max(abs(lo-r["lower"]),abs(hi-r["upper"])))
assert max(errors) < 2e-6

# Finite-sample score coverage is not exact: calculate one-sided rejection on
# the non-inferiority null boundary by summing multinomial cell probabilities.
boundary = []
for n in [20,50,100,400,800]:
    d, alpha = -.1, .05/9
    critical = norm.isf(alpha)
    w = np.repeat(np.arange(n+1), np.arange(n+1,0,-1))
    l = np.concatenate([np.arange(n+1-x) for x in range(n+1)])
    a = n-w-l
    t, s = (w-l)/n, (w+l)/n
    b, c = s+t*d, t*d-(1-s)*d*d
    q = np.clip((b+np.sqrt(np.maximum(0,b*b-4*c)))/2,abs(d),1)
    reject = (t-d)/np.sqrt((q-d*d)/n)>critical
    coef = gammaln(n+1)-gammaln(w+1)-gammaln(l+1)-gammaln(a+1)
    rates = []
    for q0 in [.1,.1001,.11,.15,.2,.3,.5,.7,.9,1.0]:
        logp = coef+xlogy(w,(q0+d)/2)+xlogy(l,(q0-d)/2)+xlogy(a,1-q0)
        rates.append({"q":q0,"rejection_probability":float(np.exp(logp[reject]).sum())})
    boundary.append({"n":n,"delta_null":d,"nominal_tail":alpha,"grid":rates,
                     "max_grid_rate":max(x["rejection_probability"] for x in rates)})
result = {"test_tables":len(rows),"max_endpoint_absolute_error":max(errors),
          "tolerance":2e-6,"status":"PASS","exact_boundary_probe":boundary,
          "interpretation":"Tango score approximation; nominal, not exact finite-sample family coverage."}
print(json.dumps(result, indent=2))
