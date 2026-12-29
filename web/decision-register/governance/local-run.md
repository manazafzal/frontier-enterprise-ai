# Local Decision Register review workflow

This is a fictional local research prototype. No data about a real applicant, user or customer; no external action, live AI service, real publication, compliance certification or legal advice.

1. Clone the public research repository, `https://github.com/manazafzal/frontier-enterprise-ai`, and check out the documented Decision Register research revision. The source branch contains the local service, migration, tests and UI.
2. Install compatible Node.js, npm and PostgreSQL command-line tools (PostgreSQL 17 was used for local verification; `initdb`, `pg_ctl`, and `psql` must be available). Run `npm ci`.
3. For a disposable loopback demonstration, run `npm run demo:decision-register`. The helper creates a fresh temporary local PostgreSQL database and two distinct mock actors. It reports the path of a local actor configuration file; only the local operator should read this file. Tokens are test-only, generated randomly and removed with the disposable database on shutdown. On a system with tools outside PATH, set the documented `PG_BIN_DIR` and, where needed, `PG_SHARE_DIR` for those installed tools.
4. Open `http://127.0.0.1:8798/decision-register/` (or the configured local port) and connect with the local operator-provided fictional author token. No credential is built into the web page. The input is cleared when connecting; token is held in page memory only, never saved in browser storage. Do not reuse a real password or API key.
5. Choose fictional context; all assumptions begin unknown. Save a HOLD, resolve facts and any unmatched decision-kind or new personal-information category, submit draft, connect the separate reviewer token, then approve or return for clarification. Connect the original author again to mark a reviewed version recorded locally. No external publication occurs.
6. Inspect or export the hash-linked local event chain. Preserve an authorised trusted head externally if you need to detect complete-history replacement. This disposable service has no production identity, independent external trust anchor or privacy-policy certification.
7. As author, change a vendor/data/rule version or assumed fact. Save; prior approval is removed and review reopens. Do not assume an edit is saved until the service confirms it. A repeated request can return its historical commit; the interface retrieves the latest version before showing approval, or requires a refresh if it cannot verify current state.
8. Stop the helper with Ctrl-C. The temporary database is destroyed. Download any fictional audit JSON you need before shutdown; do not submit confidential data.

The public website is a static browser classifier only. Its local review panel does not accept credentials or attempt API connections on public hostnames. The official sources and example governance pack can be read without connecting a local actor.

Use the repository's automated test instructions for recorded local verification. Real-world deployment would require separate authorisation, identity lifecycle, data protection assessment, operational monitoring and legal review.
