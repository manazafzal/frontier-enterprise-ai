# EvalDiff — paired release assurance research prototype

A classifier challenger can improve aggregate accuracy while hurting a critical slice or increasing
business loss. EvalDiff accepts unique, binary truth/baseline/candidate pairs with a predeclared
mutually exclusive slice membership. Inputs and policy settings are experimental, not authenticated
release authority. Default authored synthetic fixture: 1,600 pairs across two slices.

## Phase 4 inference and decision rule (refactor candidate only)

- Wilson 95% confidence intervals describe individual accuracies. Exact two-sided McNemar uses a
  log-sum-exp binomial tail; zero discordance gives p=1. These are descriptive, not release tests.
- For candidate-minus-baseline correctness, let w, l, a denote candidate-only correct,
  baseline-only correct, and concordant counts, with n = w+l+a.
  For hypothesized difference d, let q = P(win)+P(loss). Maximize
  `w log((q+d)/2) + l log((q-d)/2) + a log(1-q)` over q in [|d|,1].
  Writing s=(w+l)/n and t=(w-l)/n, the restricted maximizer q_tilde is the feasible larger root of
  `q² - (s+t d)q + t d - (1-s)d² = 0`.
  The **Tango (1998) paired score** is `(t-d) / sqrt((q_tilde-d²)/n)`.
  Bisection inverts this score at one-sided critical z; zero discordances give endpoints
  ±z²/(n+z²), rather than a degenerate zero-width interval.
  Apply the same paired score to the truth-positive cases for recall. Pass only if the
  corresponding lower bounds exceed or equal their predeclared negative margins.
- Observed cost difference (arbitrary modeled units per case) is
  `FNcost*(FN_worse-FN_better)/n + FPcost*(FP_worse-FP_better)/n`.
  Each count is a paired, disjoint change event, not two independent model estimates.
  For each event let x = k/n, and D(x||p) be Bernoulli relative entropy.
  Invert the one-sided Chernoff inequality
  `Pr_p(Xbar <= x) <= exp(-n D(x||p))` for x < p, and the reverse tail for x > p.
  Split the cost endpoint alpha across all eight (four events × two tails) bounds, then combine
  them with the signed cost weights. The resulting two-sided cost interval is conservative
  with at least nominal finite-sample coverage under iid paired sampling. Clip to the known
  loss-difference support [-max(FNcost, FPcost), +max(FNcost, FPcost)].
  Gate on its **upper confidence bound**, not on the observed point difference. Zero observed
  changes still give a nonzero upper bound, e.g. the upper probability of an unseen event is
  1-tail^(1/n). This avoids the zero-variance percentile-bootstrap failure.
- Multiplicity: with m equal to predeclared slice count plus overall, allocate
  alpha/(3m) to each accuracy lower limit, recall lower limit and two-sided loss interval.
  Bonferroni does not need independent comparisons. The resulting joint coverage target is
  **nominal, not guaranteed finite-sample**, because Tango is asymptotic; the loss-component
  bound itself is finite-sample. The displayed upper score endpoints are descriptive, not part
  of the joint gate; Wilson and McNemar are also descriptive. Missing slices still consume the
  planned allocation.
- Defaults: minimum total pairs 100, minimum positive cases 20, accuracy margin 10 percentage
  points, recall margin 10 percentage points, alpha 0.05, FN cost 10, FP cost 1, strict
  maxCostIncrease=0. All slices and overall must pass. Missing/small/single-class slices,
  insufficient positives, invalid data, and invalid policies fail closed. No finite sample with
  observed identical predictions alone can prove zero population loss increase.
- Independence, fixed model versions, prespecified costs/margins and sampling are requirements;
  clustered observations or reused/adaptively selected data need different inference.
  Conditional recall is evaluated among positive cases; pooled inference assumes an iid target
  mixture, not arbitrary fixed stratum weights. Use the appropriate design-aware method if
  sampling was stratified. The paired score interval is asymptotic, not a universal coverage proof.

## Explicit regression results

For the intentionally identical balanced examples at total n=100 and n=800 in one required
slice, the test policy is fixed in advance: accuracy margin 0.10, recall margin 0.15, allowable
loss increase 0.8 modeled units per case (FN=10, FP=1), alpha=0.05. Both models' predictions agree
on all cases. Results:

| n | Wins | Losses | Accuracy lower | Recall lower | Loss upper | Verdict |
|---|---:|---:|---:|---:|---:|---|
| 100 | 0 | 0 | -0.0542048381 | -0.1028354949 | 0.7300111325 | PASS |
| 800 | 0 | 0 | -0.0071129674 | -0.0141254608 | 0.0940162533 | PASS |

These are synthetic regression-test margins, not a recommendation or enterprise risk tolerance.
The unchanged strict zero loss tolerance BLOCKs identical predictions because uncertainty is
not zero. The same example policy passes two named slices at n=100 and n=800 per slice.
A separate 1,600-pair synthetic regression improves aggregate and priority accuracy while
priority recall falls from 85% to 50%. With permissive cost tolerance for isolation, **recall alone
vetoes** the release. An all-positive/all-negative slice, absent slice, and scarce positive sample
also BLOCK for explicit reasons.

The default authored fixture remains BLOCK. Aggregate accuracy 90.0% → 91.5%; observed modeled
cost 0.10 → 0.535. Standard accuracy 90% → 98%, but cost upper exceeds zero; priority accuracy
90% → 85% and positive recall 100% → 80%, with recall lower and cost upper both failing.
These are authored failure cases, not real-model measurements.

## Observed offline two-model evaluation
The 120-case public Banking77 adapted security-review benchmark used actual local SmolLM2-135M
and Qwen2.5-0.5B inference. Exact accuracy rose 55/120 → 70/120, while security recall fell
55/60 → 20/60. Baseline invalid outputs: 17; candidate invalid outputs: 0; complete pairs: 103.
Completeness and predeclared slice-size controls BLOCK. Complete-pair engine output is diagnostic,
not an iid inference claim. All actual prompts, raw responses, source commits, model hashes,
reproduction and the independent completeness veto are under
[evidence/phase4/model-benchmark](../evidence/phase4/model-benchmark/).

## Run

```sh
node --test tests/evaldiff.test.mjs
node --input-type=module -e "import {run} from './apps/evaldiff.mjs'; console.log(await run())"
```

## Production gaps and provenance

The previous public server run (28 December 2026) reproduced the older fixture BLOCK and
persisted a signed research receipt. This refactor changes neither live hosting nor release
authority. Caller-supplied labels do not independently verify truth. Still required:
blind labels/version locking, drift checks, clustered and repeat-test corrections, production
identity-bound release controls and independent validation. No actual deployment/release occurs.

References: [Tango (1998), efficient score for paired proportions](https://pubmed.ncbi.nlm.nih.gov/9595618/);
[Wang et al., 2022, section 2.3 score interval](https://pmc.ncbi.nlm.nih.gov/articles/PMC10763857/);
[NIST Wilson proportion interval](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm).
