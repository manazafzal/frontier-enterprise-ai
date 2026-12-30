import test from "node:test";
import assert from "node:assert/strict";
import {
  k3and,
  makeDocument,
  makeManifest,
  reviewManifest,
  FIELDS,
  VOCAB,
} from "../edge/facts.mjs";
test("all 9 Kleene K3 conjunction entries, unconfirmed negative and exception precedence", async () => {
  const vals = ["TRUE", "FALSE", "UNKNOWN"];
  const table = [
    ["TRUE", "FALSE", "UNKNOWN"],
    ["FALSE", "FALSE", "FALSE"],
    ["UNKNOWN", "FALSE", "UNKNOWN"],
  ];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) assert.equal(k3and(vals[i], vals[j]), table[i][j]);
  const lines = FIELDS.map(
    (field) => VOCAB[field][{ role: "sole", date: "current", personal: "no" }[field] || "yes"],
  );
  const doc = await makeDocument({ id: "negative-note", version: 1, text: lines.join("\n") });
  const bundle = await makeManifest(doc);
  const unconfirmed = await reviewManifest(bundle, { activeHash: bundle.manifestSha256 });
  assert.equal(unconfirmed.status, "HOLD");
  assert.equal(unconfirmed.proof_trace.truth, "UNKNOWN");
  assert.ok(
    unconfirmed.proof_trace.leaves.every((l) => l.truth === "UNKNOWN" && l.fact_id && l.doc_sha256),
  );
  const confirmation = {
    manifestSha256: bundle.manifestSha256,
    author: "fictional-author",
    reviewer: "fictional-reviewer",
    fields: FIELDS,
    reviewKind: "FICTIONAL_OPERATOR_REVIEW",
  };
  assert.equal(
    (await reviewManifest(bundle, { activeHash: bundle.manifestSha256, confirmation })).status,
    "NOT_TRIGGERED",
  );
  assert.equal(
    (await reviewManifest(bundle, { activeHash: "0".repeat(64), confirmation })).reason,
    "STALE_SOURCE_REVISION",
  );
  for (const risky of [
    lines.join("\n") + "\nThis statement was superseded by a later source.",
    lines.join("\n") + "\nAn exception applies to the reviewed tenancy.",
    lines.join("\n") + "\nThe scope describes a different workflow.",
  ]) {
    const d = await makeDocument({ id: "semantic-risk", version: 1, text: risky });
    const b = await makeManifest(d);
    const c = { ...confirmation, manifestSha256: b.manifestSha256 };
    const result = await reviewManifest(b, { activeHash: b.manifestSha256, confirmation: c });
    assert.equal(result.status, "HOLD");
    assert.ok(result.proof_trace.leaves.every((l) => l.truth === "UNKNOWN"));
  }
});
