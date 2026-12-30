"""Check the frozen balanced policy using SciPy beta quantiles and scalar KL root finding."""
from scipy.special import rel_entr
from scipy.stats import beta
from scipy.optimize import brentq
from math import log


def lower(k,n):
    return beta.ppf(.05/12,k,n-k+1) if k else 0


def ok(k,n,x,y):
    return n and k/n>=x and lower(k,n)>=y


def bound(k,upper):
    q=k/120
    if upper and k==120 or not upper and not k:
        return q
    def equation(p):
        return rel_entr(q,p)+rel_entr(1-q,1-p)+log(.05/72)/120
    return brentq(equation,q,1) if upper else brentq(equation,0,q)


valid=[(i,j) for i in range(61) for j in range(61)
       if ok(60-i,60,.95,.85) and ok(60-j,60,.85,.75) and ok(60-i,60-i+j,.85,.75)]
hi=[bound(i,True) for i in range(7)]
lo=[bound(i,False) for i in range(7)]
values=[10*(hi[c-x]-lo[a-x])+hi[d-y]-lo[b-y] for a,b in valid for c,d in valid
        for x in range(min(a,c)+1) for y in range(min(b,d)+1)]
print('valid, tables, min, best recall',len(valid),len(values),min(values),lower(20,20))
assert len(valid)==21 and len(values)==1960 and abs(min(values)-.638857744)<1e-8
assert abs(lower(20,20)-.760307786)<1e-8 and not any(x<=0 for x in values)
