# Decision Register v3 — evidence-first scope review

This is an additive staged research implementation, not legal advice, a
compliance certificate, a system for deciding a tenant's suitability, or
a production deployment. All workflow facts are fictional. No actual
personal data, real adverse action or external publication is allowed.

## Why this change matters

The earlier browser-only classifier assumed dropdown values were established
facts. `node tests/red-legacy.mjs` deliberately fails against the original
unchanged implementation: a naked unsupported negative returns NOT_TRIGGERED
rather than HOLD. The new public read-only route never treats proposed
negatives as established. A trusted assigned author/reviewer workflow is
separate from the public demo.

The six required criteria use Strong Kleene three-valued conjunction:

| ∧ | TRUE | FALSE | UNKNOWN |
|---|---|---|---|
| TRUE | TRUE | FALSE | UNKNOWN |
| FALSE | FALSE | FALSE | FALSE |
| UNKNOWN | UNKNOWN | FALSE | UNKNOWN |

All unconfirmed facts, absent/ambiguous support, and superseded evidence map
to UNKNOWN. Beyond K3, the conservative admission policy HOLDs **any**
unresolved or incomplete review, even a logical FALSE with another UNKNOWN.
Only an independently confirmed complete, current snapshot may produce
conditional NOT_TRIGGERED (known negative) or DISCLOSURE_REVIEW (all positive).
Neither is legal certification. Date/role exclusions still require confirmed
support and are never supplied by a client as a naked enum.

Each proof trace contains a leaf per field: fact_id, source_version,
doc_sha256, exact UTF-16 start/end offsets and rule version, proposed value,
effective truth, confirmation actor and reason. The derivation root carries
the K3 outcome, explicit precedence, active snapshot check, and tuple hash.
The immutable decision tuple binds doc_sha256, model_id, prompt_hash,
rule_version and facts; the deterministic proposer uses a specification
digest, **not** an invented LLM prompt. Review history joins the exact
immutable candidate on its manifest hash and active source revision.

## Evidence and model boundary

Six short official excerpts from Australia's Privacy Act compilation,
OAIC guidance/news/AML privacy guidance, and AUSTRAC real-estate/reform
guidance are cited in `evidence/anchors.json` and `source-verification.json`.
Each excerpt has a short quote and exact span locator/hash. The latter
records direct HTML checks on two OAIC documents; remaining excerpts were
verified directly in official web results. Excerpt hashes are not full-page
hashes. These official excerpts guide the review rule; **they do not establish
facts about a client's entity, arranged use, personal data or significant
effect**. Fictional workflow notes are separate immutable documents.

The deterministic full-line phrase proposer is intentionally narrow. It
abstains on duplicate, embedded, context-ambiguous, exception, superseded
and unknown inputs. It cannot establish entailment generally. On a fixed
assistant-authored 12-document, 72-field rubric it matched 70 and abstained
on two paraphrases. The benchmark is not an independent human label set.

Actual local open-weight model experiment: SmolLM2-135M-Instruct, pinned
repository revision 12fd25f77366fa6b3b4b768ec3050bf629380bac, q4 ONNX CPU,
@huggingface/transformers 3.8.1, greedy generation, no paid API. All 12
preregistered inputs completed (8 questions tied to real public excerpts,
4 fictional controls). 2/12 valid formatted outputs, zero supplied
a source-matching supported quote. 8/8 known propositions missed; precision
undefined because no supported quotes were accepted. Zero model false accepts
is **not** evidence of general safety. Raw failures are preserved.
This recorded run is visible as a persisted immutable model experiment,
not online model inference.

The seeded adversarial oracle separately supplied 5 *constructed* proposals
with real matching substrings but invalid semantics (negated quoted assertion,
exception/wrong scope, outdated version, duplicated ambiguous quote,
out-of-scope official text). A dumb substring baseline accepted all five.
The curated context verifier rejected all five and passed one positive
control, which still requires independent review. It checks fixed proposition
labels/scope/anchor spans, not general natural-language entailment. Results
are in `evidence/model-evaluation.json`. Human override rate, rubber-stamp
rate, field transfer to real reviewers and production effectiveness are
unmeasured. No real human participant or human-labelled benchmark is claimed.

