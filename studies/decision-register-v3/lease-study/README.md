# Fictional notice date study v1

A small authored engineering control, not legal advice or real lease review. Notice dates are
facts explicitly stated in the source fixture. The study uses an **independent task**
rather than APP eligibility or Banking77 labels. No provision is interpreted, no tenant
eligibility is decided, and no real review or external effect occurs.

The exact one-line phrase control is a new analogue of the prior APP phrase matcher.
The bounded deterministic extractor recognizes only a deliberately small grammar:
full explicit ISO date statements, two paraphrases, one specifically framed amendment,
and two inert multilingual metadata lines. Everything else is UNKNOWN (including
unsupported languages, duplicates, disputed source, invalid dates and exceptions).
It is not a general NLP evidence engine; this labelled synthetic suite was authored
alongside the grammar and is not an independent holdout.

The verifier derives the controlling complete source span from the active immutable
document. Model proposals must agree with the version, digest, value, quote and
half-open UTF-8 interval. A valid substring is insufficient. Review is a separate,
explicitly fictional bound author/reviewer record; any source version change
invalidates earlier review. The same-source operator race is covered by both the historical local APP DB
suite and a new separate disposable PostgreSQL notice adapter. The notice review store
serializes amendment and review at the head row, keeps immutable prior records and
uses the unique version review constraint. Local test actors are synthetic and
trusted, not authenticated real reviewers. No public database or external action.

## Run

From this project directory:

```sh
node --test tests/semantic.test.mjs lease-study/notice.test.mjs
node lease-study/evaluate.mjs
node evaluate-model.mjs
node evaluate-model.mjs qwen
# Local-only PG17/16, no hosted account
bash tests/run-local.sh
bash lease-study/run-review-db.sh
# Optional real model output produced locally by a separate bounded runner
node lease-study/evaluate.mjs /path/to/raw-model-output.jsonl
```

Exact historical replay retains the original two output artifacts byte-for-byte.
The negative legacy reproduction intentionally exits nonzero. Evidence logged under
lease-study/evidence. No cloud API, paid inference, human participant, private record
or production deployment occurred. Results not yet inferred on the same cases must
be explicitly marked as missing; do not credit the bounded grammar as LLM inference.

## Recorded fresh model arm (30 December 2026)

The 20 exact prompt records and raw generated results are in `evidence/qwen-notice-prompts.json`
and `evidence/qwen-notice-raw.jsonl`. They were generated anew using a local CPU Qwen2.5-0.5B-Instruct
checkpoint, revision 7ae557604adf67be50417f59c2c2f167def9a775, BF16 two threads,
greedy 64 new tokens maximum. Pinned model-file hashes and exact runner hash accompany results.
The running inference thread was verified kernel socket-denied; preexisting worker threads
were not independently proven to inherit the filter. Local files only, no remote inference.
The shared Release Gate runner is the exact tracked `studies/release-v4/offline-main-thread-recorded.py`.
A separate TSYNC-enhanced runner may be used for a stronger future isolation test, but is not the
runner that produced these archived outputs.

The phrase control supported 1/6 known facts; the bounded grammar supported all 6/6 and abstained
on 14 difficult/out-of-scope cases. The actual model proposed a date in 18/20, got five known values
right, but only one of 18 quotes occurred in the source and **none** was the full controlling
supported quote. The verifier held all 20. This demonstrates why date-value accuracy alone is
not evidence support, and why an always-HOLD system is not useful on its own. These labels were
authored, not independent human evaluation. The grammar was constructed to cover this fixture,
so its 6/6 is a control rather than proof of generalization. Every proposed date remains HOLD
without an independently confirmed current source. No production, legal or client claim.

Recompute the exact report without inference:
```sh
node lease-study/evaluate.mjs lease-study/evidence/qwen-notice-raw.jsonl
# Fresh inference separately, with pinned local weights and explicit model runtime:
python ../release-v4/offline-main-thread-recorded.py /path/to/local/weights \
  lease-study/evidence/qwen-notice-prompts.json /tmp/new-notice-raw.jsonl
```
