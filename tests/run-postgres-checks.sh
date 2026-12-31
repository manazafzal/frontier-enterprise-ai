#!/usr/bin/env bash
set -euo pipefail
for suite in gateway gateway-principal gateway-outage gateway-outbox decision-register; do
  bash "tests/run-${suite}-postgres.sh"
done
