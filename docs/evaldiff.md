# EvalDiff — paired release assurance research prototype

A classifier challenger can improve aggregate accuracy while hurting a critical slice or increasing the actual business loss. EvalDiff accepts paired binary predictions: unique ID, predeclared mutually exclusive slice, truth, baseline and candidate predictions (strictly 0 or 1). It calculates server-side statistics. Default authored synthetic fixture has 1,600 pairs across two slices; no real model or customer claims.

## Gate
- Wilson 95% confidence intervals on both individual accuracies; these are marginal, not differences.
- Exact two-sided McNemar via a log-sum-exp of Binomial(n_discordant, 0.5) tail; no discordance gives p=1. This tests equal marginal correctness, **not** non-inferiority.
- Paired accuracy difference D_i in {-1,0,1}. With independently sampled paired cases, Hoeffding gives one-sided lower bound mean(D) − sqrt(2 log(m/alpha)/n), where m is number of predefined slices plus aggregate. Union bound controls simultaneous error at alpha across those comparisons. Conservative; no normal approximation. Non-inferiority passes only when every lower bound ≥ −margin.
- Cost-weighted observed loss: (FN × FN cost + FP × FP cost)/n. Candidate excess must stay within the specified tolerance on each slice and overall. This is a point-estimate gate, not a confidence interval.
- Missing/too-small/single-class slices veto promotion. Duplicate IDs, unknown slices, invalid values or policy settings are rejected. Policy configuration here is an experimental parameter, not authenticated release authority.

## Default result
Aggregate accuracy 90.0% → 91.5%; paired McNemar p≈0.08969; cost 0.10 → 0.535 arbitrary cost units per case. Standard slice improves 90% → 98% but priority worsens 90% → 85%. BLOCK. This is an engineered synthetic failure for explanation, not a measured improvement in a real classifier.

## Run
```
node --test tests/evaldiff.test.mjs
node --input-type=module -e "import {run} from './apps/evaldiff.mjs'; console.log(await run())"
```
## Production gaps
Pre-register slices/margins/costs and freeze dataset/version/config; blind held-out labels and repeated release tests; correct inference for correlated or repeated observations; add drift/label-quality checks and confidence bounds on loss. Caller-supplied labels do not independently verify truth. No real release occurs. A positive result cannot promise model safety.

References: [NIST Wilson proportion interval](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm); [statsmodels exact McNemar documentation](https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html).

## Deployed integration (28 Dec 2026)
Public server run reproduced the release BLOCK and persisted an HMAC-signed audit receipt in Supabase. The benchmark is authored synthetic paired evidence, not a deployed classifier.
