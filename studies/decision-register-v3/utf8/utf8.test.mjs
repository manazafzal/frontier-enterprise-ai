import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { makeDocument, makeManifest, reviewManifest, FIELDS, VOCAB } from "../edge/facts.mjs";
import { utf8Span, addCanonicalOffsets, replayProof } from "./utf8.mjs";
const { Pool } = createRequire(process.env.RELEASE_PG_PACKAGE || import.meta.url)("pg");
const url = process.env.REGISTER_V3_TEST_URL;
if (!url || new URL(url).hostname !== "127.0.0.1" || new URL(url).pathname !== "/register_v3_test")
  throw Error("local test only");
test("native PostgreSQL UTF-8 backfill, future insert and locale parity", async (t) => {
  const pool = new Pool({ connectionString: url });
  t.after(() => pool.end());
  const r = await pool.query(
    "SELECT c.manifest_text,s.doc_sha256,s.facts FROM portfolio_v3_register.candidates c JOIN " +
    "portfolio_v3_register.canonical_spans s USING(case_id,source_version,manifest_sha256)",
  );
  assert.equal(r.rowCount, 12);
  for (const row of r.rows)
    addCanonicalOffsets(JSON.parse(row.manifest_text), {
      doc_sha256: row.doc_sha256,
      facts: row.facts,
    });
  const text =
    "日本語 – café 🧪\n" +
    FIELDS.map((f) => VOCAB[f][{ role: "sole", date: "current", personal: "no" }[f] ?? "yes"]).join(
      "\n",
    );
  const doc = await makeDocument({ id: "unicode-fixture", version: 1, text });
  const b = await makeManifest(doc),
    m = JSON.parse(b.manifestText);
  await pool.query("INSERT INTO portfolio_v3_register.candidates VALUES($1,1,$2,$3)", [
    doc.id,
    b.manifestText,
    b.manifestSha256,
  ]);
  const d = (
    await pool.query(
      "SELECT doc_sha256,facts FROM portfolio_v3_register.canonical_spans WHERE case_id=$1",
      [doc.id],
    )
  ).rows[0];
  addCanonicalOffsets(m, d);
  assert.ok(d.facts.appEntity.byte_start > m.facts.appEntity.text_span.start);
  const reviewed = await reviewManifest(b, { activeHash: b.manifestSha256 });
  assert.equal(reviewed.status, "HOLD");
  assert.deepEqual(
    replayProof(reviewed, d, "2026-12-30T00:00:00.000Z"),
    replayProof(reviewed, d, "2026-12-30T00:00:00.000Z"),
  );
  assert.throws(() => replayProof(reviewed, d, undefined));
  const stale = await reviewManifest(b, { activeHash: "0".repeat(64) });
  assert.equal(replayProof(stale, d, "2026-12-30T00:00:00.000Z").reason, "STALE_SOURCE_REVISION");
  const dup = await makeDocument({
    id: "duplicate-fixture",
    version: 1,
    text: text + "\n" + VOCAB.personal.no,
  });
  const db = await makeManifest(dup);
  const dm = JSON.parse(db.manifestText);
  assert.equal(dm.facts.personal.value, "unknown");
  assert.equal(dm.facts.personal.text_span, null);
  const dd = (await pool.query("SELECT portfolio_v3_register.derive_utf8($1) v", [db.manifestText]))
    .rows[0].v;
  addCanonicalOffsets(dm, dd);
  assert.equal(dd.facts.personal, null);
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE anon");
    await assert.rejects(c.query("SELECT public.register_v3_demo_utf8()"), /permission denied/);
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
  const rpc = (await pool.query("SELECT public.register_v3_demo_utf8() v")).rows[0].v;
  assert.equal(Object.keys(rpc.canonicalOffsets).length, rpc.cases.length);
  await assert.rejects(
    pool.query("UPDATE portfolio_v3_register.canonical_spans SET facts=facts"),
    /immutable evidence/,
  );
  console.log(
    "12/12 seeded manifests and future multilingual insertion verified; exact half-open byte offsets; " +
    "duplicate phrase abstains; explicit timestamp deterministic; amendment HOLD.",
  );
});
