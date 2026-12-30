import { readFileSync, writeFileSync } from "node:fs";
import { fixtureBundles, examples } from "./edge/fixtures.mjs";
import { sha, FIELDS, reviewManifest } from "./edge/facts.mjs";
const documents = JSON.parse(readFileSync("evidence/regulatory-anchors-source.json", "utf8"));
const anchors = await Promise.all(
  documents.map(async ({ text, ...d }) => ({
    ...d,
    source_kind: "PUBLIC_OFFICIAL_EXCERPT",
    checked_at: "2026-12-30",
    version: 1,
    verification:
      "Exact short passage observed in the official online source; excerpt hash only, not full-page hash.",
    text_span: { start: 0, end: text.length, text },
    sha256: await sha(text),
  })),
);
const bundles = await fixtureBundles();
let evaluated = 0,
  matched = 0;
const mismatches = [];
for (const b of bundles) {
  const m = JSON.parse(b.manifestText);
  for (const f of FIELDS) {
    evaluated++;
    if (m.facts[f].value === b.reference[f]) matched++;
    else
      mismatches.push({
        id: b.id,
        version: b.version,
        field: f,
        expected: b.reference[f],
        proposed: m.facts[f].value,
      });
  }
  if ((await reviewManifest(b, { activeHash: b.manifestSha256 })).status !== "HOLD")
    throw Error("unconfirmed");
}
const evidence = {
  scope: "ASSISTANT_AUTHORED_FICTIONAL_RUBRIC; not independent human labels or real NLP benchmark",
  evaluated,
  matched,
  mismatches,
  documents: bundles.length,
  officialExcerpts: anchors.length,
  legalCertification: false,
};
writeFileSync("evidence/offline-extraction.json", JSON.stringify(evidence, null, 2) + "\n");
writeFileSync("evidence/anchors.json", JSON.stringify(anchors, null, 2) + "\n");
writeFileSync("evidence/fixtures.json", JSON.stringify(bundles, null, 2) + "\n");
const esc = (s) => "'" + s.replaceAll("'", "''") + "'";
const inserts = anchors.map(
  (a) =>
    `INSERT INTO portfolio_v3_register.regulatory_anchors(anchor_id,version,excerpt_text,` +
    `excerpt_sha256,metadata) VALUES(${esc(a.id)},1,${esc(a.text_span.text)},${esc(a.sha256)},` +
    `${esc(JSON.stringify(a))}::jsonb);`,
);
for (const b of bundles)
  inserts.push(
    `INSERT INTO portfolio_v3_register.candidates(case_id,source_version,manifest_text,` +
    `manifest_sha256) VALUES(${esc(b.id)},${b.version},${esc(b.manifestText)},${esc(b.manifestSha256)});`,
  );
for (const b of bundles.filter((b) => b.version === 1))
  inserts.push(
    `INSERT INTO portfolio_v3_register.case_heads(case_id,source_version,manifest_sha256) ` +
    `VALUES(${esc(b.id)},1,${esc(b.manifestSha256)});`,
  );
const reportText = readFileSync("evidence/model-evaluation.json", "utf8");
const rawText = readFileSync("evidence/model-raw-output.json", "utf8");
const rubricText = readFileSync("evidence/model-preregistered-rubric.json", "utf8");
inserts.push(
  `INSERT INTO portfolio_v3_register.model_experiments(run_id,report_text,report_sha256,raw_text,` +
  `raw_sha256,rubric_text,rubric_sha256) VALUES('smollm2-q4-12-cases-v1',${esc(reportText)},` +
  `${esc(await sha(reportText))},${esc(rawText)},${esc(await sha(rawText))},${esc(rubricText)},` +
  `${esc(await sha(rubricText))});`,
);
writeFileSync("seed.sql", inserts.join("\n") + "\n");
console.log(JSON.stringify(evidence));