## Real PostgreSQL boundary

`migration.sql` is one non-destructive additive migration in private
`portfolio_v3_register`. It creates immutable versioned evidence, official
excerpt registry, model raw/rubric/report audit hashes, workspace membership,
review projection and immutable review event history. RLS and private-schema
ACLs deny direct access to anon/authenticated/service_role; narrow fixed
RPCs mediate all use. Source heads move strictly forward; a new head makes
existing review HOLD immediately. A refresh creates a new record revision,
clears confirmation and logs the event. Independent review is bound to the
exact current revision and digest and protected with row locking. Duplicate
initial creation is idempotent within the assigned author/case/workspace.
The event query checks the current projection matches the final event.
These controls assume a trusted database administrator, and are not an
independently signed or time-anchored audit system.

No real hosted subjects are provisioned. The existing Supabase auth UID
is used only with explicitly assigned, server-owner-controlled actor rows.
The local tests use fake JWT subject claims and a simulated two-person
fictional role review; this proves database role/transition behavior in a
disposable instance, not Supabase JWT identity rollout. A stolen privileged
DB or service credential is outside the fixture's trust boundary. Never
grant the private schema to client roles or expose service keys.

Public Edge Function `edge/index.ts` reads the fixed service-role-only
`register_v3_demo()` RPC, recomputes all manifests, fails closed on any
hash/quote mismatch and returns HOLD. It accepts bounded GET only with no
query parameters, permits the portfolio origin only for CORS and uses a
server-only secret from Supabase environment. POST/edit/review is not exposed
on the Edge Function. It returns curated data only. No generic outbound
fetch, model call, user submission or real action happens on hosted demo.
Rate limiting/quotas, provider uptime and identity setup remain deployment
requirements.

Public response example (abbreviated; all exact values returned by the RPC):

```json
{
  "status": "HOLD",
  "mode": "CURATED_PERSISTED_POSTGRES_PUBLIC_RESEARCH",
  "cases": [{
    "id": "company-only",
    "source_version": 1,
    "manifestSha256": "<verified hash>",
    "source_doc": {"kind": "FICTIONAL_WORKFLOW_NOTE"},
    "facts": {"personal": {"value": "no", "confirmed_by": null}},
    "decision_tuple": {"model_id": "deterministic:exact-line-and-scope-v3"},
    "proof_trace": {"operator": "KLEENE_K3_AND", "truth": "UNKNOWN"},
    "status": "HOLD",
    "reason": "INDEPENDENT_CONFIRMATION_REQUIRED",
    "human_override_rate": null
  }],
  "anchors": ["six pinned official excerpt records with hash, title, URL and span"],
  "modelEvidence": {"summary": {"modelCases": 12, "validFormat": 2, "contextAccepted": 0}}
}
```

Private authenticated RPCs (not exposed by the public Edge route):
- `register_v3_start(case_id)`: assigned author only; current pinned case.
- `register_v3_get(record_id)`: author or reviewer in same assigned workspace;
  returns current projection, exact evidence manifest, and history.
- `register_v3_refresh(record_id, revision)`: author only; CAS, new-source
  version, clears confirmation.
- `register_v3_confirm(record_id, revision, manifest_sha256, fields)`:
  distinct assigned reviewer; all six explicitly reviewed fields required.
  Unknown remains HOLD. No one can trigger the function via public demo.
- `register_v3_demo()`: service_role only, fixed curated snapshot.

## Verification / reproduce

