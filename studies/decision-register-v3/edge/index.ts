// Public curated Decision Register research fixture. GET only; no input, stored
// personal data, legal recommendation, arbitrary URL, or review mutation.
import { sha } from "./facts.mjs";
import { buildPublicScopeEnvelope } from "./control.mjs";
const ORIGIN = "https://manazafzal.com.au";
const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Access-Control-Allow-Origin": ORIGIN,
  Vary: "Origin",
};
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers });
Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  if (
    url.search ||
    !["/", "/decision-register-v3", "/functions/v1/decision-register-v3"].includes(url.pathname)
  )
    return json({ error: "NOT_FOUND" }, 404);
  if (req.headers.has("origin") && req.headers.get("origin") !== ORIGIN)
    return json({ error: "ORIGIN_DENIED" }, 403);
  if (req.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: {
        ...headers,
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, apikey",
      },
    });
  if (req.method !== "GET") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const api = Deno.env.get("SUPABASE_URL"),
    key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!api || !key) return json({ error: "REGISTER_UNAVAILABLE", status: "HOLD" }, 503);
  try {
    const r = await fetch(new URL("/rest/v1/rpc/register_v3_demo", api), {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + key },
      body: "{}",
      signal: AbortSignal.timeout(4500),
    });
    if (!r.ok || !r.body) throw Error("registry unavailable");
    const reader = r.body.getReader(),
      decoder = new TextDecoder();
    let payload = "",
      n = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.byteLength;
        if (n > 250000) throw Error("over limit");
        payload += decoder.decode(value, { stream: true });
      }
      payload += decoder.decode();
    } finally {
      await reader.cancel().catch(() => {});
    }
    const bundle = JSON.parse(payload);
    if (
      !Array.isArray(bundle.cases) ||
      bundle.cases.length !== 11 ||
      !Array.isArray(bundle.anchors) ||
      bundle.anchors.length !== 6
    )
      throw Error("registry shape");
    for (const a of bundle.anchors)
      if (
        a.source_kind !== "PUBLIC_OFFICIAL_EXCERPT" ||
        a.text_span.start !== 0 ||
        a.text_span.end !== a.text_span.text.length ||
        (await sha(a.text_span.text)) !== a.sha256
      )
        throw Error("anchor integrity");
    const model = bundle.modelEvidence;
    if (
      model.runId !== "smollm2-q4-12-cases-v1" ||
      (await sha(model.reportText)) !== model.reportSha256
    )
      throw Error("model evidence integrity");
    const report = JSON.parse(model.reportText);
    const cases = await Promise.all(
      bundle.cases.map(async (b: any) => {
        const { reviewed: verified, decisionObject } = await buildPublicScopeEnvelope(b, b.activeHash);
        const manifest = JSON.parse(b.manifestText);
        return {
          id: b.id,
          source_version: manifest.document.version,
          manifestSha256: b.manifestSha256,
          source_doc: manifest.document,
          facts: manifest.facts,
          decision_tuple: manifest.decision_tuple,
          tuple_sha256: manifest.tuple_sha256,
          decisionObject,
          status: verified.status,
          reason: verified.reason,
          proof_trace: verified.proof_trace,
          human_override_rate: verified.human_override_rate,
        };
      }),
    );
    return json({
      status: "HOLD",
      mode: "CURATED_PERSISTED_POSTGRES_PUBLIC_RESEARCH",
      cases,
      anchors: bundle.anchors,
      modelEvidence: {
        runId: model.runId,
        model_id: report.model_id,
        summary: report.benchmarkSummary,
        scope: report.scope,
        reportSha256: model.reportSha256,
        rawSha256: model.rawSha256,
        rubricSha256: model.rubricSha256,
        persistedAt: model.persistedAt,
      },
      scope:
        "Fictional facts only; deterministic phrase proposer, not live LLM. Regulatory excerpts are " +
        "not workflow evidence.",
      confirmation:
        "No actual independent reviewer is recorded. Private workflow requires authenticated assigned " +
        "author/reviewer roles.",
    });
  } catch (_) {
    return json({ error: "REGISTER_UNAVAILABLE", status: "HOLD" }, 503);
  }
});
