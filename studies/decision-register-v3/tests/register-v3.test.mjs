import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { reviewManifest, sha, FIELDS, verifyFacts } from "../edge/facts.mjs";
const require = createRequire(process.env.RELEASE_PG_PACKAGE || import.meta.url);
const { Pool } = require("pg");
const url = process.env.REGISTER_V3_TEST_URL;
if (!url || new URL(url).hostname !== "127.0.0.1" || new URL(url).pathname !== "/register_v3_test")
  throw Error("Disposable loopback database required.");
const pool = new Pool({ connectionString: url });
const A = "00000000-0000-4000-8000-000000000001",
  R = "00000000-0000-4000-8000-000000000002",
  OTHER = "00000000-0000-4000-8000-000000000003",
  UNASSIGNED = "00000000-0000-4000-8000-000000000004";
async function as(role, user, query, args = []) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE " + role);
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user ?? ""]);
    const res = await c.query(query, args);
    await c.query("COMMIT");
    return res.rows[0]?.v;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
const start = (u, id) => as("authenticated", u, "SELECT public.register_v3_start($1) v", [id]);
const get = (u, id) => as("authenticated", u, "SELECT public.register_v3_get($1) v", [id]);
const refresh = (u, rec) =>
  as("authenticated", u, "SELECT public.register_v3_refresh($1,$2) v", [
    rec.recordId,
    rec.revision,
  ]);
const confirm = (u, rec, fields = FIELDS, hash = rec.manifestSha256) =>
  as("authenticated", u, "SELECT public.register_v3_confirm($1,$2,$3,$4) v", [
    rec.recordId,
    rec.revision,
    hash,
    fields,
  ]);
test("real PostgreSQL evidence workflow, ACL, stale source and CAS review", async (t) => {
  t.after(() => pool.end());
  console.log("DATABASE", (await pool.query("SELECT version()")).rows[0].version);
  await pool.query(
    "INSERT INTO portfolio_v3_register.actors VALUES($1,'fictional-a','author'),($2,'fictional-a'," +
    "'reviewer'),($3,'fictional-b','reviewer')",
    [A, R, OTHER],
  );
  await assert.rejects(as("anon", null, "SELECT public.register_v3_demo() v"), /permission denied/);
  await assert.rejects(
    as("authenticated", A, "SELECT * FROM portfolio_v3_register.records"),
    /permission denied/,
  );
  await assert.rejects(
    as("service_role", null, "SELECT * FROM portfolio_v3_register.candidates"),
    /permission denied/,
  );
  await assert.rejects(start(UNASSIGNED, "company-only"), /REGISTER_FORBIDDEN/);
  const publicFixture = await as("service_role", null, "SELECT public.register_v3_demo() v");
  assert.equal(publicFixture.cases.length, 11);
  assert.equal(publicFixture.anchors.length, 6);
  assert.equal(
    await sha(publicFixture.modelEvidence.reportText),
    publicFixture.modelEvidence.reportSha256,
  );
  assert.equal(JSON.parse(publicFixture.modelEvidence.reportText).benchmarkSummary.modelCases, 12);
  for (const anchor of publicFixture.anchors) {
    assert.equal(await sha(anchor.text_span.text), anchor.sha256);
    assert.equal(anchor.text_span.end, anchor.text_span.text.length);
  }
  for (const b of publicFixture.cases)
    assert.equal((await reviewManifest(b, { activeHash: b.activeHash })).status, "HOLD");
  let rec = await start(A, "company-only");
  const facts = JSON.parse(rec.manifestText).facts;
  assert.equal(facts.personal.value, "no");
  assert.equal(rec.status, "HOLD");
  assert.equal((await reviewManifest(rec, { activeHash: rec.activeHash })).status, "HOLD");
  assert.equal((await start(A, "company-only")).recordId, rec.recordId);
  await assert.rejects(get(OTHER, rec.recordId), /REGISTER_FORBIDDEN/);
  await assert.rejects(confirm(A, rec), /REGISTER_FORBIDDEN/);
  await assert.rejects(confirm(OTHER, rec), /REGISTER_FORBIDDEN/);
  await assert.rejects(confirm(R, rec, FIELDS.slice(0, 5)), /REVIEW_INCOMPLETE/);
  await assert.rejects(confirm(R, rec, FIELDS, "0".repeat(64)), /STALE_REVIEW/);
  const race = await Promise.allSettled([confirm(R, rec), confirm(R, rec)]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(race.filter((x) => x.status === "rejected").length, 1);
  rec = await get(A, rec.recordId);
  assert.equal(rec.status, "NOT_TRIGGERED");
  assert.equal(
    (await reviewManifest(rec, { activeHash: rec.activeHash, confirmation: rec.confirmation }))
      .status,
    "NOT_TRIGGERED",
  );
  await pool.query(
    "UPDATE portfolio_v3_register.case_heads h SET source_version=c.source_version," +
    "manifest_sha256=c.manifest_sha256 FROM portfolio_v3_register.candidates c WHERE " +
    "h.case_id='company-only' AND c.case_id=h.case_id AND c.source_version=2",
  );
  await assert.rejects(
    pool.query(
      "UPDATE portfolio_v3_register.case_heads SET source_version=1 WHERE case_id='company-only'",
    ),
    /source revision must increase/,
  );
  const stale = await get(A, rec.recordId);
  assert.equal(stale.status, "HOLD");
  assert.equal(stale.reason, "STALE_SOURCE_REVISION");
  assert.equal(stale.confirmation, null);
  await assert.rejects(confirm(R, rec), /STALE_SOURCE/);
  rec = await refresh(A, stale);
  assert.equal(rec.sourceVersion, 2);
  assert.equal(rec.status, "HOLD");
  assert.equal(rec.confirmation, null);
  rec = await confirm(R, rec);
  assert.equal(rec.status, "DISCLOSURE_REVIEW");
  const unknown = await start(A, "unknown-effect");
  assert.equal((await confirm(R, unknown)).status, "HOLD");
  const allEvents = (await pool.query("SELECT count(*)::int n FROM portfolio_v3_register.events"))
    .rows[0].n;
  assert.equal(allEvents, 6);
  assert.equal(rec.history.length, 4);
  await assert.rejects(pool.query("DELETE FROM portfolio_v3_register.events"), /immutable/);
  await assert.rejects(
    pool.query("DELETE FROM portfolio_v3_register.model_experiments"),
    /immutable/,
  );
  await assert.rejects(
    pool.query("UPDATE portfolio_v3_register.candidates SET manifest_text='{}'"),
    /immutable/,
  );
  const corrupted = JSON.parse(rec.manifestText);
  corrupted.facts.personal.text_span.text = "made up evidence";
  await assert.rejects(verifyFacts(corrupted.document, corrupted.facts), /unsupported/);
  assert.equal(
    (await reviewManifest(rec, { activeHash: rec.activeHash, confirmation: rec.confirmation }))
      .status,
    "DISCLOSURE_REVIEW",
  );
  console.log(
    "PASS public 11 HOLD; anchors 6; actual rows created, actor ACL, 1-of-2 concurrency, stale source " +
    "HOLD, refresh, new review",
  );
});