Inside an unprivileged local scratch directory only:
```sh
# Deliberate failing reproduction of old unsupported-negative behavior.
node tests/red-legacy.mjs
# Pass: all nine K3 entries and explicit context HOLD controls.
node --test tests/semantic.test.mjs
# Actual local PostgreSQL 17.12, disposable cluster (NOT hosted):
# Set PG_BIN_DIR and PG_SHARE_DIR to an installed PostgreSQL distribution.
# RELEASE_PG_PACKAGE names a package.json with installed pg dependency.
bash tests/run-local.sh
# Rebuild the seeded document manifests and model experiment audit from artifacts:
node build-register.mjs
{ sed '$d' 001_register.sql; cat seed.sql; echo COMMIT\;; } > migration.sql
# Re-score exact raw local outputs, no new inference:
node evaluate-model.mjs
```

Actual PostgreSQL 17.12 tests passed: unconfirmed negative HOLD; 11 curated
cases HOLD and 6 source quotes verified; anonymous/direct DB rights denied;
wrong tenant, unassigned actor and same-author review blocked; wrong digest
and incomplete review rejected; concurrency 1-of-2; source drift invalidates
review; downgraded source head rejected; refresh opens revision and new
independent confirmation; unknown stays HOLD; immutable candidate/event/model
records reject mutation; quote tamper rejected. Red, K3 and DB logs are in
`evidence/`.

For model rerun: install pinned `@huggingface/transformers@3.8.1` inside
`model-run/`, fetch model files from exact public Hugging Face revision into
`model-run/model` (see `evidence/model-sha256.txt`), verify hashes, execute
`node run-model.mjs` from `model-run/`. The script disables remote model
loading. Model weights and node_modules are not part of the published source.
No actual cloud deployment, database change, user identity, legal opinion or
new website branding was made in this local task.

### Supplemental second actual model (source evidence only)

A second local ONNX q4 run, `onnx-community/Qwen2.5-0.5B-Instruct` revision
22942cb7d7ba4cc81bb4673549ca4d4614469b5e, completed **the same fixed 12 prompts
and rubric**, without prompt retuning or a hosted model. Runtime and all model
file hashes are in `evidence/qwen-runtime.json` and
`evidence/qwen-sha256.txt`. Reproduce with `model-run/run-qwen.mjs` and
`node evaluate-model.mjs qwen`. Valid format 5/12; context-supported exact
quotes 2/12 (both real public excerpts); known propositions missed 6/8
(affirmative 2/4, negative 4/4); quote-support precision 2/2 under this small
curated assistant rubric, not general performance. No unsupported proposal
was allowed to make an operational decision. All outputs, including the two
supported proposals, remain HOLD without human review. The raw outputs include
malformed uncertainty, wrong contextual judgments and paraphrased false quotes.

See `evidence/model-comparison-summary.json` for the two runs and exact
artifact hashes. The frozen migration's persisted model record is the SmolLM2
run; the Qwen run is supplemental evidence in source, not yet a second DB row
or live service. No hidden benchmark selection or paid inference.

## Publication verification
The additive UTF-8 expansion is in utf8/. Old migration, seed and recorded evidence are byte-identical; the source was reformatted to fit the repository linter and 120-character limit. A fresh build reproduced seed, anchors, fixtures and both model evaluation JSON files byte-for-byte. Run from this directory: node --test tests/semantic.test.mjs and bash tests/run-local.sh (after repository npm ci, with PostgreSQL installed, as non-root). The runner applies the original migration then the additive UTF-8 migration before both native test suites. Deployment remains a separate operation.

## Additive public-source control envelope

The dedicated curated edge/index.ts handler also emits a versioned
decisionObject in each fixed case response. It records source/rule version,
verified source and tuple hashes, proposed exact spans, missing source evidence
and independent review, a six-field supported-proposal score and explicit
UNAVAILABLE_PUBLIC_READ_ONLY capacity. Every public response remains HOLD.
A complete six-field proposal does not mean sufficient evidence or independent
review. The envelope is replayable via a fixed-order unkeyed SHA-256 digest,
not a signature or proof of independent human review. Original immutable
manifests and recorded evidence are unchanged. This is a source handler
candidate; the separate shared hosted workbench has not been changed.
