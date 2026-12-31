#!/usr/bin/env bash
# Run from the Frontier root with clean, version-pinned sibling repositories and a staging URL.
set -euo pipefail
: "${SITE_URL:?Specify a candidate site for the route checks}"
export LAB_ROOT="${LAB_ROOT:-../enterprise-ai-systems-lab}"
export PROOF_ROOT="${PROOF_ROOT:-../last-review-slot}"
for tool in node npm python3 pg_config sha256sum gitleaks; do
  if ! command -v "$tool" >/dev/null; then echo "Required tool unavailable: $tool" >&2; exit 2; fi
done
for f in "$LAB_ROOT/SHA256SUMS" "$PROOF_ROOT/v3/SHA256SUMS" evidence/scenario-assurance/SHA256SUMS; do
  test -s "$f" || { echo "Missing inventory $f" >&2; exit 2; }
done
npm ci
npm run lint
npm test
node --test tests/portfolio-evidence.test.mjs
node scripts/check-scenario-counts.mjs --expect 7940
(cd controls && sha256sum -c SHA256SUMS)
(cd evidence/scenario-assurance && sha256sum -c SHA256SUMS)
(cd "$LAB_ROOT" && sha256sum -c SHA256SUMS && cd evidence/scenario-assurance && sha256sum -c SHA256SUMS)
(cd "$PROOF_ROOT/v3" && sha256sum -c SHA256SUMS && npm ci && npm test && npm run test:postgres)
bash tests/run-postgres-checks.sh
npm audit --omit=dev --audit-level=high
gitleaks dir . --redact
node scripts/check-ui-routes.mjs
echo "Cross-repository automated checks complete. Review the recorded results and visual evidence."
