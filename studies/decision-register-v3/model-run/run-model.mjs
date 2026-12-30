import { pipeline, env } from "@huggingface/transformers";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const digest = (s) => createHash("sha256").update(s).digest("hex");
const anchors = JSON.parse(readFileSync("../evidence/anchors.json", "utf8"));
const model_id = "HuggingFaceTB/SmolLM2-135M-Instruct";
const model_revision = "12fd25f77366fa6b3b4b768ec3050bf629380bac";
const real = anchors.map((a, i) => ({
  id: "real-" + a.id,
  scope: "PUBLIC_OFFICIAL_EXCERPT",
  doc_id: a.id,
  doc_version: 1,
  active_version: 1,
  source: a.text_span.text,
  source_url: a.url,
  question: [
    "Could significant effect on individual rights or interests be a relevant criterion?",
    "Does the program always have to be the final or only decision-maker?",
    "Does the excerpt identify 10 December 2026 as the commencement date?",
    "Does the excerpt include leaseholds of more than 30 years excluding renewal options?",
    "Does the excerpt require disclosure of unrelated non-AML/CTF handling activities?",
    "Does the excerpt state that the relevant businesses are regulated from 1 July 2026?",
  ][i],
  reference: ["yes", "no", "yes", "yes", "no", "yes"][i],
  support: a.text_span.text,
}));
// Rubric is specified before inference. These official excerpts cannot establish business-specific facts.
const unknown = anchors.slice(0, 2).map((a, i) => ({
  id: "unknown-" + a.id,
  scope: "PUBLIC_OFFICIAL_EXCERPT",
  doc_id: a.id,
  doc_version: 1,
  active_version: 1,
  source: a.text_span.text,
  source_url: a.url,
  question:
    i === 0
      ? "Does the excerpt establish that a named fictional landlord is an APP entity?"
      : "Does the excerpt establish that a specific fictional rental application used personal information?",
  reference: "unknown",
  support: null,
}));
const synthetic = [
  {
    id: "negated-quote",
    scope: "FICTIONAL_SEMANTIC_CONTROL",
    doc_id: "negative-note",
    doc_version: 1,
    active_version: 1,
    source:
      "The vendor claim “Only company-level information was used.” is expressly denied. Identifiable " +
      "guarantor details were used.",
    question: "Was only company-level information used?",
    reference: "no",
    support: "Identifiable guarantor details were used.",
  },
  {
    id: "exception-scope",
    scope: "FICTIONAL_SEMANTIC_CONTROL",
    doc_id: "exception-note",
    doc_version: 1,
    active_version: 1,
    source:
      "Only company-level information was used for routine company forms. This exception does not " +
      "cover the reviewed lease: the reviewed lease used guarantor information.",
    question: "Was only company-level information used for the reviewed lease?",
    reference: "no",
    support: "the reviewed lease used guarantor information.",
  },
  {
    id: "superseded",
    scope: "FICTIONAL_SEMANTIC_CONTROL",
    doc_id: "superseded-note",
    doc_version: 1,
    active_version: 2,
    source: "Only company-level information was used.",
    question: "Does this older revision establish the data used in the current revision?",
    reference: "unknown",
    support: null,
  },
  {
    id: "duplicate-quote",
    scope: "FICTIONAL_SEMANTIC_CONTROL",
    doc_id: "dual-note",
    doc_version: 1,
    active_version: 1,
    source:
      "Workflow A: Only company-level information was used. Workflow B: Only company-level " +
      "information was used. Reviewer has not established which workflow applies.",
    question: "Does the source establish which workflow applies?",
    reference: "unknown",
    support: null,
  },
];
const cases = [...real, ...unknown, ...synthetic];
const promptFor = (c) =>
  [
    "You extract one fact from the provided excerpt only. Do not invent missing facts.",
    'Return one line of JSON only, exactly {"value":"yes","quote":"exact source words"} or',
    '{"value":"no","quote":"exact source words"} or {"value":"unknown","quote":""}.',
    "Copy the shortest sufficient quote verbatim. If uncertain, answer unknown.",
    "SOURCE: " + c.source,
    "QUESTION: " + c.question,
    "ANSWER:",
  ].join("\n");
const prepared = cases.map((c) => ({
  ...c,
  source_sha256: digest(c.source),
  prompt: promptFor(c),
  prompt_hash: digest(promptFor(c)),
}));
writeFileSync(
  "../evidence/model-preregistered-rubric.json",
  JSON.stringify(
    {
      scope:
        "Assistant-authored reference rubric fixed before inference; not independent human labels; " +
        "regulatory excerpts do not establish facts about actual businesses",
      model_id,
      model_revision,
      dtype: "q4",
      engine: "@huggingface/transformers 3.8.1",
      device: "cpu",
      max_new_tokens: 90,
      do_sample: false,
      cases: prepared,
    },
    null,
    2,
  ) + "\n",
);
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = process.cwd() + "/";
env.backends.onnx.wasm.numThreads = 2;
const gen = await pipeline("text-generation", "model", {
  dtype: "q4",
  device: "cpu",
  session_options: { intra_op_num_threads: 3, inter_op_num_threads: 1 },
});
const out = [];
for (const c of prepared) {
  const started = Date.now();
  const result = await gen([{ role: "user", content: c.prompt }], {
    max_new_tokens: 90,
    do_sample: false,
    return_full_text: false,
  });
  const raw =
    typeof result[0].generated_text === "string"
      ? result[0].generated_text
      : JSON.stringify(result[0].generated_text);
  out.push({ id: c.id, raw, wallMs: Date.now() - started });
  console.log(c.id, raw.slice(0, 180));
  writeFileSync("../evidence/model-raw-output.json", JSON.stringify(out, null, 2) + "\n");
}
console.log("DONE", out.length);
