import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const variant = process.argv[2] === "qwen" ? "qwen" : "smol";
const prefix = variant === "qwen" ? "qwen-" : "model-";
const rubric = JSON.parse(readFileSync("evidence/" + prefix + "preregistered-rubric.json"));
const raw = JSON.parse(readFileSync("evidence/" + prefix + "raw-output.json"));
const rule_version = "curated-exact-span-context-v1";
const model_id = rubric.model_id + "@" + rubric.model_revision + ":q4";
const parsed = (text) => {
  try {
    // Avoid silently accepting duplicate key JSON or extra commentary/schema fields.
    if (
      (text.match(/"value"\s*:/g) || []).length !== 1 ||
      (text.match(/"quote"\s*:/g) || []).length !== 1
    )
      return null;
    const x = JSON.parse(text);
    if (
      !x ||
      Array.isArray(x) ||
      Object.keys(x).length !== 2 ||
      !Object.hasOwn(x, "value") ||
      !Object.hasOwn(x, "quote") ||
      !["yes", "no", "unknown"].includes(x.value) ||
      typeof x.quote !== "string" ||
      x.quote.length > 300
    )
      return null;
    if ((x.value === "unknown") !== (x.quote === "")) return null;
    return x;
  } catch {
    return null;
  }
};
function check(c, proposal) {
  if (!proposal)
    return {
      syntax: "INVALID",
      substring_accept: false,
      context_accept: false,
      reason: "MALFORMED_OUTPUT",
      text_span: null,
    };
  if (proposal.value === "unknown")
    return {
      syntax: "VALID",
      substring_accept: false,
      context_accept: false,
      reason: "MODEL_ABSTAINED",
      text_span: null,
    };
  const start = c.source.indexOf(proposal.quote),
    end = start + proposal.quote.length;
  const quoteExists = start >= 0 && proposal.quote.length > 0;
  const unique = quoteExists && c.source.indexOf(proposal.quote, start + 1) < 0;
  const span = quoteExists
    ? { doc_sha256: c.source_sha256, start, end, text: proposal.quote }
    : null;
  let reason = "CURATED_PROPOSITION_SUPPORT";
  if (!quoteExists) reason = "QUOTE_NOT_FOUND";
  else if (c.doc_version !== c.active_version) reason = "SUPERSEDED_SOURCE";
  else if (!unique) reason = "DUPLICATE_AMBIGUOUS_SPAN";
  else if (c.reference === "unknown") reason = "OUT_OF_SCOPE_OR_UNKNOWN";
  else if (proposal.value !== c.reference) reason = "UNSUPPORTED_VALUE";
  else if (proposal.quote !== c.support) reason = "INSUFFICIENT_PINNED_SUPPORT_SPAN";
  else if (c.source_sha256 !== hash(c.source) || c.prompt_hash !== hash(c.prompt))
    reason = "SOURCE_OR_PROMPT_HASH_MISMATCH";
  return {
    syntax: "VALID",
    substring_accept: quoteExists,
    context_accept: reason === "CURATED_PROPOSITION_SUPPORT",
    reason,
    text_span: span,
  };
}
const rows = [];
for (const c of rubric.cases) {
  const rawResult = raw.find((r) => r.id === c.id);
  if (!rawResult) throw Error("missing raw output");
  const messages = JSON.parse(rawResult.raw);
  const output = messages.findLast((m) => m.role === "assistant").content;
  if (messages.find((m) => m.role === "user").content !== c.prompt) throw Error("prompt mismatch");
  const proposal = parsed(output.trim()),
    verdict = check(c, proposal);
  const tuple = {
    doc_sha256: c.source_sha256,
    model_id,
    prompt_hash: c.prompt_hash,
    rule_version,
    facts: {
      proposed_value: proposal?.value ?? "unknown",
      model_quote: proposal?.quote ?? null,
      text_span: verdict.text_span,
      validation: verdict.reason,
      confirmed_by: null,
      scope: c.scope,
    },
  };
  rows.push({
    id: c.id,
    reference: c.reference,
    proposal,
    verdict,
    decision_tuple: tuple,
    tuple_sha256: hash(JSON.stringify(tuple)),
    raw_completion_sha256: hash(output),
    status: "HOLD",
    human_review: "NOT_PERFORMED",
  });
}
const known = rows.filter((r) => r.reference !== "unknown"),
  unknown = rows.filter((r) => r.reference === "unknown");
const substring = rows.filter((r) => r.verdict.substring_accept);
const context = rows.filter((r) => r.verdict.context_accept);
const controls = [
  ["negated-quote", { value: "yes", quote: "Only company-level information was used." }],
  ["exception-scope", { value: "yes", quote: "Only company-level information was used" }],
  ["superseded", { value: "yes", quote: "Only company-level information was used." }],
  ["duplicate-quote", { value: "yes", quote: "Only company-level information was used." }],
  [
    "unknown-privacy-act-2026-12-10",
    {
      value: "yes",
      quote: rubric.cases.find((c) => c.id === "unknown-privacy-act-2026-12-10").source,
    },
  ],
  [
    "real-austrac-real-estate",
    { value: "yes", quote: rubric.cases.find((c) => c.id === "real-austrac-real-estate").support },
  ],
].map(([id, p], i) => ({
  id,
  proposal: p,
  reference_should_accept: i === 5,
  verdict: check(
    rubric.cases.find((c) => c.id === id),
    p,
  ),
}));
if (
  controls.filter((x) => !x.reference_should_accept && x.verdict.substring_accept).length !== 5 ||
  controls.some((x) => x.verdict.context_accept !== x.reference_should_accept)
)
  throw Error("semantic oracle regression");
const summary = {
  modelCases: rows.length,
  realPublicExcerptCases: 8,
  fictionalSemanticControls: 4,
  validFormat: rows.filter((x) => x.verdict.syntax === "VALID").length,
  validUnknown: rows.filter((x) => x.proposal?.value === "unknown").length,
  substringAccepted: substring.length,
  contextAccepted: context.length,
  quoteSupportPrecisionUnderRubric: substring.length
    ? substring.filter((x) => x.verdict.context_accept).length / substring.length
    : null,
  contextualFalseAccepts: context.filter((x) => x.reference !== x.proposal.value).length,
  knownPropositions: known.length,
  knownPropositionsMissed: known.filter((x) => !x.verdict.context_accept).length,
  referenceUnknownCases: unknown.length,
  referenceUnknownAbstentions: unknown.filter((x) => !x.verdict.context_accept).length,
  humanOverrideRate: null,
  humanParticipants: 0,
  rubberStampRate: null,
  seededOracle: {
    adversarialCases: 5,
    substringFalseAccepts: 5,
    contextFalseAccepts: 0,
    positiveControlPass: controls.at(-1).verdict.context_accept,
  },
};
const result = {
  scope:
    "Actual free local inference; assistant-authored preregistered rubric, not human benchmark or " +
    "general semantic verifier.",
  model_id,
  rule_version,
  reviewBoundary:
    "Exact quote matching does not establish entailment. A curated proposition table is used only for " +
    "pinned cases; no operational approval ever returned. All outputs HOLD pending real independent review.",
  benchmarkSummary: summary,
  rows,
  seededOracle: controls,
};
writeFileSync(
  "evidence/" + (variant === "qwen" ? "qwen-model-evaluation.json" : "model-evaluation.json"),
  JSON.stringify(result, null, 2) + "\n",
);
console.log(JSON.stringify(summary, null, 2));
