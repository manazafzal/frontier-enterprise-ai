const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
export function utf8Span(text, span) {
  if (span === null) return null;
  const { start, end, text: quote } = span;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start ||
    end > text.length ||
    text.slice(start, end) !== quote
  )
    throw Error("legacy span mismatch");
  const bytes = encoder.encode(text);
  const byte_start = encoder.encode(text.slice(0, start)).length;
  const byte_end = encoder.encode(text.slice(0, end)).length;
  if (decoder.decode(bytes.slice(byte_start, byte_end)) !== quote)
    throw Error("UTF8 span mismatch");
  return { byte_start, byte_end, offset_encoding: "UTF-8", end_exclusive: true };
}
export function addCanonicalOffsets(manifest, derived) {
  if (derived.doc_sha256 !== manifest.document.sha256) throw Error("source digest mismatch");
  if (Object.keys(derived.facts).length !== Object.keys(manifest.facts).length)
    throw Error("offset field count mismatch");
  for (const [field, fact] of Object.entries(manifest.facts)) {
    const actual = utf8Span(manifest.document.text, fact.text_span);
    const got = derived.facts[field];
    if (
      JSON.stringify(actual) !==
      JSON.stringify(
        got === null
          ? null
          : {
              byte_start: got?.byte_start,
              byte_end: got?.byte_end,
              offset_encoding: got?.offset_encoding,
              end_exclusive: got?.end_exclusive,
            },
      )
    )
      throw Error("canonical offset mismatch");
  }
  return derived;
}
export function replayProof(review, offsets, replayTimestamp) {
  if (
    typeof replayTimestamp !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(replayTimestamp) ||
    new Date(replayTimestamp).toISOString() !== replayTimestamp
  )
    throw Error("explicit UTC replay timestamp required");
  return {
    ...review,
    evaluation_time: replayTimestamp,
    proof_trace: {
      ...review.proof_trace,
      conservative_reason: review.proof_trace.leaves.some((f) => f.truth === "UNKNOWN")
        ? "UNRESOLVED_FACTS_REQUIRE_HOLD_EVEN_WHEN_K3_FALSE"
        : null,
      leaves: review.proof_trace.leaves.map((f) => ({
        ...f,
        ...(offsets.facts[f.field] ?? {
          byte_start: null,
          byte_end: null,
          offset_encoding: "UTF-8",
          end_exclusive: true,
        }),
      })),
    },
  };
}
