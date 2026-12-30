/** Additive evidence-first research layer for fictional workflows only. */
export const RULE_VERSION = "APP-1.7-1.9-evidence-v3";
export const EXTRACTOR = "EXACT_PHRASE_PROPOSER_V1 (deterministic; not LLM)";
export const MODEL_ID = "deterministic:exact-line-and-scope-v3";
export const FIELDS = ["appEntity", "arranged", "personal", "significant", "role", "date"];
export const VOCAB = Object.freeze({
  appEntity: {
    yes: "The activity is treated as covered by the APPs.",
    no: "The activity is outside APP entity scope.",
  },
  arranged: {
    yes: "The business arranged for the program to be used.",
    no: "The business did not arrange for program use.",
  },
  personal: {
    yes: "Information about an identifiable individual was used.",
    no: "Only company-level information was used.",
  },
  significant: {
    yes: "The outcome could significantly affect an individual.",
    no: "No significant effect on an individual is anticipated.",
  },
  role: {
    sole: "The program makes the decision without a person.",
    substantial: "The program materially informs the reviewer’s decision.",
    clerical: "The program formats notes after an independent decision.",
  },
  date: {
    current: "The hypothetical decision date is 15 December 2026.",
    before: "The hypothetical decision date is 1 December 2026.",
  },
});
const MAX_TEXT = 4096;
export const scope =
  "Fictional workflow facts and short official regulatory excerpts; not legal advice, actual person " +
  "screening or compliance certification.";
const hex = (data) =>
  Array.from(new Uint8Array(data), (b) => b.toString(16).padStart(2, "0")).join("");
export async function sha(text) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}
export async function makeDocument({ id, version, text }) {
  if (
    typeof id !== "string" ||
    !/^[a-z0-9-]{1,60}$/.test(id) ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    typeof text !== "string" ||
    text.length > MAX_TEXT ||
    !text.trim() ||
    !text.isWellFormed()
  )
    throw Error("bounded fictional document required");
  return { id, version, kind: "FICTIONAL_WORKFLOW_NOTE", text, sha256: await sha(text) };
}
function occurrence(text, needle) {
  const out = [];
  let pos = 0;
  while ((pos = text.indexOf(needle, pos)) !== -1) {
    // Exact phrase must occupy a full line, not be embedded in commentary, negation, or quotation.
    if (
      (pos === 0 || text[pos - 1] === "\n") &&
      (pos + needle.length === text.length || text[pos + needle.length] === "\n")
    )
      out.push({ start: pos, end: pos + needle.length, text: needle });
    pos += needle.length;
  }
  return out;
}
export async function propose(document) {
  const canonical = await makeDocument(document);
  if (document.kind !== canonical.kind || document.sha256 !== canonical.sha256)
    throw Error("document hash or kind invalid");
  // These intentionally conservative markers make document-level scope uncertain.
  const scopeRisk =
    /\b(superseded|except(?:ion)?|unless|does not apply|different workflow|ambiguous scope)\b/i.test(
      document.text,
    );
  return Object.fromEntries(
    FIELDS.map((field) => {
      const matches = Object.entries(VOCAB[field]).flatMap(([value, phrase]) =>
        occurrence(document.text, phrase).map((span) => ({ value, span })),
      );
      const embedded = Object.values(VOCAB[field]).some((phrase) => {
        // Also reject an exact statement repeated inside commentary or quotation.
        const all = document.text.split(phrase).length - 1;
        return all !== occurrence(document.text, phrase).length;
      });
      const unique = matches.length === 1 && !scopeRisk && !embedded ? matches[0] : null;
      return [
        field,
        {
          fact_id: document.id + ":" + document.version + ":" + field,
          value: unique?.value ?? "unknown",
          source_doc: { id: document.id, version: document.version, sha256: document.sha256 },
          text_span: unique?.span ?? null,
          extracted_by: EXTRACTOR,
          confirmed_by: null,
          rule_version: RULE_VERSION,
          reason: unique
            ? "EXACT_LINE_MATCH"
            : scopeRisk
              ? "DOCUMENT_SCOPE_UNCERTAIN"
              : matches.length
                ? "AMBIGUOUS_OR_DUPLICATE"
                : "NO_SUPPORTED_SPAN",
          rationale: unique
            ? "One full-line statement matches the bounded fictional vocabulary; human validation still required."
            : "No unambiguous supported proposition in the pinned fictional note.",
          scope: "FICTIONAL_WORKFLOW_FACT; not an interpretation of the regulatory excerpt",
        },
      ];
    }),
  );
}
export async function verifyFacts(document, facts) {
  if (Object.keys(facts).length !== FIELDS.length || FIELDS.some((f) => !Object.hasOwn(facts, f)))
    throw Error("fact shape mismatch");
  const expected = await propose(document);
  for (const f of FIELDS) {
    // Client-supplied confirmations are never considered trusted by this function.
    if (JSON.stringify({ ...facts[f], confirmed_by: null }) !== JSON.stringify(expected[f]))
      throw Error("unsupported fact or span");
    if (facts[f].confirmed_by !== null) throw Error("untrusted confirmation");
    const span = facts[f].text_span;
    if (span && document.text.slice(span.start, span.end) !== span.text)
      throw Error("quote mismatch");
  }
  return true;
}
export async function makeManifest(document) {
  const facts = await propose(document);
  const decision_tuple = {
    doc_sha256: document.sha256,
    model_id: MODEL_ID,
    prompt_hash: await sha(
      JSON.stringify({ vocabulary: VOCAB, rule_version: RULE_VERSION, algorithm: MODEL_ID }),
    ),
    rule_version: RULE_VERSION,
    facts,
  };
  const manifest = {
    rule_version: RULE_VERSION,
    document,
    facts,
    decision_tuple,
    tuple_sha256: await sha(JSON.stringify(decision_tuple)),
    prompt_hash_scope: "Deterministic proposer specification digest; no LLM prompt.",
  };
  const text = JSON.stringify(manifest);
  return { manifestText: text, manifestSha256: await sha(text) };
}
// Strong Kleene conjunction. Admission policy is stricter: any unresolved fact
// or incomplete independent review keeps the operational status HOLD.
export const k3and = (a, b) => {
  if (!["TRUE", "FALSE", "UNKNOWN"].includes(a) || !["TRUE", "FALSE", "UNKNOWN"].includes(b))
    throw Error("invalid K3 truth value");
  return a === "FALSE" || b === "FALSE"
    ? "FALSE"
    : a === "UNKNOWN" || b === "UNKNOWN"
      ? "UNKNOWN"
      : "TRUE";
};
// Actor identity values are bounded opaque aliases or UUIDs, not coerced imports.
export const validReviewIdentity = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const valueTruth = (value) =>
  value === "unknown" ? "UNKNOWN" : ["no", "before", "clerical"].includes(value) ? "FALSE" : "TRUE";
