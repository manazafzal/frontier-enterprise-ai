# Portfolio master verification

The local acceptance gate runs the six historical scenario campaigns (7,940
primary test cases) and existing 14-system control contract, using clean,
versioned source checkouts rather than presenting old JSON files as new runs.

## Reproduce

Make three sibling checkouts named `frontier`, `lab`, `proof`. Use Node 24,
Python 3.12 and local PostgreSQL 16 or 17. Install pinned dependencies before
the offline check:

```sh
(cd frontier && npm ci)
(cd proof/v3 && npm ci)
(cd lab/architecture/three-plane-reference && npm ci)
python -m pip install -r frontier/studies/release-v4/requirements.txt
python -m pip install -r lab/products-host-stage/requirements.txt
python -m pip install -r lab/products-stage/incident-atlas/v3/requirements.txt
export PG_BIN_DIR="$(pg_config --bindir)"
export PG_SHARE_DIR="$(pg_config --sharedir)"
python frontier/scripts/verify-portfolio-master.py --root . --output /tmp/portfolio-evidence
```

Choose a fresh output directory. The native runners start disposable loopback
test databases and services; never use a hosted database or customer account.
The GitHub Actions workflow pins the companion checkout commits; update those
pins explicitly for every coordinated Lab or ProofWeave release. The companion
pins are immutable snapshots, not moving aliases for future main branches;
the runner does not automatically follow later live releases. The actual three Git revisions,
runtime versions, dependency manifests, commands, local elapsed times and
evidence digests are captured in `master-report.json`. All command logs and
fresh case records remain in the output folder, including failures.

The verifier compares every stable field of all recorded cases, not just a
total or a PASS label. It excludes only elapsed timings, and the Atlas
`observed_evidence` trace packet containing fresh trace IDs/timestamps. The
Atlas native runner independently verifies those packets and the expected vs.
actual outcomes. No data is refetched to overwrite historical source fixtures.
Any changed stable result, missing or duplicate case, explicit failure, broken
digest, or failed required subprocess makes the local gate fail. Correctly
withheld work counts as an expected guardrail outcome, not an approval.

## Release boundary

This is a bounded software verification, not independent human testing,
prospective model-quality evidence, production load/SLA certification or a
statement of customer deployment. Publication, dependency vulnerability
audits, guest-host availability, visual accessibility and search indexing
remain separate gates; a local pass cannot substitute for them. See
`scripts/verify-all.sh` for the earlier online/publication checks and
`controls/README.md` for the individual contract.

The local gate additionally verifies the offline dependency declaration/lock
contract (not a vulnerability audit or legal opinion), native ProofWeave
backup/restore, and the distinct UCI SMS heldout study through its frozen
artifact checksums, focused tests and exact direct/loopback gate replay.
No source corpus is fetched or fresh model training performed by this gate.
The SMS holdout is reported separately and adds zero to the 7,940 count.
The private guest-server deployment and actual public-site/SEO checks remain
separate externally verified scopes.

The output report explicitly marks the dependency vulnerability audit and
publication as not evaluated. Local timings never imply a production SLO.
