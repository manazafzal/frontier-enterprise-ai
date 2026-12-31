// Evidence coverage for the curated read-only source route. No client
// confirmation or reviewer capacity exists at this public boundary.
import { FIELDS, reviewManifest, sha, scope } from './facts.mjs';

export async function buildPublicScopeEnvelope(bundle, activeHash) {
  const reviewed = await reviewManifest(bundle, { activeHash });
  const manifest = JSON.parse(bundle.manifestText);
  const evidence = FIELDS.map((field) => {
    const fact = manifest.facts[field];
    return {
      field,
      factId: fact.fact_id,
      proposedValue: fact.value,
      sourceHash: fact.source_doc.sha256,
      sourceVersion: fact.source_doc.version,
      span: fact.text_span,
      confirmed: false,
      support: fact.value !== 'unknown' && fact.text_span !== null,
    };
  });
  const missingSpans = evidence.filter((item) => !item.support).map((item) => item.field);
  const missingEvidence = [
    ...missingSpans,
    ...(!reviewed.proof_trace.active_source ? ['currentSourceRevision'] : []),
    'independentReview',
  ];
  const payload = {
    schemaVersion: 'decision-register-public-evidence-v1',
    scope,
    ruleVersion: manifest.rule_version,
    sourceVersion: manifest.document.version,
    manifestSha256: bundle.manifestSha256,
    tupleSha256: manifest.tuple_sha256,
    evidence,
    missingEvidence,
    proposalCompleteness: {
      complete: FIELDS.length - missingSpans.length,
      required: FIELDS.length,
      measure: 'SUPPORTED_CURATED_PROPOSAL_COVERAGE_NOT_ENTAILMENT',
    },
    reviewerCapacity: { status: 'UNAVAILABLE_PUBLIC_READ_ONLY', allocated: 0 },
    status: 'HOLD',
    reason: reviewed.reason,
    // This is a static evidence digest, not a signed execution receipt.
    receiptKind: 'SHA256_UNKEYED_FIXED_ORDER_ENVELOPE_V1',
  };
  return {
    reviewed,
    decisionObject: { ...payload, receiptSha256: await sha(JSON.stringify(payload)) },
  };
}