export async function reviewManifest(bundle, { confirmation = null, activeHash } = {}) {
  if (bundle.manifestSha256 !== (await sha(bundle.manifestText)))
    throw Error("manifest digest mismatch");
  const manifest = JSON.parse(bundle.manifestText);
  if (manifest.rule_version !== RULE_VERSION) throw Error("rule version mismatch");
  await verifyFacts(manifest.document, manifest.facts);
  const tuple = manifest.decision_tuple;
  if (
    tuple.doc_sha256 !== manifest.document.sha256 ||
    tuple.model_id !== MODEL_ID ||
    tuple.rule_version !== RULE_VERSION ||
    tuple.prompt_hash !==
      (await sha(
        JSON.stringify({
          vocabulary: VOCAB,
          rule_version: RULE_VERSION,
          algorithm: MODEL_ID,
        }),
      )) ||
    JSON.stringify(tuple.facts) !== JSON.stringify(manifest.facts) ||
    manifest.tuple_sha256 !== (await sha(JSON.stringify(tuple)))
  )
    throw Error("decision tuple integrity mismatch");
  const current = activeHash === bundle.manifestSha256;
  const independent =
    confirmation &&
    current &&
    confirmation.manifestSha256 === bundle.manifestSha256 &&
    confirmation.reviewer !== confirmation.author &&
    validReviewIdentity(confirmation.reviewer) &&
    validReviewIdentity(confirmation.author) &&
    confirmation.reviewKind === "FICTIONAL_OPERATOR_REVIEW" &&
    Array.isArray(confirmation.fields) &&
    confirmation.fields.length === FIELDS.length &&
    new Set(confirmation.fields).size === FIELDS.length &&
    FIELDS.every((f) => confirmation.fields.includes(f));
  const leaves = FIELDS.map((field) => {
    const fact = manifest.facts[field];
    const checked = Boolean(independent && fact.value !== "unknown");
    return {
      field,
      fact_id: fact.fact_id,
      doc_sha256: fact.source_doc.sha256,
      source_version: fact.source_doc.version,
      start: fact.text_span?.start ?? null,
      end: fact.text_span?.end ?? null,
      rule_version: fact.rule_version,
      proposed_value: fact.value,
      truth: checked ? valueTruth(fact.value) : "UNKNOWN",
      confirmed_by: checked ? confirmation.reviewer : null,
      reason: !current ? "SUPERSEDED_SOURCE" : !independent ? "UNCONFIRMED" : fact.reason,
    };
  });
  const logical = leaves.map((l) => l.truth).reduce(k3and, "TRUE");
  const trace = {
    operator: "KLEENE_K3_AND",
    truth: logical,
    leaves,
    rule_version: RULE_VERSION,
    tuple_sha256: manifest.tuple_sha256,
    active_source: current,
    precedence: [
      "SOURCE_STALE_OR_MISMATCH → HOLD",
      "INCOMPLETE_REVIEW_OR_UNKNOWN → HOLD",
      "CONFIRMED_K3_FALSE → conditional NOT_TRIGGERED",
      "CONFIRMED_K3_TRUE → DISCLOSURE_REVIEW",
    ],
    note: "K3 FALSE ∧ UNKNOWN = FALSE logically; this conservative research policy still holds unresolved inputs.",
  };
  const result = {
    status: "HOLD",
    reason: "INDEPENDENT_CONFIRMATION_REQUIRED",
    scope,
    disclosureOnly: true,
    proof_trace: trace,
    human_override_rate: null,
    human_override_scope: "UNMEASURED; no real human participants",
  };
  if (!current) return { ...result, reason: "STALE_SOURCE_REVISION" };
  if (!confirmation) return result;
  if (!independent) return { ...result, reason: "INCOMPLETE_OR_UNTRUSTED_REVIEW" };
  if (leaves.some((l) => l.truth === "UNKNOWN")) return { ...result, reason: "UNRESOLVED_FACT" };
  const facts = Object.fromEntries(
    FIELDS.map((f) => [f, { ...manifest.facts[f], confirmed_by: confirmation.reviewer }]),
  );
  return {
    ...result,
    status: logical === "FALSE" ? "NOT_TRIGGERED" : "DISCLOSURE_REVIEW",
    reason: logical === "FALSE" ? "CONFIRMED_NEGATIVE_CRITERION" : "CONFIRMED_POSITIVE_CRITERIA",
    facts,
  };
}
