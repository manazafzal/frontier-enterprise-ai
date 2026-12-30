import assert from "node:assert/strict";
import { classify } from "../edge/legacy-register.mjs";
// Regression specification (expected failing against old naked enum classifier):
// An unsupported negative alone is not enough for an evidentiary finding.
assert.equal(
  classify("individual-lease", { personal: "no" }).status,
  "HOLD",
  "unconfirmed negative must not authorize a NOT_TRIGGERED finding",
);
